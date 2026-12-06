import { ORDER_LIMITS, type ServerConfig } from './config.js'

export type RedisErrorCode =
  | 'REDIS_TIMEOUT'
  | 'REDIS_NETWORK_ERROR'
  | 'REDIS_AUTH_ERROR'
  | 'REDIS_RATE_LIMITED'
  | 'REDIS_HTTP_ERROR'
  | 'REDIS_COMMAND_ERROR'
  | 'REDIS_INVALID_RESPONSE'
  | 'REDIS_INVALID_ARGUMENT'

export class RedisError extends Error {
  readonly code: RedisErrorCode

  constructor(code: RedisErrorCode) {
    super(code)
    this.name = 'RedisError'
    this.code = code
  }
}

export type RedisSetOptions = {
  ttlSeconds: number
  onlyIfAbsent?: boolean
}

export interface RedisClient {
  ping(): Promise<void>
  get(key: string): Promise<string | null>
  set(key: string, value: string, options: RedisSetOptions): Promise<boolean>
  del(key: string): Promise<number>
}

type RedisCommand =
  | ['PING']
  | ['GET', string]
  | ['SET', string, string, 'EX', number]
  | ['SET', string, string, 'EX', number, 'NX']
  | ['DEL', string]

export function createRedisClient(config: ServerConfig): RedisClient {
  const { environment } = config
  const { url, token } = config.redis
  if (environment !== 'preview' && environment !== 'production' && environment !== 'development') {
    throw new RedisError('REDIS_INVALID_ARGUMENT')
  }

  let endpoint: URL
  try {
    endpoint = new URL(url)
  } catch {
    throw new RedisError('REDIS_INVALID_ARGUMENT')
  }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
      endpoint.search || endpoint.hash || endpoint.pathname !== '/' ||
      typeof token !== 'string' || !/^[!-~]+$/.test(token)) {
    throw new RedisError('REDIS_INVALID_ARGUMENT')
  }

  function prefixedKey(key: string): string {
    if (typeof key !== 'string' || !key || /[\s\p{Cc}\p{Cf}]/u.test(key) || key.startsWith('milushi:')) {
      throw new RedisError('REDIS_INVALID_ARGUMENT')
    }
    return `milushi:${environment}:${key}`
  }

  async function execute(command: RedisCommand): Promise<unknown> {
    const signal = AbortSignal.timeout(ORDER_LIMITS.redisTimeoutMs)
    try {
      const response = await fetch(endpoint.origin, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(command),
        redirect: 'error',
        cache: 'no-store',
        signal,
      })

      if (response.status === 401 || response.status === 403) {
        throw new RedisError('REDIS_AUTH_ERROR')
      }
      if (response.status === 429) {
        throw new RedisError('REDIS_RATE_LIMITED')
      }
      if (!response.ok && response.status !== 400) {
        throw new RedisError('REDIS_HTTP_ERROR')
      }

      const body = await response.text()
      let payload: unknown
      try {
        payload = JSON.parse(body)
      } catch {
        throw new RedisError(response.ok ? 'REDIS_INVALID_RESPONSE' : 'REDIS_HTTP_ERROR')
      }
      if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
        throw new RedisError(response.ok ? 'REDIS_INVALID_RESPONSE' : 'REDIS_HTTP_ERROR')
      }
      const record = payload as Record<string, unknown>
      if (Object.hasOwn(record, 'error')) {
        if (typeof record.error === 'string' && !Object.hasOwn(record, 'result')) {
          throw new RedisError('REDIS_COMMAND_ERROR')
        }
        throw new RedisError('REDIS_INVALID_RESPONSE')
      }
      if (!response.ok) {
        throw new RedisError('REDIS_HTTP_ERROR')
      }
      if (!Object.hasOwn(record, 'result')) {
        throw new RedisError('REDIS_INVALID_RESPONSE')
      }
      return record.result
    } catch (error) {
      if (signal.aborted) {
        throw new RedisError('REDIS_TIMEOUT')
      }
      if (error instanceof RedisError) {
        throw error
      }
      throw new RedisError('REDIS_NETWORK_ERROR')
    }
  }

  return {
    async ping() {
      if (await execute(['PING']) !== 'PONG') {
        throw new RedisError('REDIS_INVALID_RESPONSE')
      }
    },
    async get(key) {
      const result = await execute(['GET', prefixedKey(key)])
      if (result !== null && typeof result !== 'string') {
        throw new RedisError('REDIS_INVALID_RESPONSE')
      }
      return result
    },
    async set(key, value, options) {
      const fullKey = prefixedKey(key)
      if (typeof value !== 'string' || !options ||
          !Number.isSafeInteger(options.ttlSeconds) || options.ttlSeconds <= 0 ||
          (options.onlyIfAbsent !== undefined && typeof options.onlyIfAbsent !== 'boolean')) {
        throw new RedisError('REDIS_INVALID_ARGUMENT')
      }
      const command: RedisCommand = options.onlyIfAbsent
        ? ['SET', fullKey, value, 'EX', options.ttlSeconds, 'NX']
        : ['SET', fullKey, value, 'EX', options.ttlSeconds]
      const result = await execute(command)
      if (result === 'OK') return true
      if (result === null && options.onlyIfAbsent) return false
      throw new RedisError('REDIS_INVALID_RESPONSE')
    },
    async del(key) {
      const result = await execute(['DEL', prefixedKey(key)])
      if (result !== 0 && result !== 1) {
        throw new RedisError('REDIS_INVALID_RESPONSE')
      }
      return result
    },
  }
}
