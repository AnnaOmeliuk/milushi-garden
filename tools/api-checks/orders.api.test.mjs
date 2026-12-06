// Інтеграція в автотести проєкту без нових залежностей: node --test
//   REPO=<корінь проєкту> node --test orders.api.test.mjs
// Відомі дефекти рев'ю позначені як `todo`: вони показуються, але не валять запуск.
// STRICT=1 — todo стають звичайними тестами (використовуйте після виправлень).
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test, { after, before } from 'node:test'
import { buildApi } from './build.mjs'
import { runScenario } from './runner.mjs'
import { REVIEWED_SHA, scenarios } from './scenarios.mjs'

const strict = process.env.STRICT === '1'
let handlerFile
let outDir

before(() => {
  const repo = resolve(process.env.REPO || process.cwd())
  outDir = mkdtempSync(join(tmpdir(), 'milushi-api-test-'))
  try {
    handlerFile = buildApi({ repo, outDir }).handlerFile
  } catch (error) {
    rmSync(outDir, { recursive: true, force: true })
    outDir = null
    throw error
  }
})

after(() => {
  if (outDir) rmSync(outDir, { recursive: true, force: true })
})

for (const scenario of scenarios) {
  let result
  test(`${scenario.id} executes in the isolated harness`, async () => {
    result = await runScenario(scenario, handlerFile)
    assert.equal(result.error, null, result.error ?? '')
  })
  if (!strict && scenario.defect) {
    // The probe above remains non-todo, so harness failures cannot be hidden.
    test(`${scenario.id} ${scenario.title}`, { todo: `${scenario.defect}: відомий дефект на ${REVIEWED_SHA.slice(0, 7)}` })
    continue
  }
  test(`${scenario.id} ${scenario.title}`, async () => {
    assert.ok(result, 'Harness test did not produce a result')
    assert.equal(result.error, null, result.error ?? '')
    assert.ok(result.meetsExpected, `Очікувалось: ${scenario.expected}\nФактично: ${result.actual}`)
  })
}
