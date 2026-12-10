import type { GitOpKind, GitOpResult } from '@shared/gitTypes'
import { failure, openRepo, readStatus, runGit, type GitRun, type RunGit } from './git'
import { classifyCommit, clipOutput, isIndexLocked, safeRepoPath } from './gitParse'

const LOCAL_MS = 10_000
const COMMIT_MS = 120_000
const LOCK_TRIES = 3
const LOCK_WAIT_MS = 250

type Env = Record<string, string | undefined>
type Failed = Extract<GitOpResult, { ok: false }>
type Outcome = Omit<Extract<GitOpResult, { ok: true }>, 'status'> | Omit<Failed, 'status'>

const PROMPTLESS: Env = {
  GIT_EDITOR: ':',
  GCM_INTERACTIVE: 'never',
  SSH_ASKPASS_REQUIRE: 'never',
  GIT_ASKPASS: undefined
}
// hooks herdam o env do git: com pathspec literal, um hook que passa glob ao git quebraria
const HOOK_ENV: Env = { ...PROMPTLESS, GIT_LITERAL_PATHSPECS: undefined }
const NO_ASKPASS = ['-c', 'core.askPass=']

type Lane = 'local' | 'net'
const lanes = new Map<string, Promise<unknown>>()
let opening: Promise<unknown> = Promise.resolve()

function enqueue<T>(root: string, lane: Lane, job: () => Promise<T>): Promise<T> {
  const key = `${lane}:${root}`
  const next = (lanes.get(key) ?? Promise.resolve()).then(job)
  const tail = next.catch(() => undefined)
  lanes.set(key, tail)
  void tail.then(() => {
    if (lanes.get(key) === tail) lanes.delete(key)
  })
  return next
}

interface Repo {
  root: string
  gitDir: string
}

function inRepo(
  dir: string | null,
  run: RunGit,
  lane: Lane,
  op: (repo: Repo) => Promise<GitOpResult>
): Promise<GitOpResult> {
  const opened = opening.then(() => openRepo(dir, run))
  opening = opened.catch(() => undefined)
  return opened.then((repo) =>
    'ok' in repo
      ? { ok: false, kind: repo.reason, ...(repo.message ? { output: repo.message } : {}) }
      : enqueue(repo.root, lane, () => op(repo))
  )
}

async function settle(root: string, run: RunGit, result: Outcome): Promise<GitOpResult> {
  return { ...result, status: await readStatus(root, run) } as GitOpResult
}

function failed(result: GitRun, kind: GitOpKind, timeoutMs: number): Omit<Failed, 'status'> {
  if (result.missing) return { ok: false, kind: 'git-missing' }
  const output = result.timedOut
    ? (failure(result, timeoutMs).message ?? '')
    : clipOutput(`${result.stdout}\n${result.stderr}`)
  return { ok: false, kind, output }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

async function runLocal(
  run: RunGit,
  root: string,
  args: string[],
  timeoutMs = LOCAL_MS,
  env = PROMPTLESS
): Promise<GitRun> {
  for (let attempt = 1; ; attempt++) {
    const result = await run(root, [...NO_ASKPASS, ...args], undefined, { timeoutMs, env })
    if (result.code === 0 || !isIndexLocked(result.stderr) || attempt === LOCK_TRIES) return result
    await sleep(LOCK_WAIT_MS)
  }
}

function localFailure(result: GitRun, timeoutMs = LOCAL_MS): Omit<Failed, 'status'> {
  return failed(result, isIndexLocked(result.stderr) ? 'locked' : 'error', timeoutMs)
}

function safePaths(paths: string[] | null): string[] | null | undefined {
  if (paths === null) return null
  const safe = paths.map(safeRepoPath)
  return safe.length > 0 && safe.every((p) => p !== null) ? (safe as string[]) : undefined
}

function changeIndex(
  dir: string | null,
  paths: string[] | null,
  run: RunGit,
  args: (paths: string[] | null) => string[]
): Promise<GitOpResult> {
  const safe = safePaths(paths)
  if (safe === undefined) return Promise.resolve({ ok: false, kind: 'bad-path' })
  return inRepo(dir, run, 'local', async ({ root }) => {
    const result = await runLocal(run, root, args(safe))
    return settle(root, run, result.code === 0 ? { ok: true } : localFailure(result))
  })
}

export function stage(
  dir: string | null,
  paths: string[] | null,
  run: RunGit = runGit
): Promise<GitOpResult> {
  return changeIndex(dir, paths, run, (safe) => ['add', '-A', ...(safe ? ['--', ...safe] : [])])
}

export function unstage(
  dir: string | null,
  paths: string[] | null,
  run: RunGit = runGit
): Promise<GitOpResult> {
  // sem pathspec, o reset apagaria o MERGE_HEAD de um merge em andamento
  return changeIndex(dir, paths, run, (safe) => ['reset', '-q', '--', ...(safe ?? ['.'])])
}

export function commit(
  dir: string | null,
  message: string,
  run: RunGit = runGit
): Promise<GitOpResult> {
  return inRepo(dir, run, 'local', async ({ root }) => {
    const staged = await run(root, ['diff', '--cached', '--quiet'])
    if (staged.code === 0) return settle(root, run, { ok: false, kind: 'nothing' })
    if (staged.code !== 1) return settle(root, run, localFailure(staged))
    const result = await runLocal(
      run,
      root,
      ['-c', 'commit.gpgsign=false', 'commit', '-m', message],
      COMMIT_MS,
      HOOK_ENV
    )
    if (result.code !== 0) {
      const kind = isIndexLocked(result.stderr) ? 'locked' : classifyCommit(result)
      return settle(root, run, failed(result, kind, COMMIT_MS))
    }
    const head = await run(root, ['rev-parse', '--short', 'HEAD'])
    return settle(root, run, { ok: true, hash: head.stdout.trim() })
  })
}
