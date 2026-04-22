import { NextResponse } from "next/server";
import { upsertDocument, indexDocumentsBatch } from "@/lib/vector-store";
import type { DriveDocument } from "@/lib/vector-store";

export const runtime = "nodejs";
export const maxDuration = 60;


export async function POST(req: Request) {
  let formData: FormData;
  try {
    formData = await req.formData();
  } catch (e) {
    console.error("[upload] formData parse error:", e);
    return NextResponse.json({ error: "Failed to parse form data" }, { status: 400 });
  }
  const file = formData.get("file") as File | null;

  if (!file) {
    return NextResponse.json({ error: "No file provided" }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const fileName = file.name;
  const mimeType = file.type;

  let content = "";

  try {
    if (
      mimeType === "application/pdf" ||
      fileName.toLowerCase().endsWith(".pdf")
    ) {
      const pdfParse = (await import("pdf-parse")).default;
      const data = await pdfParse(buffer);
      content = data.text;
    } else if (
      mimeType ===
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
      fileName.toLowerCase().endsWith(".docx")
    ) {
      const mammoth = await import("mammoth");
      const result = await mammoth.extractRawText({ buffer });
      content = result.value;
    } else {
      return NextResponse.json(
        { error: "Unsupported file type. Please upload a PDF or DOCX file." },
        { status: 400 }
      );
    }
  } catch (e) {
    console.error("[upload] text extraction error:", e);
    return NextResponse.json(
      { error: `Failed to extract text: ${e instanceof Error ? e.message : String(e)}` },
      { status: 500 }
    );
  }

  if (!content.trim()) {
    return NextResponse.json(
      { error: "Could not extract text from the file." },
      { status: 422 }
    );
  }

  const fileId = `local_${fileName}_${Date.now()}`;
  const modifiedTime = new Date().toISOString();

  const doc: DriveDocument = {
    fileId,
    fileName,
    mimeType,
    content: content.trim(),
    modifiedTime,
  };

  upsertDocument(doc);
  await indexDocumentsBatch([doc]);

  return NextResponse.json({ success: true, fileId, fileName });
}
