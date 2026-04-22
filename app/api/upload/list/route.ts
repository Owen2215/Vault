import { NextResponse } from "next/server";
import { loadStore } from "@/lib/vector-store";

export const runtime = "nodejs";

export async function GET() {
  const docs = loadStore().filter((d) => d.fileId.startsWith("local_"));
  return NextResponse.json(
    docs.map((d) => ({ fileId: d.fileId, fileName: d.fileName, modifiedTime: d.modifiedTime }))
  );
}
