/** Resolve quando a subida do MCP terminou (ou falhou); nunca rejeita. */
export function mcpStartSettled(
  enabled: boolean,
  start: () => Promise<void>,
  onError: (error: unknown) => void
): Promise<void> {
  if (!enabled) return Promise.resolve()
  return start().catch(onError)
}
