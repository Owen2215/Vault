declare module "@xenova/transformers" {
  export function pipeline(
    task: "feature-extraction",
    model: "Xenova/multilingual-e5-small"
  ): Promise<(input: string | string[], options?: Record<string, unknown>) => Promise<{ data: Float32Array }>>;
}
