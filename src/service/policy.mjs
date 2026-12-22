import { rdsEndpoint } from '../rds.mjs'

// Client libraries can leave a promise pending after a dropped socket.
export function abortable(signal, pending) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
    if (signal.aborted) abort()
  })
}
export function requireThat(value, code = 'invalid') {
  if (!value) throw new Error(code)
}
export function select(text) {
  requireThat(typeof text === 'string' && text.length <= 30000)
  const query = text.trim().replace(/;$/, '').trim()
  // Conservative input guard. A read-only transaction and restricted DB role are essential.
  requireThat(/^(select|with)\b/i.test(query) && !/[;\0\p{Bidi_Control}]|\/\*|--|#|:=/u.test(query), 'unsafe')
  requireThat(
    !/\b(insert|update|delete|replace|drop|create|alter|truncate|grant|revoke|call|execute|load|copy|into|lock|set|prepare|do|merge|notify|listen|sleep|benchmark|get_lock|release_lock|load_file|set_config|nextval|setval|pg_[a-z_]*(?:sleep|file|lock|backend|notify|log|config)[a-z_]*|lo_[a-z_]+|dblink\w*)\b/i.test(
      query,
    ),
    'unsafe',
  )
  return query
}
export function redisRead(text) {
  requireThat(
    typeof text === 'string' && text.length < 4096 && !/[\r\n\0\p{Bidi_Control}]/u.test(text),
    'unsafe',
  )
  const [command, ...args] = text.trim().split(/\s+/),
    cmd = command.toUpperCase()
  requireThat(
    cmd === 'PING'
      ? args.length === 0
      : cmd === 'HGET'
        ? args.length === 2
        : [
            'GET',
            'TYPE',
            'TTL',
            'PTTL',
            'STRLEN',
            'LLEN',
            'HLEN',
            'SCARD',
            'ZCARD',
            'EXISTS',
            'XLEN',
          ].includes(cmd) && args.length === 1,
    'unsafe',
  )
  return [cmd, ...args]
}
export function canEditProfile(p) {
  return p.engine !== 'bigquery' && ['dev', 'test'].includes(p.env) && rdsEndpoint(p)?.kind !== 'reader'
}
export function allowEdit(p, r) {
  requireThat(canEditProfile(p) && r.editing === true && r.confirmed === true, 'readonly')
}
export function collect() {
  const result = { rows: [], more: false, clipped: false }
  const encoder = new TextEncoder()
  let size = 0
  function add(row) {
    if (result.rows.length === 100) {
      result.more = true
      return false
    }
    const cells = row.map((x) => {
      if (x === null) return null
      if (x instanceof Uint8Array) {
        result.clipped = true
        return '[binary]'
      }
      const str = typeof x === 'object' ? JSON.stringify(x) : String(x)
      if (str.length > 16384) {
        result.clipped = true
        return str.slice(0, 16384) + '…'
      }
      return str
    })
    size += encoder.encode(JSON.stringify(cells)).byteLength
    if (size > 1500000) {
      result.clipped = true
      return false
    }
    result.rows.push(cells)
    return true
  }
  return { add, finish: (columns) => ({ columns, ...result }) }
}
export function grid(columns, rows) {
  const page = collect()
  for (const row of rows) if (!page.add(row)) break
  return page.finish(columns)
}
