import { auth } from "@/lib/auth";
import { clearIndex } from "@/lib/vector-store";
import { NextResponse } from "next/server";

export async function POST() {
  const session = await auth();
  if (!session?.accessToken) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  clearIndex();
  return NextResponse.json({ success: true });
}
