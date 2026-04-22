import { AssistantChatTransport } from "@assistant-ui/react-ai-sdk";

export function createCustomTransport(searchMode: "keyword" | "semantic" | null) {
  const originalFetch = global.fetch;

  return new AssistantChatTransport({
    api: "/api/chat",
    async fetch(input: RequestInfo | URL, init?: RequestInit) {
      // Only add searchMode to the body if a mode is selected
      if (searchMode && init?.body) {
        const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
        const newBody = {
          ...body,
          searchMode,
        };
        return originalFetch(input, {
          ...init,
          body: JSON.stringify(newBody),
        });
      }

      return originalFetch(input, init);
    },
  });
}
