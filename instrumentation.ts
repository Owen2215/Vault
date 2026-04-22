export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const docsPath = path.join(process.cwd(), ".drive-docs.json");
    const embeddingsPath = path.join(process.cwd(), ".drive-embeddings.json");
    fs.writeFileSync(docsPath, "[]");
    fs.writeFileSync(embeddingsPath, "[]");
  }
}
