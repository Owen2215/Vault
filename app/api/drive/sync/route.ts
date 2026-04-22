import { auth } from "@/lib/auth";
import { syncDriveFiles } from "@/lib/google-drive";

export const dynamic = "force-dynamic";

export async function POST() {
  const session = await auth();
  if (!session?.accessToken) {
    return new Response(JSON.stringify({ error: "Not authenticated" }), { status: 401 });
  }

  const accessToken = session.accessToken as string;
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: object) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));

      try {
        const { indexed, errors } = await syncDriveFiles(
          accessToken,
          (current, total, stage) => send({ current, total, stage })
        );
        send({ done: true, indexed, errors });
      } catch (err) {
        console.error("[sync] error:", err);
        send({ error: err instanceof Error ? err.message : "Sync failed" });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
