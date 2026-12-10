import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { GitOpResult } from '@shared/gitTypes'
import { commit, stage, unstage } from './gitWrite'

const base = mkdtempSync(join(tmpdir(), 'pamis-git-write-'))
const globalConfig = join(base, 'gitconfig-vazio')
writeFileSync(globalConfig, '')
vi.stubEnv('GIT_CONFIG_GLOBAL', globalConfig)
vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
afterAll(() => {
  vi.unstubAllEnvs()
  rmSync(base, { recursive: true, force: true })
})

const git = (dir: string, ...args: string[]): string =>
  execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: 'pipe' })

function configure(dir: string): void {
  git(dir, 'config', 'user.name', 't')
  git(dir, 'config', 'user.email', 't@t')
  git(dir, 'config', 'commit.gpgsign', 'false')
}

let count = 0
function repo(): string {
  const dir = join(base, `r${count++}`)
  mkdirSync(dir)
  git(dir, 'init', '-q', '-b', 'main')
  configure(dir)
  return dir
}

function write(dir: string, name: string, text = `${name}\n`): void {
  writeFileSync(join(dir, name), text)
}

function seeded(): string {
  const dir = repo()
  write(dir, 'a.txt')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'base')
  return dir
}

function brief(result: GitOpResult): string[] {
  const status = result.status
  if (!status?.ok) throw new Error(`sem status: ${JSON.stringify(result)}`)
  return status.files.map((f) => `${f.staged ? 'S' : 'W'} ${f.status} ${f.path}`).sort()
}

describe('stage e unstage', () => {
  it('caminho é literal; apagado entra no index; todos de uma vez', async () => {
    const dir = seeded()
    write(dir, '*.txt')
    write(dir, 'b.txt')
    rmSync(join(dir, 'a.txt'))
    const literal = await stage(dir, ['*.txt'])
    expect(brief(literal)).toEqual(['S A *.txt', 'W D a.txt', 'W U b.txt'])
    expect(brief(await stage(dir, ['a.txt']))).toEqual(['S A *.txt', 'S D a.txt', 'W U b.txt'])
    expect(brief(await stage(dir, null))).toEqual(['S A *.txt', 'S A b.txt', 'S D a.txt'])
    expect(brief(await unstage(dir, ['a.txt']))).toEqual(['S A *.txt', 'S A b.txt', 'W D a.txt'])
    expect(brief(await unstage(dir, null))).toEqual(['W D a.txt', 'W U *.txt', 'W U b.txt'])
  })

  it('unstage em repo sem commit', async () => {
    const dir = repo()
    write(dir, 'a.txt')
    write(dir, 'b.txt')
    await stage(dir, null)
    expect(brief(await unstage(dir, ['a.txt']))).toEqual(['S A b.txt', 'W U a.txt'])
    expect(brief(await unstage(dir, null))).toEqual(['W U a.txt', 'W U b.txt'])
  })

  it('unstage de todos preserva o merge em andamento', async () => {
    const dir = seeded()
    git(dir, 'switch', '-qc', 'outra')
    write(dir, 'c.txt')
    git(dir, 'add', '-A')
    git(dir, 'commit', '-qm', 'c')
    git(dir, 'switch', '-q', 'main')
    git(dir, 'merge', '-q', '--no-ff', '--no-commit', 'outra')
    expect(brief(await unstage(dir, null))).toEqual(['W U c.txt'])
    expect(existsSync(join(dir, '.git', 'MERGE_HEAD'))).toBe(true)
  })

  it('caminho perigoso ou lista vazia são recusados', async () => {
    const dir = seeded()
    expect(await stage(dir, ['../fora'])).toEqual({ ok: false, kind: 'bad-path' })
    expect(await unstage(dir, ['.git/config'])).toEqual({ ok: false, kind: 'bad-path' })
    expect(await stage(dir, [])).toEqual({ ok: false, kind: 'bad-path' })
  })

  it('pasta fora de repo e pasta que sumiu', async () => {
    const fora = join(base, 'fora')
    mkdirSync(fora)
    expect(await stage(fora, null)).toEqual({ ok: false, kind: 'not-repo' })
    expect(await stage(join(base, 'sumiu'), null)).toMatchObject({ kind: 'dir-missing' })
    expect(await commit(null, 'x')).toEqual({ ok: false, kind: 'no-dir' })
  })

  it('index.lock: espera o lock sair; preso vira locked e o lock fica', async () => {
    const dir = seeded()
    write(dir, 'b.txt')
    const lock = join(dir, '.git', 'index.lock')
    writeFileSync(lock, '')
    setTimeout(() => rmSync(lock), 300)
    expect(await stage(dir, null)).toMatchObject({ ok: true })

    writeFileSync(lock, '')
    write(dir, 'c.txt')
    expect(await stage(dir, null)).toMatchObject({
      ok: false,
      kind: 'locked',
      output: expect.stringContaining('index.lock')
    })
    expect(existsSync(lock)).toBe(true)
  })
})

describe('commit', () => {
  it('grava e devolve o hash; sem nada no stage é nothing', async () => {
    const dir = seeded()
    expect(await commit(dir, 'nada')).toMatchObject({ ok: false, kind: 'nothing' })
    write(dir, 'b.txt')
    await stage(dir, null)
    const done = await commit(dir, '-m não é opção')
    expect(done).toMatchObject({ ok: true, hash: git(dir, 'rev-parse', '--short', 'HEAD').trim() })
    expect(git(dir, 'log', '-1', '--format=%s')).toBe('-m não é opção\n')
    expect(brief(done)).toEqual([])
  })

  it('primeiro commit e assinatura desligada mesmo com commit.gpgsign', async () => {
    const dir = repo()
    git(dir, 'config', 'commit.gpgsign', 'true')
    git(dir, 'config', 'gpg.program', 'false')
    write(dir, 'a.txt')
    await stage(dir, null)
    expect(await commit(dir, 'primeiro')).toMatchObject({ ok: true })
  })

  it('hook que falha devolve a saída dele; o stage fica', async () => {
    const dir = seeded()
    const hooks = join(dir, 'ganchos')
    mkdirSync(hooks)
    writeFileSync(join(hooks, 'pre-commit'), '#!/bin/sh\necho "lint falhou em b.txt"\nexit 1\n', {
      mode: 0o755
    })
    git(dir, 'config', 'core.hooksPath', hooks)
    write(dir, 'b.txt')
    await stage(dir, ['b.txt'])
    const result = await commit(dir, 'com hook')
    expect(result).toMatchObject({ ok: false, kind: 'hook-failed', output: 'lint falhou em b.txt' })
    expect(brief(result)).toContain('S A b.txt')
  })

  it('identidade ausente é erro', async () => {
    const dir = seeded()
    git(dir, 'config', 'user.useConfigOnly', 'true')
    git(dir, 'config', '--unset', 'user.name')
    git(dir, 'config', '--unset', 'user.email')
    write(dir, 'b.txt')
    await stage(dir, null)
    expect(await commit(dir, 'sem nome')).toMatchObject({ ok: false, kind: 'error' })
  })

  it('a fila do repo segue a ordem das chamadas', async () => {
    const dir = seeded()
    write(dir, 'b.txt')
    const [staged, done] = await Promise.all([stage(dir, null), commit(dir, 'na fila')])
    expect(staged.ok).toBe(true)
    expect(done).toMatchObject({ ok: true })
  })
})
