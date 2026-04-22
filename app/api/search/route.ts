import { semanticSearch, keywordSearch } from "@/lib/vector-store";
import { NextResponse } from "next/server";

export async function POST(req: Request) {
  const { query, mode = "semantic", topK = 5 } = await req.json();

  if (!query || typeof query !== "string") {
    return NextResponse.json({ error: "query required" }, { status: 400 });
  }

  try {
    const results =
      mode === "keyword"
        ? keywordSearch(query, topK)
        : await semanticSearch(query, topK);

    return NextResponse.json({
      results: results.map(({ fileId, fileName, content, score, webViewLink, modifiedTime }) => ({
        fileId,
        fileName,
        snippet: content.slice(0, 500),
        score,
        webViewLink,
        modifiedTime,
      })),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Search failed" },
      { status: 500 }
    );
  }
}
