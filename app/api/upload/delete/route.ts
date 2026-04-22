import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { loadStore } from "@/lib/vector-store";

export const runtime = "nodejs";

const STORE_PATH = path.join(process.cwd(), ".drive-docs.json");
const EMBEDDINGS_PATH = path.join(process.cwd(), ".drive-embeddings.json");

export async function DELETE(req: Request) {
  const { fileId } = await req.json();
  if (!fileId || !fileId.startsWith("local_")) {
    return NextResponse.json({ error: "Invalid fileId" }, { status: 400 });
  }

  const docs = loadStore().filter((d) => d.fileId !== fileId);
  fs.writeFileSync(STORE_PATH, JSON.stringify(docs, null, 2));

  if (fs.existsSync(EMBEDDINGS_PATH)) {
    const embeddings = JSON.parse(fs.readFileSync(EMBEDDINGS_PATH, "utf-8"));
    const filtered = embeddings.filter((e: { fileId: string }) => e.fileId !== fileId);
    fs.writeFileSync(EMBEDDINGS_PATH, JSON.stringify(filtered, null, 2));
  }

  return NextResponse.json({ success: true });
}
