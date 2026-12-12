const LABEL_LIMIT = 80

const KNOWN_CLIENTS: Record<string, string> = {
  'claude-code': 'Claude Code',
  'claude-ai': 'Claude Desktop',
  'cursor-vscode': 'Cursor',
  'codex-mcp-client': 'Codex'
}

export function clientLabel(name: string | null | undefined): string | undefined {
  const trimmed = name?.trim()
  if (!trimmed) return undefined
  return KNOWN_CLIENTS[trimmed.toLowerCase()] ?? trimmed.slice(0, LABEL_LIMIT).trim()
}

export function clientFromHeader(header: string | string[] | undefined): string | undefined {
  if (typeof header !== 'string') return undefined
  try {
    return clientLabel(decodeURIComponent(header))
  } catch {
    return undefined
  }
}
