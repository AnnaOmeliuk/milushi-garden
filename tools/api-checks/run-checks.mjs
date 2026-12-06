#!/usr/bin/env node
// CLI: node run-checks.mjs [--repo <шлях>] [--baseline] [--only A1,B3] [--json файл] [--md файл] [--list]
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { buildApi } from './build.mjs'
import { runScenario } from './runner.mjs'
import { REVIEWED_BRANCH, REVIEWED_SHA, scenarios } from './scenarios.mjs'

function parseArgs(argv) {
  const args = { repo: process.cwd(), baseline: false, only: null, json: null, md: null, list: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--repo') args.repo = requiredValue(argv, ++i, a)
    else if (a === '--baseline') args.baseline = true
    else if (a === '--only') args.only = requiredValue(argv, ++i, a).split(',').map(s => s.trim().toUpperCase()).filter(Boolean)
    else if (a === '--json') args.json = requiredValue(argv, ++i, a)
    else if (a === '--md') args.md = requiredValue(argv, ++i, a)
    else if (a === '--list') args.list = true
    else if (a === '-h' || a === '--help') { console.log('Див. README.md'); process.exit(0) }
    else { console.error(`Невідомий аргумент: ${a}`); process.exit(2) }
  }
  if (args.only?.length === 0) throw new Error('--only requires at least one scenario ID')
  const knownIds = new Set(scenarios.map(s => s.id))
  const unknownIds = args.only?.filter(id => !knownIds.has(id)) ?? []
  if (unknownIds.length) throw new Error(`Unknown scenario ID(s): ${unknownIds.join(', ')}`)
  return args
}

function requiredValue(argv, index, option) {
  const value = argv[index]
  if (!value || value.startsWith('--')) throw new Error(`${option} requires a value`)
  return value
}

function repoHead(repo) {
  const r = spawnSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : null
}

const cell = text => String(text).replaceAll('|', '\\|').replaceAll('\n', ' ')
const mark = ok => (ok ? 'так' : 'ні')

function markdownReport({ head, results, date }) {
  const lines = [
    '# Сценарії перевірки POST /api/orders',
    '',
    `- Гілка: \`${REVIEWED_BRANCH}\``,
    `- Базовий коміт рев'ю: \`${REVIEWED_SHA}\``,
    `- Коміт, на якому виконано цей прогін: \`${head ?? 'невідомо (не git-репозиторій)'}\``,
    `- Дата прогону: ${date}`,
    '- «Відповідає очікуванню» — чи збігається фактична поведінка з бажаною (специфікацією).',
    '- «Збігається з baseline» — чи відтворює прогін те, що спостерігалось на базовому коміті.',
    '',
  ]
  const groups = { A: 'A. Контракт відповідей і валідація', B: 'B. Ідемпотентність і повторні запити', C: 'C. Зловживання та ліміти', D: 'D. Читання тіла зі стріму' }
  for (const [group, title] of Object.entries(groups)) {
    const groupScenarios = scenarios.filter(x => x.group === group && results.some(r => r.id === x.id))
    if (groupScenarios.length === 0) continue
    lines.push(`## ${title}`, '', '| ID | Сценарій | Вхідні дані | Очікуваний результат | Фактичний результат | Відповідає очікуванню | Збігається з baseline | Дефект |', '| --- | --- | --- | --- | --- | --- | --- | --- |')
    for (const s of groupScenarios) {
      const r = results.find(x => x.id === s.id)
      lines.push(`| ${s.id} | ${cell(s.title)} | ${cell(s.input)} | ${cell(s.expected)} | ${cell(r?.actual ?? `ПОМИЛКА: ${r?.error}`)} | ${mark(r?.meetsExpected)} | ${mark(r?.matchesBaseline)} | ${cell(s.defect ?? '—')} |`)
    }
    lines.push('')
  }
  return lines.join('\n')
}

let args
try {
  args = parseArgs(process.argv.slice(2))
} catch (error) {
  console.error(`Argument error: ${error.message}`)
  process.exit(2)
}
if (args.list) {
  for (const s of scenarios) console.log(`${s.id.padEnd(4)} ${s.title}`)
  process.exit(0)
}

const repo = resolve(args.repo)
const head = repoHead(repo)
if (head && head !== REVIEWED_SHA) {
  console.warn(`УВАГА: HEAD репозиторію ${head.slice(0, 7)} відрізняється від базового ${REVIEWED_SHA.slice(0, 7)}.`)
  console.warn('Результати «відповідає очікуванню» залишаються чинними, а «збігається з baseline» може розійтися.\n')
}

const outDir = mkdtempSync(join(tmpdir(), 'milushi-api-checks-'))
try {
const { handlerFile } = buildApi({ repo, outDir })

const selected = scenarios.filter(s => !args.only || args.only.includes(s.id))
if (selected.length === 0) throw new Error('No scenarios selected')
const results = []
for (const s of selected) results.push(await runScenario(s, handlerFile))

console.log(`Гілка ${REVIEWED_BRANCH}, базовий SHA ${REVIEWED_SHA.slice(0, 7)}, прогін на ${head ? head.slice(0, 7) : 'невідомо'}\n`)
console.log('ID   Очікув.  Baseline  Фактичний результат')
for (const r of results) {
  console.log(`${r.id.padEnd(4)} ${mark(r.meetsExpected).padEnd(8)} ${mark(r.matchesBaseline).padEnd(9)} ${r.actual ?? `ПОМИЛКА: ${r.error}`}`)
}

const failedExpectation = results.filter(r => !r.meetsExpected)
const failedBaseline = results.filter(r => !r.matchesBaseline)
console.log(`\nВідповідають очікуванню: ${results.length - failedExpectation.length}/${results.length}`)
console.log(`Збігаються з baseline:   ${results.length - failedBaseline.length}/${results.length}`)

const date = new Date().toISOString()
if (args.json) writeFileSync(args.json, JSON.stringify({ branch: REVIEWED_BRANCH, reviewedSha: REVIEWED_SHA, runOnSha: head, date, results }, null, 2) + '\n')
if (args.md) writeFileSync(args.md, markdownReport({ head, results, date }) + '\n')

// Режим за замовчуванням: код 1, якщо є невідповідність очікуванню (дефекти рев'ю).
// --baseline: код 1, лише якщо поведінка відрізняється від зафіксованої на базовому SHA.
process.exitCode = (args.baseline ? failedBaseline : failedExpectation).length > 0 ? 1 : 0
} finally {
  // This directory is created above by this process with a fixed prefix.
  rmSync(outDir, { recursive: true, force: true })
}
