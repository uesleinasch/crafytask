const SEPARATORS = new Set([';', '&', '|', '\n', '(', ')', '`', '{', '}'])
const WRAPPERS = new Set([
  'sudo',
  'doas',
  'env',
  'command',
  'builtin',
  'exec',
  'nohup',
  'time',
  'nice',
  'ionice',
  'timeout',
  'stdbuf',
  'xargs',
  'rtk'
])
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish'])
const GIT_OPTIONS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace'])
const BROAD_PATH = /^(\.|\.\/|\.\.|\.\.\/|\*|:\/.*|:\(top\).*)$/
const ASSIGNMENT = /^[A-Za-z_]\w*=/
const WRAPPER_ARG = /^(-.*|\d+(\.\d+)?[smhd]?)$/

function splitCommands(text: string): string[][] {
  const commands: string[][] = []
  let words: string[] = []
  let word: string | null = null
  let quote: '"' | "'" | null = null
  const endWord = (): void => {
    if (word !== null) words.push(word)
    word = null
  }
  const endCommand = (): void => {
    endWord()
    if (words.length) commands.push(words)
    words = []
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quote === "'") {
      if (c === "'") quote = null
      else word += c
    } else if (quote === '"') {
      if (c === '"') quote = null
      else if (c === '\\' && i + 1 < text.length) word += text[++i]
      else word += c
    } else if (c === "'" || c === '"') {
      quote = c
      word ??= ''
    } else if (c === '\\' && i + 1 < text.length) {
      word = (word ?? '') + text[++i]
    } else if (c === '$' && text[i + 1] === '(') {
      endCommand()
      i++
    } else if (SEPARATORS.has(c)) {
      endCommand()
    } else if (/\s/.test(c)) {
      endWord()
    } else {
      word = (word ?? '') + c
    }
  }
  endCommand()
  return commands
}

const substitutions = (text: string): string[] =>
  [...text.matchAll(/\$\(([^()]*)\)|`([^`]*)`/g)].map((m) => m[1] ?? m[2])

const shortFlags = (arg: string): string => (/^-[A-Za-z]+$/.test(arg) ? arg.slice(1) : '')

function unwrap(words: string[]): string[] {
  let i = 0
  while (i < words.length) {
    const name = words[i].split('/').pop() ?? ''
    if (ASSIGNMENT.test(words[i])) i++
    else if (WRAPPERS.has(name)) {
      i++
      while (i < words.length && WRAPPER_ARG.test(words[i])) i += /^-[ug]$/.test(words[i]) ? 2 : 1
    } else break
  }
  const rest = words.slice(i)
  if (rest.length) rest[0] = rest[0].split('/').pop() ?? rest[0]
  return rest
}

function gitArgs(words: string[]): string[] {
  let i = 1
  while (i < words.length && words[i].startsWith('-')) {
    i += GIT_OPTIONS_WITH_VALUE.has(words[i]) ? 2 : 1
  }
  return words.slice(i)
}

function dangerousGit(words: string[]): string | null {
  const [sub, ...args] = gitArgs(words)
  const has = (...flags: string[]): boolean => args.some((a) => flags.includes(a))
  const hasShort = (letter: string): boolean => args.some((a) => shortFlags(a).includes(letter))
  const positional = args.filter((a) => !a.startsWith('-'))
  switch (sub) {
    case 'push':
      if (has('--force', '--force-if-includes') || hasShort('f')) return 'git push --force'
      if (args.some((a) => a.startsWith('--force-with-lease'))) return 'git push --force-with-lease'
      if (positional.some((a) => a.startsWith('+'))) return 'git push +ref'
      if (has('--delete') || hasShort('d') || positional.some((a) => a.startsWith(':')))
        return 'git push --delete'
      if (has('--mirror', '--prune')) return 'git push --mirror/--prune'
      return null
    case 'reset':
      return has('--hard') ? 'git reset --hard' : null
    case 'clean':
      return has('--dry-run') || hasShort('n') ? null : 'git clean'
    case 'branch':
      if (hasShort('D')) return 'git branch -D'
      return (has('--delete') || hasShort('d')) && (has('--force') || hasShort('f'))
        ? 'git branch -D'
        : null
    case 'checkout': {
      if (has('--force') || hasShort('f')) return 'git checkout --force'
      const paths = args.includes('--') ? args.slice(args.indexOf('--') + 1) : positional
      return paths.some((a) => BROAD_PATH.test(a)) ? 'git checkout -- .' : null
    }
    case 'restore': {
      const onlyStaged = (has('--staged') || hasShort('S')) && !(has('--worktree') || hasShort('W'))
      return !onlyStaged && positional.some((a) => BROAD_PATH.test(a)) ? 'git restore .' : null
    }
    case 'stash':
      return args[0] === 'drop' || args[0] === 'clear' ? `git stash ${args[0]}` : null
    default:
      return null
  }
}

function dangerousWords(raw: string[], depth: number): string | null {
  const words = unwrap(raw)
  const [name, ...args] = words
  if (!name) return null
  if (name === 'git') return dangerousGit(words)
  if (name === 'rm') {
    const recursive = args.some(
      (a) => a === '--recursive' || /[rR]/.test(shortFlags(a)) || a === '--no-preserve-root'
    )
    return recursive ? 'rm -r' : null
  }
  if (name === 'eval') return check(args.join(' '), depth + 1)
  if (SHELLS.has(name)) {
    const flag = args.findIndex((a) => shortFlags(a).includes('c'))
    return flag >= 0 && args[flag + 1] ? check(args[flag + 1], depth + 1) : null
  }
  return null
}

function check(text: string, depth: number): string | null {
  if (depth > 4) return null
  for (const inner of substitutions(text)) {
    const found = check(inner, depth + 1)
    if (found) return found
  }
  for (const words of splitCommands(text)) {
    const found = dangerousWords(words, depth)
    if (found) return found
  }
  return null
}

/** Rótulo do primeiro comando git/rm destrutivo do texto (compostos, wrappers e `sh -c` incluídos), ou null. */
export const dangerousCommand = (command: string): string | null => check(command, 0)

export function commandGuardOutput(command: unknown): string {
  const label = typeof command === 'string' ? dangerousCommand(command) : null
  if (!label) return ''
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'ask',
      permissionDecisionReason: `${label} apaga ou reescreve dados: só roda com a permissão do usuário na Pamis.`
    }
  })
}

export const startCommandError = (command: string): string | null => {
  const label = dangerousCommand(command)
  return label
    ? `O comando inicial tem ${label}, que apaga ou reescreve dados: configure pela tela da task, não pelo MCP.`
    : null
}
