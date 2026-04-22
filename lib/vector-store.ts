import fs from "node:fs";
import path from "node:path";

// ─── Document Store ───────────────────────────────────────────────────────────

export interface DriveDocument {
  fileId: string;
  fileName: string;
  mimeType: string;
  content: string;
  modifiedTime: string;
  webViewLink?: string;
}

const STORE_PATH = path.join(process.cwd(), ".drive-docs.json");
const EMBEDDINGS_PATH = path.join(process.cwd(), ".drive-embeddings.json");

export function loadStore(): DriveDocument[] {
  if (!fs.existsSync(STORE_PATH)) return [];
  try {
    return JSON.parse(fs.readFileSync(STORE_PATH, "utf-8"));
  } catch {
    return [];
  }
}

function saveStore(docs: DriveDocument[]): void {
  fs.writeFileSync(STORE_PATH, JSON.stringify(docs, null, 2));
}

interface EmbeddingEntry {
  fileId: string;
  modifiedTime: string;
  embedding: number[];
}

function loadEmbeddings(): EmbeddingEntry[] {
  if (!fs.existsSync(EMBEDDINGS_PATH)) return [];
  try {
    return JSON.parse(fs.readFileSync(EMBEDDINGS_PATH, "utf-8"));
  } catch {
    return [];
  }
}

function saveEmbeddings(entries: EmbeddingEntry[]): void {
  fs.writeFileSync(EMBEDDINGS_PATH, JSON.stringify(entries, null, 2));
}

export function upsertDocument(doc: DriveDocument): void {
  const store = loadStore();
  const idx = store.findIndex((d) => d.fileId === doc.fileId);
  if (idx >= 0) {
    store[idx] = doc;
  } else {
    store.push(doc);
  }
  saveStore(store);
}

export function getIndexedFiles() {
  return loadStore().map(({ fileId, fileName, mimeType, modifiedTime, webViewLink }) => ({
    fileId,
    fileName,
    mimeType,
    modifiedTime,
    webViewLink,
  }));
}

export function clearIndex(): void {
  saveStore([]);
  if (fs.existsSync(EMBEDDINGS_PATH)) fs.unlinkSync(EMBEDDINGS_PATH);
}

// ─── BM25 Keyword Search ──────────────────────────────────────────────────────

export interface SearchResult {
  fileId: string;
  fileName: string;
  content: string;
  score: number;
  webViewLink?: string;
  modifiedTime: string;
}

export function keywordSearch(query: string, topK = 5): SearchResult[] {
  const docs = loadStore();
  if (docs.length === 0) return [];

  const tokenize = (text: string) =>
    text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);

  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) return [];

  const N = docs.length;
  const df: Record<string, number> = {};
  const tokenizedDocs = docs.map((doc) => {
    const tokens = tokenize(`${doc.fileName} ${doc.content}`);
    const unique = new Set(tokens);
    for (const t of unique) df[t] = (df[t] ?? 0) + 1;
    return tokens;
  });

  const idf = (term: string) =>
    Math.log((N - (df[term] ?? 0) + 0.5) / ((df[term] ?? 0) + 0.5) + 1);

  const k1 = 1.5;
  const b = 0.75;
  const avgDl = tokenizedDocs.reduce((s, t) => s + t.length, 0) / N;

  const scores = tokenizedDocs.map((tokens, i) => {
    const dl = tokens.length;
    let score = 0;
    for (const term of queryTokens) {
      const tf = tokens.filter((t) => t === term).length;
      if (tf === 0) continue;
      const numerator = tf * (k1 + 1);
      const denominator = tf + k1 * (1 - b + b * (dl / avgDl));
      score += idf(term) * (numerator / denominator);
    }
    return { doc: docs[i], score };
  });

  return scores
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map(({ doc, score }) => ({
      fileId: doc.fileId,
      fileName: doc.fileName,
      content: doc.content,
      score,
      webViewLink: doc.webViewLink,
      modifiedTime: doc.modifiedTime,
    }));
}

// ─── Semantic Search (sentence-transformers/static-similarity-mrl-multilingual-v1) ───

let rawPipeline: Awaited<ReturnType<typeof import("@xenova/transformers").pipeline>> | null = null;

async function getRawPipeline() {
  if (!rawPipeline) {
    const { pipeline } = await import("@xenova/transformers");
    rawPipeline = await pipeline(
      "feature-extraction",
      "Xenova/multilingual-e5-small"
    );
  }
  return rawPipeline;
}

async function embed(text: string): Promise<number[]> {
  const pipe = await getRawPipeline();
  const output = await pipe(text.slice(0, 512), { pooling: "mean", normalize: true });
  return Array.from(output.data as Float32Array);
}

async function embedBatch(texts: string[]): Promise<number[][]> {
  const pipe = await getRawPipeline();
  const truncated = texts.map((t) => t.slice(0, 512));
  const output = await pipe(truncated, { pooling: "mean", normalize: true });
  const dim = output.data.length / texts.length;
  return texts.map((_, i) =>
    Array.from(output.data.slice(i * dim, (i + 1) * dim) as Float32Array)
  );
}

// calculate cosine similarity
function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB) || 1);
}

export async function indexDocumentsBatch(
  docs: DriveDocument[],
  onProgress?: (current: number, total: number) => void
): Promise<void> {
  const embeddings = loadEmbeddings();

  const toIndex = docs.filter((doc) => {
    const existing = embeddings.find((e) => e.fileId === doc.fileId);
    return existing?.modifiedTime !== doc.modifiedTime;
  });

  if (toIndex.length === 0) return;

  const BATCH_SIZE = 8;
  for (let i = 0; i < toIndex.length; i += BATCH_SIZE) {
    const batch = toIndex.slice(i, i + BATCH_SIZE);
    const texts = batch.map((d) => `${d.fileName}\n${d.content}`);
    const batchEmbeddings = await embedBatch(texts);

    for (let j = 0; j < batch.length; j++) {
      const doc = batch[j];
      const embedding = batchEmbeddings[j];
      const idx = embeddings.findIndex((e) => e.fileId === doc.fileId);
      const entry: EmbeddingEntry = { fileId: doc.fileId, modifiedTime: doc.modifiedTime, embedding };
      if (idx >= 0) {
        embeddings[idx] = entry;
      } else {
        embeddings.push(entry);
      }
    }
    saveEmbeddings(embeddings);
    onProgress?.(Math.min(i + BATCH_SIZE, toIndex.length), toIndex.length);
  }
}

export async function semanticSearch(query: string, topK = 5): Promise<SearchResult[]> {
  const docs = loadStore();
  if (docs.length === 0) return [];

  const embeddings = loadEmbeddings();
  if (embeddings.length === 0) return [];

  const queryEmbedding = await embed(query);
  const embeddingMap = new Map(embeddings.map((e) => [e.fileId, e.embedding]));

  const scored = docs
    .filter((doc) => embeddingMap.has(doc.fileId))
    .map((doc) => ({
      doc,
      score: cosineSimilarity(queryEmbedding, embeddingMap.get(doc.fileId)!),
    }));

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map(({ doc, score }) => ({
      fileId: doc.fileId,
      fileName: doc.fileName,
      content: doc.content,
      score,
      webViewLink: doc.webViewLink,
      modifiedTime: doc.modifiedTime,
    }));
}
