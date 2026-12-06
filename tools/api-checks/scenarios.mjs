// Сценарії перевірки POST /api/orders (api/orders.ts).
// Кожен сценарій має:
//   expected  — бажана поведінка (специфікація; за нею працює orders.api.test.mjs);
//   baseline  — що фактично спостерігалось на REVIEWED_SHA (фіксує дефекти рев'ю);
//   defect    — ID дефекту/ризику зі звіту рев'ю (якщо поточна поведінка не відповідає expected).
import { randomUUID } from 'node:crypto'
import { describeResponse } from './harness.mjs'

export const REVIEWED_SHA = '264b3ecb028b0d948b2dd1f18c7b880ce0599049'
export const REVIEWED_BRANCH = 'feat/minimal-cart-and-viber-checkout'

const item = (slug, quality, quantity) => ({ slug, quality, quantity })
const validOrder = (over = {}) => ({
  requestId: randomUUID(),
  name: 'Іван',
  phone: '+380 (50) 123-45-67',
  delivery: 'pickup',
  comment: '',
  website: '',
  items: [item('skifske-zoloto', 'selected', 5)],
  ...over,
})

const jsonError = (r, status) => r.isJson && r.json?.ok === false && (status === undefined || r.status === status)
const plainText = (r, status, body) => r.status === status && !r.isJson && r.body === body

async function single(ctx, options) {
  const r = await ctx.call(options)
  return { ...r, summary: describeResponse(r) }
}

