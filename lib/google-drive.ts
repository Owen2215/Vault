import { google } from "googleapis";
import { upsertDocument, indexDocumentsBatch } from "./vector-store";

const SUPPORTED_MIME_TYPES: Record<string, string> = {
  "application/vnd.google-apps.document": "text/plain",
  "application/vnd.google-apps.spreadsheet": "text/csv",
  "application/vnd.google-apps.presentation": "text/plain",
  "application/pdf": "text/plain",
  "text/plain": "text/plain",
  "text/markdown": "text/plain",
  "text/csv": "text/plain",
};

export function getDriveClient(accessToken: string) {
  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: accessToken });
  return google.drive({ version: "v3", auth });
}

export async function listDriveFiles(
  accessToken: string,
  pageToken?: string
): Promise<{
  files: Array<{
    id: string;
    name: string;
    mimeType: string;
    modifiedTime: string;
    webViewLink?: string;
  }>;
  nextPageToken?: string;
}> {
  const drive = getDriveClient(accessToken);
  const mimeFilter = Object.keys(SUPPORTED_MIME_TYPES)
    .map((m) => `mimeType='${m}'`)
    .join(" or ");

  const res = await drive.files.list({
    q: `(${mimeFilter}) and trashed=false`,
    fields:
      "nextPageToken, files(id, name, mimeType, modifiedTime, webViewLink)",
    pageSize: 100,
    pageToken,
  });

  return {
    files: (res.data.files ?? []) as Array<{
      id: string;
      name: string;
      mimeType: string;
      modifiedTime: string;
      webViewLink?: string;
    }>,
    nextPageToken: res.data.nextPageToken ?? undefined,
  };
}

export async function exportFileContent(
  accessToken: string,
  fileId: string,
  mimeType: string
): Promise<string> {
  const drive = getDriveClient(accessToken);

  // Google Workspace files need export
  if (mimeType.startsWith("application/vnd.google-apps.")) {
    const exportMime = SUPPORTED_MIME_TYPES[mimeType] ?? "text/plain";
    const res = await drive.files.export(
      { fileId, mimeType: exportMime },
      { responseType: "text" }
    );
    return String(res.data);
  }

  // Binary/text files: download directly
  const res = await drive.files.get(
    { fileId, alt: "media" },
    { responseType: "text" }
  );
  return String(res.data);
}

export async function syncDriveFiles(
  accessToken: string,
  onProgress?: (current: number, total: number, stage: "fetching" | "embedding") => void
): Promise<{ indexed: number; errors: string[] }> {
  let allFiles: Array<{
    id: string;
    name: string;
    mimeType: string;
    modifiedTime: string;
    webViewLink?: string;
  }> = [];
  let pageToken: string | undefined;

  // Fetch all file pages
  do {
    const { files, nextPageToken } = await listDriveFiles(
      accessToken,
      pageToken
    );
    allFiles = allFiles.concat(files);
    pageToken = nextPageToken;
  } while (pageToken);

  const errors: string[] = [];
  const docsToEmbed: typeof allFiles extends Array<infer T> ? Array<T & { content: string }> : never[] = [];
  const allDocs: Array<{
    fileId: string; fileName: string; mimeType: string;
    content: string; modifiedTime: string; webViewLink?: string;
  }> = [];

  // Step 1: Fetch all file content in parallel (batches of 5)
  const FETCH_CONCURRENCY = 5;
  for (let i = 0; i < allFiles.length; i += FETCH_CONCURRENCY) {
    const batch = allFiles.slice(i, i + FETCH_CONCURRENCY);
    const results = await Promise.allSettled(
      batch.map((file) => exportFileContent(accessToken, file.id, file.mimeType))
    );
    for (let j = 0; j < batch.length; j++) {
      const file = batch[j];
      const result = results[j];
      if (result.status === "rejected") {
        errors.push(`${file.name}: ${result.reason}`);
        continue;
      }
      const content = result.value.trim();
      if (!content) continue;
      const doc = {
        fileId: file.id,
        fileName: file.name,
        mimeType: file.mimeType,
        content: content.slice(0, 50000),
        modifiedTime: file.modifiedTime,
        webViewLink: file.webViewLink,
      };
      upsertDocument(doc); // BM25 store (sync, fast)
      allDocs.push(doc);
    }
    onProgress?.(Math.min(i + FETCH_CONCURRENCY, allFiles.length), allFiles.length, "fetching");
  }

  // Step 2: Batch embed all docs at once (much faster than one-by-one)
  await indexDocumentsBatch(allDocs, (current, total) =>
    onProgress?.(current, total, "embedding")
  );
  const indexed = allDocs.length;

  return { indexed, errors };
}
