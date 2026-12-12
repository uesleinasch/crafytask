import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import electronPath from 'electron'
import { expect, it } from 'vitest'

const ROOT = resolve(__dirname, '..')

it('o sandbox do modo código roda no Node do Electron', () => {
  const out = execFileSync(
    electronPath as unknown as string,
    [resolve(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', 'src/main/mcp/codeMode/'],
    { cwd: ROOT, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8' }
  )
  expect(out).toMatch(/Tests\s+\d+ passed/)
})
