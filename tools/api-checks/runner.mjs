import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import { clearContext, createContext, installFetchMock, restoreFetch, setDefaultEnv } from './harness.mjs'

/** Запускає один сценарій у «свіжому» екземплярі модуля обробника (власний стан Map/Set). */
export async function runScenario(scenario, handlerFile) {
  const originalEnv = new Map([
    ['TELEGRAM_BOT_TOKEN', process.env.TELEGRAM_BOT_TOKEN],
    ['TELEGRAM_CHAT_ID', process.env.TELEGRAM_CHAT_ID],
  ])
  const originalError = console.error
  installFetchMock()
  try {
    setDefaultEnv()
    console.error = () => {}
    // Guard imports too: modules may use fetch during initialization.
    const url = `${pathToFileURL(handlerFile).href}?execution=${randomUUID()}`
    const { default: handler } = await import(url)
    const ctx = createContext(handler)
    const observation = await scenario.run(ctx)
    return {
      id: scenario.id,
      meetsExpected: Boolean(scenario.expect(observation)),
      matchesBaseline: Boolean(scenario.observed(observation)),
      actual: observation.summary,
      error: null,
    }
  } catch (error) {
    return { id: scenario.id, meetsExpected: false, matchesBaseline: false, actual: null, error: String(error?.stack ?? error) }
  } finally {
    clearContext()
    restoreFetch()
    console.error = originalError
    for (const [name, value] of originalEnv) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
}
