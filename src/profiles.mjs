import { rdsEndpoint } from './rds.mjs'

export const engines = { mariadb: 3306, mysql: 3306, postgresql: 5432, redis: 6379 }
export const environments = ['dev', 'test', 'pre', 'prod', 'other']
function field(value, max = 160) {
  if (typeof value !== 'string' || value.length > max || /[\0-\x1f\x7f\p{Bidi_Control}]/u.test(value))
    throw Error('invalid')
  return value.trim()
}
export const defaultMaxMiB = 100
export const largestMaxMiB = 10240

function googleFields(raw) {
  const clean = (value, pattern) => {
    if (typeof value !== 'string' || !pattern.test(value.trim())) throw Error('bigquery')
    return value.trim()
  }
  const project = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/
  const projectId = clean(raw.projectId, project)
  const maxMiB = raw.maxMiB === undefined ? defaultMaxMiB : raw.maxMiB
  if (!Number.isSafeInteger(maxMiB) || maxMiB < 1 || maxMiB > largestMaxMiB) throw Error('bigquery')
  return {
    projectId,
    billingProject: clean(raw.billingProject === '' ? projectId : (raw.billingProject ?? projectId), project),
    datasetId: clean(raw.datasetId ?? '', /^[a-zA-Z0-9_]{0,1024}$/),
    location: clean(raw.location ?? '', /^(?:[a-z][a-z0-9-]{0,62})?$/i),
    maxMiB,
  }
}
export function profile(raw) {
  const { engine } = raw
  const name = field(raw.name)
  if (!name) throw Error('invalid')
  const base = {
    id: typeof raw.id === 'string' && /^[a-f0-9-]{36}$/i.test(raw.id) ? raw.id : crypto.randomUUID(),
    name,
    engine,
    env: environments.includes(raw.env) ? raw.env : 'other',
    scope: field(raw.scope ?? '', 1024),
    folder: field(raw.folder ?? '', 96),
  }
  if (engine === 'bigquery') return { ...base, ...googleFields(raw) }
  if (typeof engine !== 'string' || !Object.hasOwn(engines, engine)) throw Error('engine')
  const host = field(raw.host, 253).replace(/^\[(.+)\]$/, '$1')
  if (host.includes(':')) {
    if (!/^[\da-f:.]+$/i.test(host)) throw Error('host')
    new URL('http://[' + host + ']')
  } else if (!/^[a-z0-9_][a-z0-9_.-]*$/i.test(host) || host.includes('..')) throw Error('host')
  const port = Number(raw.port),
    user = field(raw.user ?? ''),
    database = field(raw.database ?? '')
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('invalid')
  if (engine === 'redis' && (!/^\d{1,5}$/.test(database || '0') || Number(database) > 65535))
    throw Error('invalid')
  return {
    ...base,
    host,
    port,
    user,
    database: database || (engine === 'redis' ? '0' : ''),
    tls: raw.tls === true,
  }
}
const googleTarget = (p) => [p.projectId, p.billingProject, p.datasetId, p.location]

