#!/usr/bin/env node
// Uso: node scripts/coverage-report.mjs [--files N] [--check]
// Lê coverage/coverage-summary.json (npm run test:coverage) e agrupa por área de scripts/coverage-areas.json.
import { readFileSync } from 'node:fs'
import { resolve, relative } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const args = process.argv.slice(2)
const filesArg = args.indexOf('--files')
const topFiles = filesArg >= 0 ? Number(args[filesArg + 1] ?? 5) : 0
const check = args.includes('--check')

const summary = JSON.parse(readFileSync(resolve(root, 'coverage/coverage-summary.json'), 'utf8'))
const areas = JSON.parse(readFileSync(resolve(root, 'scripts/coverage-areas.json'), 'utf8')).areas

// Pasta termina em '/'; o prefixo mais longo vence, então um arquivo pode sair da área da pasta dele.
function areaOf(file, list) {
  let best = null
  for (const area of list) {
    for (const prefix of area.paths) {
      if (file.startsWith(prefix) && (!best || prefix.length > best.len))
        best = { area, len: prefix.length }
    }
  }
  return best?.area ?? null
}

const totals = new Map(areas.map((a) => [a.name, { covered: 0, total: 0, files: [] }]))
const unmapped = { covered: 0, total: 0 }
for (const [abs, data] of Object.entries(summary)) {
  if (abs === 'total') continue
  const file = relative(root, abs)
  const area = areaOf(file, areas)
  const { covered, total } = data.lines
  if (!area) {
    unmapped.covered += covered
    unmapped.total += total
    continue
  }
  const t = totals.get(area.name)
  t.covered += covered
  t.total += total
  t.files.push({ file, covered, total })
}

const pct = (c, t) => (t ? (100 * c) / t : 100)
let failed = 0
const lines = []
for (const area of areas) {
  const t = totals.get(area.name)
  const p = pct(t.covered, t.total)
  const ok = p >= area.target
  if (!ok) failed++
  lines.push(
    `${ok ? 'OK ' : 'BAIXO'} ${area.tier.padEnd(7)} ${area.name.padEnd(28)} ${p.toFixed(1).padStart(5)}% / ${area.target}%  (${t.covered}/${t.total})`
  )
  if (topFiles && !ok) {
    t.files
      .sort((a, b) => b.total - b.covered - (a.total - a.covered))
      .slice(0, topFiles)
      .forEach((f) =>
        lines.push(
          `        ${f.file} ${pct(f.covered, f.total).toFixed(0)}% (${f.total - f.covered} sem cobertura)`
        )
      )
  }
}
const all = summary.total.lines
lines.push(
  `TOTAL ${all.pct}% (${all.covered}/${all.total}); fora de área: ${unmapped.total} linhas`
)
console.log(lines.join('\n'))
if (check && failed) {
  console.error(`${failed} área(s) abaixo da meta`)
  process.exit(1)
}
