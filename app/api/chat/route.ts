import { openai } from "@ai-sdk/openai";
import { frontendTools } from "@assistant-ui/react-ai-sdk";
import {
  JSONSchema7,
  streamText,
  convertToModelMessages,
  type UIMessage,
  tool,
  zodSchema,
} from "ai";
import { z } from "zod";
import { semanticSearch, keywordSearch } from "@/lib/vector-store";

export async function POST(req: Request) {
  const {
    messages,
    system,
    tools,
    searchMode,
  }: {
    messages: UIMessage[];
    system?: string;
    tools?: Record<string, { description?: string; parameters: JSONSchema7 }>;
    searchMode?: "keyword" | "semantic" | null;
  } = await req.json();

  const baseTools = {
    ...frontendTools(tools ?? {}),
  };

  // Only add searchDrive tool if a search mode is enabled
  const allTools = searchMode
    ? {
        ...baseTools,
        searchDrive: tool({
          description: `Search the user's uploaded documents (PDFs and Word files) using ${searchMode === "keyword" ? "keyword (BM25 exact match)" : "semantic (embedding similarity)"} search. Use this tool whenever the user asks about their files, documents, or uploaded content. Returns results that you should synthesize naturally.`,
          inputSchema: zodSchema(
            z.object({
              query: z.string().describe("The search query"),
              topK: z
                .number()
                .int()
                .default(5)
                .describe("Number of results to return"),
            })
          ),
          execute: async ({ query, topK }) => {
            const results =
              searchMode === "keyword"
                ? keywordSearch(query, topK)
                : await semanticSearch(query, topK);

            if (results.length === 0) {
              return {
                message: "No matching documents found in your Drive.",
                results: [],
              };
            }

            const baseUrl = process.env.NEXTAUTH_URL || "http://localhost:3000";

            return {
              results: results.map((r) => ({
                fileName: r.fileName,
                snippet: r.content.slice(0, 500),
                score: Math.round(r.score * 100) / 100,
                link: r.webViewLink
                  ? `${baseUrl}/drive/open?url=${encodeURIComponent(r.webViewLink)}&q=${encodeURIComponent(query)}`
                  : null,
              })),
            };
          },
        }),
      }
    : baseTools;

  const result = streamText({
    model: openai("gpt-4o-mini"),
    messages: await convertToModelMessages(messages),
    system:
      system ??
      (searchMode === "keyword"
        ? `You are a helpful assistant with access to the user's uploaded documents (PDFs and Word files) using KEYWORD search.
Keyword search finds documents by exact word matches (BM25). It is fast and precise for specific terms.
IMPORTANT: When the user asks anything that could relate to their documents (e.g. "what is this about", "summarize", "what does it say"), ALWAYS call the searchDrive tool first before answering. Do not ask for clarification — just search.
After getting results, mention that these were found via keyword matching, then synthesize the snippets naturally to answer the question.`
        : searchMode === "semantic"
        ? `You are a helpful assistant with access to the user's uploaded documents (PDFs and Word files) using SEMANTIC search.
Semantic search finds documents by meaning and context using embeddings — it understands synonyms and related concepts, not just exact words.
IMPORTANT: When the user asks anything that could relate to their documents (e.g. "what is this about", "summarize", "what does it say"), ALWAYS call the searchDrive tool first before answering. Do not ask for clarification — just search.
After getting results, mention that these were found via semantic similarity, then synthesize the snippets naturally to answer the question.`
        : `You are a helpful assistant. Answer questions based on your knowledge. If the user asks about their uploaded documents, let them know they need to enable a search mode (click Keyword or Semantic button) first.`),
    tools: allTools,
  });

  return result.toUIMessageStreamResponse({
    sendReasoning: true,
  });
}