export function identity(p) {
  if (p.engine === 'bigquery')
    return JSON.stringify([p.id, p.scope, p.engine, ...googleTarget(p), p.maxMiB, p.env])
  return JSON.stringify([p.id, p.scope, p.engine, p.host, p.port, p.database, p.user, p.tls, p.env])
}
export function endpoint(raw) {
  const jdbc = raw.trim().replace(/^jdbc:/i, '')
  const input = jdbc.replace(/^aws-wrapper:/i, '')
  if (!/^(?:mysql|mariadb|postgresql|postgres|rediss?):\/\//i.test(input) || /[\s\\$<>]/.test(input))
    throw Error('invalid')
  const url = new URL(input),
    kind = url.protocol.slice(0, -1)
  const engine = kind === 'rediss' ? 'redis' : kind === 'postgres' ? 'postgresql' : kind
  const database = decodeURIComponent(url.pathname.replace(/^\//, '')) || (engine === 'redis' ? '0' : '')
  if (/[/\\$?#@;=&%\x00-\x1f\x7f]/.test(database) || url.hash) throw Error('invalid')
  const tls =
    kind === 'rediss' ||
    Array.from(url.searchParams).some(
      ([k, v]) =>
        /^(ssl|sslmode|usessl|requiressl|tls)$/i.test(k) && !/^(0|false|disable|disabled)$/i.test(v),
    )
  const { host, port } = profile({
    name: 'import',
    engine,
    database,
    host: url.hostname,
    port: url.port || engines[engine],
    tls,
  })
  const aws = rdsEndpoint({ engine, host })
  if (input !== jdbc && !aws) throw Error('invalid')
  return { engine, host, port, database, tls: !!aws || tls }
}
function sameSource(a, b) {
  if (a.id === b.id) return true
  if (a.scope !== b.scope || a.engine !== b.engine || a.name !== b.name) return false
  if (a.engine === 'bigquery') {
    const target = googleTarget(b)
    return googleTarget(a).every((v, i) => v === target[i])
  }
  return (
    a.host === b.host &&
    a.port === b.port &&
    a.database === b.database &&
    (!a.user || !b.user || a.user === b.user)
  )
}
export function merge(saved, profiles) {
  const result = [...saved]
  for (const p of profiles) if (!result.some((a) => sameSource(a, p))) result.push(p)
  return result
}
export function suggestEnvironment(name, database, host) {
  const all = [name, database, host].join(' ')
  // DNS suffixes like .cluster.local must never suggest write access.
  if (/(?:^|[^a-z0-9])(?:prod|prd|production|producción|live)\d*(?:[^a-z0-9]|$)/i.test(all)) return 'prod'
  if (/(?:^|[^a-z0-9])(?:pre|preprod|preproduction|staging|stage)\d*(?:[^a-z0-9]|$)/i.test(all)) return 'pre'
  const labels = [name.split('@')[0], database].join(' ')
  const test = /(?:^|[^a-z0-9])(?:test|testing|qa)\d*(?:[^a-z0-9]|$)/i.test(labels)
  const dev = /(?:^|[^a-z0-9])(?:dev|development)\d*(?:[^a-z0-9]|$)/i.test(labels)
  if (test === dev) return 'other'
  return test ? 'test' : 'dev'
}

// Parse in the panel. Never send the XML, its options, or its original URLs to the service.
export function importSources(xmlFiles, scope = '') {
  const sources = new Map()
  let skipped = 0,
    bytes = 0
  for (const xml of xmlFiles) {
    bytes += xml.length
    if (bytes > 4_000_000 || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error('xml')
    const doc = new DOMParser().parseFromString(xml, 'application/xml')
    if (doc.querySelector('parsererror')) throw Error('xml')
    for (const node of doc.querySelectorAll('data-source')) {
      if (sources.size >= 500) throw Error('xml')
      const key = node.getAttribute('uuid') || Symbol()
      const source = sources.get(key) || {}
      const read = (tag) => node.querySelector(tag)?.textContent?.trim()
      source.name = node.getAttribute('name') || source.name
      source.url = read('jdbc-url') || source.url
      source.user = read('user-name') || read('username') || source.user
      source.folder = read('group-name') || source.folder
      const enabled = (key) => {
        const el = node.querySelector(key)
        return [el?.getAttribute('enabled'), el?.querySelector('enabled')?.textContent].some((v) =>
          /^(true|1|yes)$/i.test(v?.trim()),
        )
      }
      if (enabled('ssl-config')) source.tls = true
      if (enabled('ssh-config') || enabled('ssh-tunnel')) source.tunnel = true
      sources.set(key, source)
    }
  }
  const profiles = []
  for (const s of sources.values()) {
    try {
      if (!s.url || s.tunnel || /(:\/\/|password\s*=|pwd\s*=)/i.test([s.name, s.user, s.folder].join(' ')))
        throw Error()
      const address = endpoint(s.url)
      const name = s.name || address.database || address.host
      profiles.push(
        profile({
          ...address,
          tls: s.tls || address.tls,
          name,
          user: s.user,
          folder: s.folder,
          scope,
          env: suggestEnvironment(name, address.database, address.host),
        }),
      )
    } catch {
      skipped++
    }
  }
  return { profiles: merge([], profiles), skipped }
}
