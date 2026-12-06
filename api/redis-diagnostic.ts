
import { randomUUID, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { loadServerConfig } from '../server/config.js'
import { createRedisClient } from '../server/redis.js'

const QA_TTL_SECONDS = 60
const EXPIRATION_TTL_SECONDS = 2

type CheckStatus = 'PASS' | 'FAIL' | 'NOT_RUN'

type DiagnosticChecks = {
  ping: CheckStatus
  lifecycle: CheckStatus
  atomicNx: CheckStatus
  expiration: CheckStatus
  cleanup: CheckStatus
}

function respond(
  res: ServerResponse,
  status: number,
  body: object,
) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify(body))
}

function isAuthorized(
  authorization: string | undefined,
  secret: string,
): boolean {
  if (!authorization) return false

  const match = /^Bearer ([0-9a-f]{64})$/i.exec(
    authorization,
  )

  if (!match) return false

  return timingSafeEqual(
    Buffer.from(match[1], 'ascii'),
    Buffer.from(secret, 'ascii'),
  )
}

function requireCondition(condition: boolean): void {
  if (!condition) {
    throw new Error('DIAGNOSTIC_CHECK_FAILED')
  }
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
) {
  res.setHeader('Cache-Control', 'no-store')

  if (process.env.VERCEL_ENV !== 'preview') {
    respond(res, 404, {
      ok: false,
      code: 'NOT_FOUND',
    })
    return
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    respond(res, 405, {
      ok: false,
      code: 'METHOD_NOT_ALLOWED',
    })
    return
  }

  const secret = process.env.REDIS_DIAGNOSTIC_SECRET

  if (!secret || !/^[0-9a-f]{64}$/i.test(secret)) {
    respond(res, 503, {
      ok: false,
      code: 'DIAGNOSTIC_UNAVAILABLE',
    })
    return
  }

  if (!isAuthorized(req.headers.authorization, secret)) {
    respond(res, 401, {
      ok: false,
      code: 'UNAUTHORIZED',
    })
    return
  }

  const checks: DiagnosticChecks = {
    ping: 'NOT_RUN',
    lifecycle: 'NOT_RUN',
    atomicNx: 'NOT_RUN',
    expiration: 'NOT_RUN',
    cleanup: 'NOT_RUN',
  }

  try {
    const redis = createRedisClient(loadServerConfig())
    const runId = randomUUID()

    const lifecycleKey = `qa:${runId}:lifecycle`
    const atomicKey = `qa:${runId}:atomic`
    const expirationKey = `qa:${runId}:expiration`

    const touchedKeys = new Set<string>()

    try {
      checks.ping = 'FAIL'
      await redis.ping()
      checks.ping = 'PASS'

      checks.lifecycle = 'FAIL'
      touchedKeys.add(lifecycleKey)

      requireCondition(
        await redis.set(lifecycleKey, 'qa-original', {
          ttlSeconds: QA_TTL_SECONDS,
          onlyIfAbsent: true,
        }),
      )

      requireCondition(
        await redis.get(lifecycleKey) === 'qa-original',
      )

      requireCondition(
        !(await redis.set(lifecycleKey, 'qa-replacement', {
          ttlSeconds: QA_TTL_SECONDS,
          onlyIfAbsent: true,
        })),
      )

      requireCondition(
        await redis.get(lifecycleKey) === 'qa-original',
      )

      requireCondition(
        await redis.del(lifecycleKey) === 1,
      )

      requireCondition(
        await redis.get(lifecycleKey) === null,
      )

      checks.lifecycle = 'PASS'

      checks.atomicNx = 'FAIL'
      touchedKeys.add(atomicKey)

      const results = await Promise.allSettled([
        redis.set(atomicKey, 'qa-a', {
          ttlSeconds: QA_TTL_SECONDS,
          onlyIfAbsent: true,
        }),
        redis.set(atomicKey, 'qa-b', {
          ttlSeconds: QA_TTL_SECONDS,
          onlyIfAbsent: true,
        }),
      ])

      const [first, second] = results

      if (
        first.status !== 'fulfilled' ||
        second.status !== 'fulfilled'
      ) {
        throw new Error('DIAGNOSTIC_CHECK_FAILED')
      }

      requireCondition(first.value !== second.value)

      const expectedValue = first.value ? 'qa-a' : 'qa-b'

      requireCondition(
        await redis.get(atomicKey) === expectedValue,
      )

      checks.atomicNx = 'PASS'

      checks.expiration = 'FAIL'
      touchedKeys.add(expirationKey)

      requireCondition(
        await redis.set(expirationKey, 'qa-expiration', {
          ttlSeconds: EXPIRATION_TTL_SECONDS,
          onlyIfAbsent: true,
        }),
      )

      requireCondition(
        await redis.get(expirationKey) === 'qa-expiration',
      )

      await delay(2500)

      requireCondition(
        await redis.get(expirationKey) === null,
      )

      checks.expiration = 'PASS'
    } catch {
      // Never expose raw errors or sensitive data.
    } finally {
      checks.cleanup = 'FAIL'

      const cleanupResults = await Promise.allSettled(
        [...touchedKeys].map(async (key) => {
          await redis.del(key)
          requireCondition(await redis.get(key) === null)
        }),
      )

      if (
        cleanupResults.every(
          (result) => result.status === 'fulfilled',
        )
      ) {
        checks.cleanup = 'PASS'
      }
    }

    const ok = Object.values(checks).every(
      (status) => status === 'PASS',
    )

    respond(res, ok ? 200 : 500, {
      ok,
      checks,
    })
  } catch {
    respond(res, 503, {
      ok: false,
      code: 'DIAGNOSTIC_UNAVAILABLE',
    })
  }
}
