import { join } from 'node:path'
import type { ClaudeDiscovery, ClaudeItem, ClaudeItemSource } from '@shared/types'

export interface DiscoveryFs {
  /** Nomes dentro da pasta; [] se ela não existe. */
  readDir: (path: string) => string[]
  /** Conteúdo do arquivo; null se ele não existe. */
  readFile: (path: string) => string | null
}

interface InstalledPlugin {
  scope?: string
  projectPath?: string
  installPath?: string
}

export function parseFrontmatter(text: string): Record<string, string> {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  if (lines[0]?.trim() !== '---') return {}
  const fields: Record<string, string> = {}
  let key: string | null = null
  for (const line of lines.slice(1)) {
    if (line.trim() === '---') break
    const match = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line)
    if (match) {
      key = match[1]
      const value = match[2].trim()
      fields[key] = /^[|>][-+]?$/.test(value) ? '' : unquote(value)
    } else if (key && /^\s+\S/.test(line)) {
      fields[key] = `${fields[key]} ${line.trim()}`.trim()
    }
  }
  return fields
}

function unquote(value: string): string {
  if (value.length >= 2 && /^(["']).*\1$/.test(value)) {
    if (value.startsWith('"')) {
      try {
        return JSON.parse(value)
      } catch {
        return value.slice(1, -1)
      }
    }
    return value.slice(1, -1).replace(/''/g, "'")
  }
  return value
}

function item(
  fs: DiscoveryFs,
  path: string,
  fallbackName: string,
  source: ClaudeItemSource,
  plugin: string | null
): ClaudeItem | null {
  const text = fs.readFile(path)
  if (text === null) return null
  const meta = parseFrontmatter(text)
  const base = meta.name?.trim() || fallbackName
  const model = meta.model?.trim()
  return {
    name: plugin ? `${plugin}:${base}` : base,
    description: meta.description?.trim() ?? '',
    model: model && model !== 'inherit' ? model : null,
    source,
    plugin,
    path
  }
}

function scan(
  fs: DiscoveryFs,
  root: string,
  source: ClaudeItemSource,
  plugin: string | null
): ClaudeDiscovery {
  const agentsDir = join(root, 'agents')
  const skillsDir = join(root, 'skills')
  const agents = fs
    .readDir(agentsDir)
    .filter((f) => f.endsWith('.md'))
    .map((f) => item(fs, join(agentsDir, f), f.slice(0, -3), source, plugin))
  const skills = fs
    .readDir(skillsDir)
    .map((d) => item(fs, join(skillsDir, d, 'SKILL.md'), d, source, plugin))
  return {
    agents: agents.filter((a): a is ClaudeItem => a !== null),
    skills: skills.filter((s): s is ClaudeItem => s !== null)
  }
}

function installedPlugins(
  fs: DiscoveryFs,
  home: string,
  projectDir: string | null
): { name: string; path: string }[] {
  const text = fs.readFile(join(home, '.claude', 'plugins', 'installed_plugins.json'))
  if (!text) return []
  let plugins: Record<string, InstalledPlugin[]>
  try {
    plugins = (JSON.parse(text) as { plugins?: Record<string, InstalledPlugin[]> }).plugins ?? {}
  } catch {
    return []
  }
  const found: { name: string; path: string }[] = []
  for (const [key, installs] of Object.entries(plugins)) {
    const install = (Array.isArray(installs) ? installs : []).find(
      (i) => i.installPath && (i.scope === 'user' || (!!projectDir && i.projectPath === projectDir))
    )
    if (install?.installPath) found.push({ name: key.split('@')[0], path: install.installPath })
  }
  return found
}

/** Agentes e skills do usuário (~/.claude), do projeto (<pasta>/.claude) e dos plugins instalados. */
export function discoverClaude(opts: {
  home: string
  projectDir: string | null
  fs: DiscoveryFs
}): ClaudeDiscovery {
  const { home, projectDir, fs } = opts
  const parts = [
    scan(fs, join(home, '.claude'), 'usuario', null),
    ...(projectDir ? [scan(fs, join(projectDir, '.claude'), 'projeto', null)] : []),
    ...installedPlugins(fs, home, projectDir).map((p) => scan(fs, p.path, 'plugin', p.name))
  ]
  const byName = (a: ClaudeItem, b: ClaudeItem): number => a.name.localeCompare(b.name)
  return {
    agents: parts.flatMap((p) => p.agents).sort(byName),
    skills: parts.flatMap((p) => p.skills).sort(byName)
  }
}

export function isDiscoveredFile(found: ClaudeDiscovery, path: unknown): path is string {
  return typeof path === 'string' && [...found.agents, ...found.skills].some((i) => i.path === path)
}
