import { getIndexedFiles } from "@/lib/vector-store";
import { NextResponse } from "next/server";

export async function GET() {
  const files = getIndexedFiles();
  return NextResponse.json({ files });
}
