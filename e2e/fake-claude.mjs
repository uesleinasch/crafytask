import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { callTool } from './mcp.mjs'

const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf(name)
  return i < 0 ? null : args[i + 1]
}
const emit = (event) => process.stdout.write(`${JSON.stringify(event)}\n`)

const prompt = readFileSync(0, 'utf8')
const resumed = flag('--resume')
const sessionId = resumed ?? randomUUID()
emit({ type: 'system', subtype: 'init', session_id: sessionId, model: 'fake' })

let result = resumed ? `RETOMADA: ${prompt}` : `ECO: ${prompt}`
const call = !resumed && /RODAR_WORKFLOW (\d+) (\S+)/.exec(prompt)
if (call) {
  const server = JSON.parse(readFileSync(flag('--mcp-config'), 'utf8')).mcpServers.pamis
  const sub = await callTool(server.url, server.headers.Authorization, 'run_workflow', {
    workflow_id: Number(call[1]),
    input: call[2]
  })
  result = `SUB ${sub.status}: ${sub.output}`
} else if (!resumed && prompt.includes('DORMIR')) {
  await sleep(30_000)
}

emit({
  type: 'result',
  subtype: 'success',
  is_error: false,
  result,
  session_id: sessionId,
  total_cost_usd: 0.01,
  num_turns: 1
})
