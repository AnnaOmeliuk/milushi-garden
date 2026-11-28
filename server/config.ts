import type { ServerEnvironment } from './types.js'

export const ORDER_LIMITS = Object.freeze({
  maxBodyBytes: 12_000,
  maxItems: 30,
  minNameLength: 2,
  maxNameLength: 80,
  maxCommentLength: 500,
  minQuantity: 1,
  maxQuantity: 999,
  quantityStep: 0.5,
  deliveryMinimumKopiykas: 50_000,
  telegramTimeoutMs: 10_000,
  telegramMaxMessageLength: 4096,
  redisTimeoutMs: 3000,
  orderTtlSeconds: 7 * 24 * 60 * 60,
})

export type ServerConfig = {
  environment: ServerEnvironment
  telegram: { token: string; chatId: string }
  redis: { url: string; token: string }
  hmacSecret: string
}

type Env = Readonly<Record<string, string | undefined>>

export class ConfigurationError extends Error {
  constructor(field: string) {
    super(`Missing or invalid server configuration: ${field}`)
    this.name = 'ConfigurationError'
  }
}

function required(env: Env, field: string): string {
  const value = env[field]
  if (!value || value.trim() !== value || !value.trim()) {
    throw new ConfigurationError(field)
  }
  return value
}

export function loadServerConfig(env: Env = process.env): ServerConfig {
  const environment = env.VERCEL_ENV
  if (environment !== 'preview' && environment !== 'production' && environment !== 'development') {
    throw new ConfigurationError('VERCEL_ENV')
  }

  const token = required(env, 'TELEGRAM_BOT_TOKEN')
  const chatId = required(env, 'TELEGRAM_CHAT_ID')
  const redisUrl = required(env, 'KV_REST_API_URL')
  const redisToken = required(env, 'KV_REST_API_TOKEN')
  const hmacSecret = required(env, 'ORDER_HMAC_SECRET')

  if (!/^\d+:[A-Za-z0-9_-]+$/.test(token)) {
    throw new ConfigurationError('TELEGRAM_BOT_TOKEN')
  }
  if (!/^-?\d+$/.test(chatId) || /^-?0+$/.test(chatId)) {
    throw new ConfigurationError('TELEGRAM_CHAT_ID')
  }

  let url: URL
  try {
    url = new URL(redisUrl)
  } catch {
    throw new ConfigurationError('KV_REST_API_URL')
  }
  if (url.protocol !== 'https:' || url.username || url.password ||
      url.search || url.hash || url.pathname !== '/') {
    throw new ConfigurationError('KV_REST_API_URL')
  }
  if (/\s/.test(redisToken)) {
    throw new ConfigurationError('KV_REST_API_TOKEN')
  }
  if (!/^[0-9a-f]{64}$/i.test(hmacSecret)) {
    throw new ConfigurationError('ORDER_HMAC_SECRET')
  }

  return {
    environment,
    telegram: { token, chatId },
    redis: { url: url.origin, token: redisToken },
    hmacSecret,
  }
}