export const scenarios = [
  // ───────── A. Контракт відповідей і валідація ─────────
  {
    id: 'A1', group: 'A', title: 'Некоректний JSON у тілі (стрім)', defect: 'D5',
    input: 'POST; `req.body` відсутнє; тіло-стрім `{bad json`',
    expected: '400 і JSON `{ok:false}`',
    baseline: '500 і JSON `{ok:false}` («Не вдалося обробити замовлення…»)',
    run: ctx => single(ctx, { chunks: [Buffer.from('{bad json')] }),
    expect: r => jsonError(r, 400),
    observed: r => r.status === 500 && r.isJson,
  },
  {
    id: 'A2', group: 'A', title: 'Порожнє тіло (стрім)', defect: 'D5',
    input: 'POST; `req.body` відсутнє; тіло порожнє',
    expected: '400 і JSON `{ok:false}`',
    baseline: '500 і JSON `{ok:false}`',
    run: ctx => single(ctx, { chunks: [] }),
    expect: r => jsonError(r, 400),
    observed: r => r.status === 500 && r.isJson,
  },
  {
    id: 'A3', group: 'A', title: 'Неправильний метод', defect: 'D6',
    input: 'GET /api/orders',
    expected: '405 і JSON `{ok:false}`',
    baseline: '405, звичайний текст `Method not allowed`, без Content-Type',
    run: ctx => single(ctx, { method: 'GET' }),
    expect: r => jsonError(r, 405),
    observed: r => plainText(r, 405, 'Method not allowed'),
  },
  {
    id: 'A4', group: 'A', title: 'Тіло — масив', defect: 'D6',
    input: 'POST; `req.body = []`',
    expected: '400 і JSON `{ok:false}`',
    baseline: '400, текст `Invalid order`, без Content-Type',
    run: ctx => single(ctx, { body: [] }),
    expect: r => jsonError(r, 400),
    observed: r => plainText(r, 400, 'Invalid order'),
  },
  {
    id: 'A5', group: 'A', title: 'Некоректний телефон',
    input: 'Валідне замовлення з `phone: "+380 (50) 123-45-6"`',
    expected: '400 і JSON `{ok:false}`',
    baseline: '400 і JSON «Перевірте дані замовлення, зокрема мобільний номер»',
    run: ctx => single(ctx, { body: validOrder({ phone: '+380 (50) 123-45-6' }) }),
    expect: r => jsonError(r, 400),
    observed: r => r.status === 400 && r.isJson,
  },
  {
    id: 'A6', group: 'A', title: 'Невідомий товар', defect: 'D6 (також D2)',
    input: 'Позиція `{slug:"nope", quality:"selected", quantity:1}`',
    expected: '400 і JSON `{ok:false}`',
    baseline: '400, текст «Один із товарів недоступний», без Content-Type',
    run: ctx => single(ctx, { body: validOrder({ items: [item('nope', 'selected', 1)] }) }),
    expect: r => jsonError(r, 400),
    observed: r => plainText(r, 400, 'Один із товарів недоступний'),
  },
  {
    id: 'A7', group: 'A', title: 'Кількість менша за мінімум', defect: 'D6',
    input: 'Позиція `skifske-zoloto`, `quantity: 0.5` (мінімум 1)',
    expected: '400 і JSON `{ok:false}`',
    baseline: '400, текст «Некоректна кількість товару», без Content-Type',
    run: ctx => single(ctx, { body: validOrder({ items: [item('skifske-zoloto', 'selected', 0.5)] }) }),
    expect: r => jsonError(r, 400),
    observed: r => plainText(r, 400, 'Некоректна кількість товару'),
  },
  {
    id: 'A8', group: 'A', title: 'Товар не в наявності', defect: 'D6',
    input: 'Позиція `idared` (availability: out_of_stock)',
    expected: '400 і JSON `{ok:false}`',
    baseline: '400, текст «Один із товарів недоступний», без Content-Type',
    run: ctx => single(ctx, { body: validOrder({ items: [item('idared', 'selected', 1)] }) }),
    expect: r => jsonError(r, 400),
    observed: r => plainText(r, 400, 'Один із товарів недоступний'),
  },
  {
    id: 'A9', group: 'A', title: 'Другий сорт для товару без другого сорту', defect: 'D6',
    input: 'Позиція `kapusta-bilokachanna`, `quality: "second"`',
    expected: '400 і JSON `{ok:false}`',
    baseline: '400, текст «Один із товарів недоступний», без Content-Type',
    run: ctx => single(ctx, { body: validOrder({ items: [item('kapusta-bilokachanna', 'second', 1)] }) }),
    expect: r => jsonError(r, 400),
    observed: r => plainText(r, 400, 'Один із товарів недоступний'),
  },
  {
    id: 'A10', group: 'A', title: 'Доставка до Луцька нижче мінімуму', defect: 'D6',
    input: '`delivery: "lutsk"`, 5 кг × 25 грн = 125 грн (мінімум 500 грн)',
    expected: '400 і JSON `{ok:false}`',
    baseline: '400, текст «Доставка до Луцька доступна для замовлень від 500 грн», без Content-Type',
    run: ctx => single(ctx, { body: validOrder({ delivery: 'lutsk' }) }),
    expect: r => jsonError(r, 400),
    observed: r => plainText(r, 400, 'Доставка до Луцька доступна для замовлень від 500 грн'),
  },
  {
    id: 'A11', group: 'A', title: 'requestId не є UUID', defect: 'D8',
    input: '`requestId` = 36 дефісів',
    expected: '400 (суворий UUID)',
    baseline: '200 `{ok:true}` — замовлення прийнято',
    run: ctx => single(ctx, { body: validOrder({ requestId: '-'.repeat(36) }) }),
    expect: r => r.status === 400,
    observed: r => r.status === 200 && r.json?.ok === true,
  },
  {
    id: 'A12', group: 'A', title: 'Заповнений honeypot',
    input: '`website: "http://spam"`',
    expected: '200 `{ok:true}`, у Telegram нічого не надіслано',
    baseline: '200 `{ok:true}`, повідомлень у Telegram: 0',
    run: ctx => single(ctx, { body: validOrder({ website: 'http://spam' }) }),
    expect: r => r.status === 200 && r.json?.ok === true && r.telegramMessages === 0,
    observed: r => r.status === 200 && r.json?.ok === true && r.telegramMessages === 0,
  },
  {
    id: 'A13', group: 'A', title: 'Не задано змінну середовища Telegram', defect: 'D6',
    input: 'Валідне замовлення; змінну `TELEGRAM_CHAT_ID` видалено',
    expected: '503 і JSON `{ok:false}`',
    baseline: '503, текст «Замовлення тимчасово недоступні», без Content-Type',
    async run(ctx) {
      const saved = process.env.TELEGRAM_CHAT_ID
      delete process.env.TELEGRAM_CHAT_ID
      try { return await single(ctx, { body: validOrder() }) } finally { process.env.TELEGRAM_CHAT_ID = saved }
    },
    expect: r => jsonError(r, 503),
    observed: r => plainText(r, 503, 'Замовлення тимчасово недоступні'),
  },

  // ───────── B. Ідемпотентність і повторні запити ─────────
  {
    id: 'B1', group: 'B', title: 'Послідовний повтор з тим самим requestId',
    input: 'Два однакові запити поспіль, Telegram працює',
    expected: '1-й: 200; 2-й: 200 з `duplicate:true`; у Telegram 1 повідомлення',
    baseline: 'Як очікувалось',
    async run(ctx) {
      const order = validOrder()
      const first = await ctx.call({ body: order })
      const second = await ctx.call({ body: order })
      const telegramMessages = ctx.telegram.texts.length
      return { first: first.status, second: second.status, duplicate: second.json?.duplicate, telegramMessages,
        summary: `1-й: ${first.status}; 2-й: ${second.status} (duplicate=${second.json?.duplicate}); повідомлень у Telegram: ${telegramMessages}` }
    },
    expect: o => o.first === 200 && o.second === 200 && o.duplicate === true && o.telegramMessages === 1,
    observed: o => o.first === 200 && o.second === 200 && o.duplicate === true && o.telegramMessages === 1,
  },
  {
    id: 'B2', group: 'B', title: 'Паралельні запити з тим самим requestId',
    input: 'Два запити одночасно; Telegram відповідає з затримкою 80 мс',
    expected: 'Один 200 і один 409 (або 200 duplicate); у Telegram 1 повідомлення',
    baseline: 'Статуси 200 і 409; у Telegram 1 повідомлення',
    async run(ctx) {
      ctx.telegram.mode = 'slow'
      const order = validOrder()
      const [a, b] = await Promise.all([ctx.call({ body: order }), ctx.call({ body: order })])
      const telegramMessages = ctx.telegram.texts.length
      return { statuses: [a.status, b.status], telegramMessages,
        summary: `Статуси: ${a.status} і ${b.status}; повідомлень у Telegram: ${telegramMessages}` }
    },
    expect: o => o.telegramMessages === 1 && o.statuses.includes(200),
    observed: o => o.telegramMessages === 1 && o.statuses[0] === 200 && o.statuses[1] === 409,
  },
  {
    id: 'B3', group: 'B', title: 'Telegram доставив, але відповідь втрачено; клієнт повторює', defect: 'D4',
    input: '1-й запит: Telegram записує повідомлення і кидає TimeoutError; 2-й: той самий requestId, Telegram працює',
    expected: 'Усього 1 повідомлення в Telegram (без дубля)',
    baseline: '1-й: 500; 2-й: 200; усього 2 повідомлення — дубль замовлення',
    async run(ctx) {
      const order = validOrder()
      ctx.telegram.mode = 'deliver_then_timeout'
      const first = await ctx.call({ body: order })
      ctx.telegram.mode = 'ok'
      const retry = await ctx.call({ body: order })
      const telegramMessages = ctx.telegram.texts.length
      return { first: first.status, retry: retry.status, telegramMessages,
        summary: `1-й: ${first.status}; повтор: ${retry.status}; усього повідомлень у Telegram: ${telegramMessages}` }
    },
    expect: o => o.telegramMessages === 1,
    observed: o => o.first === 500 && o.retry === 200 && o.telegramMessages === 2,
  },
  {
    id: 'B4', group: 'B', title: 'Той самий requestId, але інший склад замовлення', defect: 'D3',
    input: '1-й: 5 кг «Скіфське золото»; 2-й з тим самим ID: 20 кг «Райка»',
    expected: '2-й запит: 409 (ID уже використано з іншим вмістом); у Telegram 1 повідомлення',
    baseline: '2-й: 200 `{ok:true,duplicate:true}` — змінене замовлення мовчки відкинуте; у Telegram 1 повідомлення',
    async run(ctx) {
      const id = randomUUID()
      const first = await ctx.call({ body: validOrder({ requestId: id }) })
      const second = await ctx.call({ body: validOrder({ requestId: id, items: [item('raika', 'selected', 20)] }) })
      const telegramMessages = ctx.telegram.texts.length
      return { first: first.status, second: second.status, duplicate: second.json?.duplicate, telegramMessages,
        summary: `1-й: ${first.status}; 2-й: ${second.status} (duplicate=${second.json?.duplicate}); повідомлень у Telegram: ${telegramMessages}` }
    },
    expect: o => o.second === 409 && o.telegramMessages === 1,
    observed: o => o.first === 200 && o.second === 200 && o.duplicate === true && o.telegramMessages === 1,
  },

  // ───────── C. Зловживання та ліміти ─────────
  {
    id: 'C1', group: 'C', title: 'Потік запитів з різними requestId', defect: 'R1',
    input: '200 валідних замовлень поспіль, кожне з новим UUID',
    expected: 'Є відповіді 429, і до Telegram потрапляє менше ніж 200 повідомлень',
    baseline: 'Прийнято 200 із 200; у Telegram 200 повідомлень; жодного 429',
    async run(ctx) {
      let accepted = 0, rateLimited = 0
      for (let i = 0; i < 200; i++) {
        const r = await ctx.call({ body: validOrder() })
        if (r.status === 200) accepted++
        if (r.status === 429) rateLimited++
      }
      const telegramMessages = ctx.telegram.texts.length
      return { accepted, rateLimited, telegramMessages,
        summary: `Прийнято: ${accepted}/200; відповідей 429: ${rateLimited}; повідомлень у Telegram: ${telegramMessages}` }
    },
    expect: o => o.rateLimited > 0 && o.telegramMessages < 200,
    observed: o => o.accepted === 200 && o.rateLimited === 0 && o.telegramMessages === 200,
  },
  {
    id: 'C2', group: 'C', title: 'Telegram відповідає 429', defect: 'D6 (і R1)',
    input: 'Валідне замовлення; підмінений Telegram повертає HTTP 429',
    expected: 'JSON `{ok:false}` зі статусом 429, 502 або 503',
    baseline: '502, текст «Не вдалося надіслати замовлення», без Content-Type',
    run: async ctx => { ctx.telegram.mode = 'http429'; return single(ctx, { body: validOrder() }) },
    expect: r => r.isJson && r.json?.ok === false && [429, 502, 503].includes(r.status),
    observed: r => plainText(r, 502, 'Не вдалося надіслати замовлення'),
  },
  {
    id: 'C3', group: 'C', title: '30 однакових позицій по 999 кг; максимальні імʼя й коментар', defect: 'R8',
    input: '30 × `{snizhnyi-kalvil, second, 999}`; імʼя `Ї`×80; коментар `я`×500; `delivery: "lutsk"`',
    expected: '400 (дублікати позицій відхиляються)',
    baseline: '200; сума в повідомленні 599400 грн; довжина повідомлення 2953 із 4096',
    async run(ctx) {
      const order = validOrder({
        items: Array.from({ length: 30 }, () => item('snizhnyi-kalvil', 'second', 999)),
        name: 'Ї'.repeat(80), comment: 'я'.repeat(500), delivery: 'lutsk',
      })
      const r = await ctx.call({ body: order })
      const text = ctx.telegram.texts[0] ?? ''
      const total = text.match(/Разом: (.*) грн/)?.[1] ?? null
      return { status: r.status, total, messageLength: text.length,
        summary: `${r.status}; сума в повідомленні: ${total} грн; довжина повідомлення: ${text.length}/4096` }
    },
    // Довжина ≤ 4096 (ліміт Telegram) на цьому SHA дотримується, тому окремої перевірки не потребує;
    // дефектом є саме прийняття дублікатів і нереалістичної суми.
    expect: o => o.status === 400,
    observed: o => o.status === 200 && o.total === '599400' && o.messageLength === 2953 && o.messageLength <= 4096,
  },

  // ───────── D. Читання тіла зі стріму ─────────
  {
    id: 'D1', group: 'D', title: 'Межа шматка стріму розрізає UTF-8 символ', defect: 'D7',
    input: 'Валідне замовлення з імʼям `Іванна`; тіло зі стріму розбито так, що перша літера імені розрізана навпіл',
    expected: '200 `{ok:true}`',
    baseline: '400 «Перевірте дані замовлення, зокрема мобільний номер» (імʼя зіпсоване)',
    async run(ctx) {
      const raw = Buffer.from(JSON.stringify(validOrder({ name: 'Іванна' })))
      const cut = raw.indexOf(Buffer.from('Іванна')) + 1
      return single(ctx, { chunks: [raw.subarray(0, cut), raw.subarray(cut)] })
    },
    expect: r => r.status === 200 && r.json?.ok === true,
    observed: r => r.status === 400 && r.isJson,
  },
]
