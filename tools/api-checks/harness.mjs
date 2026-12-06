// Підміна req/res Node та Telegram (глобальний fetch). Жодних справжніх мережевих викликів.
import { Readable } from 'node:stream'

const realFetch = globalThis.fetch
let activeTelegram = null

export function installFetchMock() {
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith('https://api.telegram.org/')) {
      throw new Error(`Несподіваний мережевий виклик у тесті: ${url}`)
    }
    if (!activeTelegram) throw new Error('Telegram mock викликано без активного контексту сценарію')
    return activeTelegram.handle(JSON.parse(init.body))
  }
}
export function restoreFetch() { globalThis.fetch = realFetch }
export function clearContext() { activeTelegram = null }

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

export function setDefaultEnv() {
  process.env.TELEGRAM_BOT_TOKEN = '123456:TEST_TOKEN_NOT_REAL'
  process.env.TELEGRAM_CHAT_ID = '-100123456'
}

/** Режими підміненого Telegram:
 *  ok                   — 200, повідомлення записується
 *  slow                 — як ok, але з затримкою 80 мс (для перевірки паралельних запитів)
 *  http429              — Telegram відповідає 429 (повідомлення не доставляється)
 *  deliver_then_timeout — повідомлення доставлено, але відповідь «втрачено» (виняток TimeoutError)
 */
export function createContext(handler) {
  const telegram = {
    mode: 'ok',
    texts: [],
    async handle(body) {
      if (this.mode === 'slow') await sleep(80)
      if (this.mode === 'http429') return new Response('{"ok":false,"error_code":429}', { status: 429 })
      this.texts.push(body.text)
      if (this.mode === 'deliver_then_timeout') throw new DOMException('timeout', 'TimeoutError')
      return new Response('{"ok":true}', { status: 200 })
    },
  }
  activeTelegram = telegram

  function makeRes() {
    const res = { status: 200, headers: {}, body: '' }
    res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v }
    res.writeHead = (status, headers = {}) => {
      res.status = status
      for (const k in headers) res.headers[k.toLowerCase()] = headers[k]
      return res
    }
    res.end = (body = '') => { res.body = String(body); return res }
    return res
  }

  // body    — як після розбору на платформі (req.body); chunks — сире тіло через стрім.
  function makeReq({ body, chunks, headers = {}, method = 'POST' }) {
    const req = Readable.from(chunks ?? [])
    req.method = method
    req.headers = headers
    if (body !== undefined) req.body = body
    return req
  }

  async function call(options) {
    const res = makeRes()
    await handler(makeReq(options), res)
    const contentType = res.headers['content-type'] ?? null
    let json = null
    try { json = JSON.parse(res.body) } catch { /* не JSON */ }
    return {
      status: res.status,
      contentType,
      isJson: Boolean(contentType && contentType.includes('application/json') && json !== null),
      json,
      body: res.body,
      telegramMessages: telegram.texts.length,
    }
  }

  return { telegram, call }
}

export function describeResponse(r) {
  const kind = r.contentType ? (r.isJson ? 'JSON' : r.contentType) : 'без Content-Type'
  return `${r.status} ${kind}: ${r.body.slice(0, 90)}`
}
