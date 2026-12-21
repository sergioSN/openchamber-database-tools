import Redis from 'ioredis'
import { allowEdit, grid, redisRead, requireThat } from './policy.mjs'

const valid = (s) => typeof s === 'string' && s.length <= 16384 && !s.includes('\0')
export async function redis(p, password, r, signal) {
  const db = new Redis({
    host: p.host,
    port: p.port,
    username: p.user || undefined,
    password: password || undefined,
    db: Number(p.database),
    tls: p.tls ? { rejectUnauthorized: true, servername: p.host } : undefined,
    lazyConnect: true,
    enableReadyCheck: false,
    enableOfflineQueue: false,
    retryStrategy: () => null,
    connectTimeout: 5000,
    commandTimeout: 7000,
    maxRetriesPerRequest: 0,
  })
  db.on('error', () => {})
  signal.addEventListener('abort', () => db.disconnect(), { once: true })
  try {
    await db.connect()
    if (r.op === 'test') {
      requireThat((await db.ping()) === 'PONG', 'connect')
      return { ok: true }
    }
    if (r.op === 'query') {
      const [cmd, ...args] = redisRead(r.query)
      return grid([cmd], [[await db.call(cmd, ...args)]])
    }
    const cursor = r.cursor ?? '0'
    requireThat(typeof cursor === 'string' && /^\d{1,20}$/.test(cursor))
    if (r.op === 'keys') {
      const pattern = r.pattern || '*'
      requireThat(valid(pattern) && pattern.length <= 256)
      const [next, keys] = await db.scan(cursor, 'MATCH', pattern, 'COUNT', 60)
      return {
        ...grid(
          ['Key'],
          keys.map((k) => [k]),
        ),
        cursor: next,
      }
    }
    requireThat(valid(r.key))
    const key = r.key
    if (r.op === 'edit') {
      allowEdit(p, r)
      requireThat(valid(r.old) && valid(r.value))
      await db.watch(key)
      const original = await db.getBuffer(key)
      requireThat(original?.equals(Buffer.from(r.old)), 'stale')
      const updated = await db.multi().set(key, r.value, 'KEEPTTL').exec()
      requireThat(updated?.[0]?.[1] === 'OK', 'stale')
      return { ok: true }
    }
    requireThat(r.op === 'value')
    const type = await db.type(key)
    if (type === 'string') return { ...grid(['Value'], [[await db.get(key)]]), type }
    if (type === 'list') {
      const start = Number(cursor)
      requireThat(Number.isSafeInteger(start))
      const rows = await db.lrange(key, start, start + 100)
      return {
        ...grid(
          ['Index', 'Value'],
          rows.map((v, i) => [i + start, v]),
        ),
        type,
        cursor: rows.length > 100 ? String(start + 100) : '0',
      }
    }
    requireThat(['hash', 'zset', 'set'].includes(type), 'unsupported')
    const [next, values] = await db[{ hash: 'hscan', set: 'sscan', zset: 'zscan' }[type]](
      key,
      cursor,
      'COUNT',
      45,
    )
    const rows =
      type === 'set'
        ? values.map((v) => [v])
        : values.reduce((a, x, i) => {
            if (i % 2 === 0) a.push([x, values[i + 1]])
            return a
          }, [])
    return {
      ...grid(type === 'set' ? ['Member'] : type === 'hash' ? ['Field', 'Value'] : ['Member', 'Score'], rows),
      type,
      cursor: next,
    }
  } finally {
    db.disconnect()
  }
}
