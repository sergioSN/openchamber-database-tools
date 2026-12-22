import { rdsEndpoint } from '../rds.mjs'
import { bigQuery } from '../bigquery.mjs'
import { connectHost } from '@openchamber/sdk'
import { applyHostReady } from '@openchamber/sdk/ui'
import { profile, identity } from '../profiles.mjs'
import { unlock, reveal } from '../vault.mjs'

export const host = connectHost()
export const $ = (s) => document.querySelector(s)
export const t = (en, es) => (document.documentElement.lang === 'es' ? es : en)
export const engines = {
  mariadb: 'MariaDB',
  mysql: 'MySQL',
  postgresql: 'PostgreSQL',
  redis: 'Redis',
  bigquery: 'BigQuery',
}
export const environment = (id) =>
  ({
    dev: t('Development', 'Desarrollo'),
    test: 'Test',
    pre: t('Pre-production', 'Preproducción'),
    prod: t('Production', 'Producción'),
    other: t('Unclassified', 'Sin clasificar'),
  })[id]
export function rdsLabel(aws) {
  const title = {
    instance: t('DB instance', 'Instancia'),
    cluster: t('Cluster endpoint', 'Endpoint de clúster'),
    reader: t('Reader endpoint', 'Endpoint de lectura'),
    custom: t('Custom endpoint', 'Endpoint personalizado'),
    proxy: 'RDS Proxy',
    global: t('Global writer', 'Escritor global'),
  }[aws.kind]
  return aws.kind === 'global' ? title : title + ' · ' + aws.region
}

export function target(p) {
  if (p.engine === 'bigquery')
    return [
      'BigQuery',
      [p.projectId, p.datasetId].filter(Boolean).join('.'),
      p.location,
      t('Billing', 'Facturación') + ' ' + p.billingProject,
      p.maxMiB + ' MiB',
    ]
      .filter(Boolean)
      .join(' · ')
  const aws = rdsEndpoint(p)
  return (
    engines[p.engine] +
    (aws ? ' · RDS / Aurora · ' + rdsLabel(aws) : '') +
    ' · ' +
    (p.user ? p.user + '@' : '') +
    (p.host.includes(':') ? '[' + p.host + ']' : p.host) +
    ':' +
    p.port +
    (p.database ? '/' + p.database : '') +
    (aws || p.tls ? ' · TLS' : '')
  )
}
export function transportWarning(p) {
  if (p.engine === 'bigquery' || rdsEndpoint(p)) return ''
  if (p.tls || ['localhost', '127.0.0.1', '::1'].includes(p.host.toLowerCase())) return ''
  return t(
    'TLS is off. Only connect over a trusted private network.',
    'TLS desactivado. Conéctate solo a través de una red privada de confianza.',
  )
}
export const node = (tag, cls = '', ...children) => {
  const el = document.createElement(tag)
  el.className = cls
  el.append(...children)
  return el
}
export const row = (...children) => node('div', 'row', ...children)
export const label = (title, control) => node('label', 'field', title, control)
export const input = (value = '', type = 'text', hint = '') =>
  Object.assign(node('input'), { type, value, placeholder: hint, autocomplete: 'off', spellcheck: false })
export const option = (value, text) => Object.assign(node('option', '', text), { value })
export function select(items, value) {
  const el = node('select', '', ...items.map(([v, title]) => option(v, title)))
  if (value !== undefined) el.value = value
  return el
}
export function button(text, action, style = '', id = '') {
  const el = node('button', style, text)
  el.type = 'button'
  el.id = id
  el.onclick = action
  return el
}
export const secretInput = () =>
  Object.assign(input('', 'password'), { autocomplete: 'new-password', maxLength: 4096 })
export const message = (e) =>
  ({
    awsHost: t(
      'Enter the full RDS or Aurora endpoint without a protocol, port or path.',
      'Introduce el endpoint completo de RDS o Aurora sin protocolo, puerto ni ruta.',
    ),
    bigquery: t(
      'Check the project IDs, dataset, location and MiB limit.',
      'Revisa los ID de proyecto, el conjunto de datos, la ubicación y el límite en MiB.',
    ),
    profileChanged: t(
      'The saved profile changed or is unavailable. Reopen this panel or session to review it.',
      'El perfil guardado ha cambiado o no está disponible. Vuelve a abrir el panel o la sesión para revisarlo.',
    ),
    googleAuth: t(
      'Sign in to Google in Database Tools before continuing.',
      'Inicia sesión con Google en Database Tools para continuar.',
    ),
    googleSetup: t(
      'Set up a Google web OAuth client under Settings → Integrations → Google BigQuery, then try again.',
      'Configura un cliente OAuth web en Configuración → Integraciones → Google BigQuery e inténtalo de nuevo.',
    ),
    googleAccess: t(
      'Check the network permission, BigQuery API and your Google IAM roles.',
      'Revisa el permiso de red, la API de BigQuery y los roles IAM de Google.',
    ),
    googleMissing: t(
      'Check the project, dataset, table and location.',
      'Revisa el proyecto, el conjunto de datos, la tabla y la ubicación.',
    ),
    googlePreview: t(
      'Use Columns for the schema or estimate a SELECT to read this object.',
      'Usa Columnas para ver la estructura o estima un SELECT para leer este objeto.',
    ),
    googleEstimate: t(
      'BigQuery did not return a complete SELECT estimate. Nothing was run.',
      'BigQuery no devolvió una estimación completa de SELECT. No se ejecutó la consulta.',
    ),
    googleBudget:
      t(
        'Estimate exceeds the limit. Narrow the query.',
        'La estimación supera el límite. Acota la consulta.',
      ) + (e?.bytes ? ' (' + e.bytes + ' B)' : ''),
    googlePending: t(
      'The submitted query may incur charges. Check your BigQuery job history before retrying.',
      'La consulta ya se envió y puede generar cargos. Revisa el historial de trabajos de BigQuery antes de reintentar.',
    ),
    googleRequest: t(
      'BigQuery request failed. Check SQL, region, permissions and job history before retrying.',
      'Error de BigQuery. Revisa SQL, región, permisos e historial de trabajos antes de reintentar.',
    ),
    cancelled: t('Cancelled.', 'Cancelada.'),
    large: t(
      'Reduce the query, columns or result size.',
      'Reduce la consulta, las columnas o el tamaño del resultado.',
    ),
    invalid: t(
      'Check the host, port, user, database and field lengths.',
      'Comprueba servidor, puerto, usuario, base y longitud de los campos.',
    ),
    capacity: t(
      'Device limit of 64 KiB reached. Select fewer profiles or remove unused connections.',
      'Límite de 64 KiB en el dispositivo. Selecciona menos perfiles o elimina conexiones que no uses.',
    ),
    tls: t(
      'Could not verify TLS. Check the server name, certificate authority and TLS settings.',
      'No se pudo verificar TLS. Revisa el nombre del servidor, la autoridad certificadora y los ajustes de TLS.',
    ),
    xml: t(
      'Choose valid PhpStorm XML files up to 4 MB, without DTDs or entities.',
      'Elige archivos XML válidos de PhpStorm de hasta 4 MB, sin DTD ni entidades.',
    ),
    connect: t(
      'Connection failed. Check the host, port, VPN, TLS and credentials.',
      'Falló la conexión. Revisa servidor, puerto, VPN, TLS y credenciales.',
    ),
    credentials: t(
      'Access denied. Check the database user and password.',
      'Acceso denegado. Revisa usuario y contraseña.',
    ),
    timeout: t(
      'Timed out. Check the connection and narrow your query.',
      'Tiempo agotado. Comprueba la red y acota la consulta.',
    ),
    vault: t(
      'Cannot unlock. Check your master password and saved connection.',
      'No se pudo abrir la bóveda. Revisa la contraseña maestra y la conexión.',
    ),
    master: t(
      'Use at least 12 characters and repeat the same master password.',
      'Usa al menos 12 caracteres y repite la misma contraseña maestra.',
    ),
    storage: t(
      'Could not save on this device. Reopen Database Tools before retrying.',
      'No se pudo guardar en el dispositivo. Vuelve a abrir Database Tools antes de reintentar.',
    ),
    host: t('Invalid server address.', 'Dirección del servidor no válida.'),
    service: t(
      'Check the service permission in OpenChamber and use HTTPS or localhost.',
      'Revisa el permiso del servicio en OpenChamber y usa HTTPS o localhost.',
    ),
    unsafe: t(
      'Use a single read-only SELECT without comments, or a supported Redis read.',
      'Usa un único SELECT de lectura sin comentarios o un comando de lectura de Redis compatible.',
    ),
    stale: t(
      'This value changed. Reload the data before editing.',
      'El valor ha cambiado. Recarga los datos antes de editar.',
    ),
    readonly: t('Editing this value is disabled.', 'La edición de este valor está desactivada.'),
    unsupported: t(
      'Unsupported value type or missing key.',
      'Tipo de valor no compatible o clave inexistente.',
    ),
    busy: t('Service busy. Try again.', 'Servicio ocupado. Vuelve a intentarlo.'),
    answer: t(
      'Could not send this answer. Check the session.',
      'No se pudo enviar la respuesta. Revisa la sesión.',
    ),
  })[e?.message] ||
  t(
    'Operation failed. Check syntax, object names and database permissions.',
    'Falló la operación. Revisa la sintaxis, los nombres y los permisos de la base.',
  )
export function init(start, reset) {
  let mounted = false
  host.onReady((ctx) => {
    applyHostReady(ctx, document.documentElement)
    if (mounted) return
    mounted = true
    document.documentElement.lang = /^es/i.test(ctx.locale) ? 'es' : 'en'
    if (!isSecureContext) {
      $('#app').append(
        node(
          'p',
          'error',
          t(
            'Open Database Tools over HTTPS or localhost.',
            'Abre Database Tools mediante HTTPS o localhost.',
          ),
        ),
      )
      return
    }
    start(ctx)
    let dir = ctx.directory
    host.onDirectory((current) => {
      if (dir !== current) {
        dir = current
        reset()
      }
    })
  })
}

const device = { scope: 'device' },
  storeKey = 'workspace-v1'
export async function workspace(ctx) {
  const state = {
    profiles: [],
    blobs: {},
    directory: ctx.directory || '',
    device: !!ctx.features?.deviceStorage,
  }
  const read = () => host.storage.get(storeKey, device)
  let previous
  if (state.device)
    try {
      previous = await read()
      if (previous) {
        state.profiles = previous.profiles.map(profile)
        state.blobs = previous.blobs || {}
        state.header = previous.header
      }
    } catch {
      state.device = false
      state.profiles = []
    }
  state.visible = () => state.profiles.filter((p) => !p.scope || p.scope === state.directory)
  state.verifyProfile = async (expected) => {
    try {
      const profiles = state.device ? (await read())?.profiles : state.profiles
      const matches = profiles.filter((item) => item.id === expected.id)
      if (matches.length !== 1) throw Error()
      const current = profile(matches[0])
      if (current.name !== expected.name || identity(current) !== identity(expected)) throw Error()
    } catch {
      throw Error('profileChanged')
    }
  }
  state.save = async (profiles, blobs = state.blobs, header = state.header) => {
    const next = { profiles, blobs, header: Object.keys(blobs).length ? header : null }
    if (Object.keys(blobs).length && !next.header) throw Error('vault')
    if (state.device && new TextEncoder().encode(JSON.stringify(next)).length > 65536) throw Error('capacity')
    if (state.device)
      try {
        if (JSON.stringify(previous) !== JSON.stringify(await read())) throw Error()
        await host.storage.set(storeKey, next, device)
        previous = next
      } catch {
        throw Error('storage')
      }
    Object.assign(state, next)
  }
  return state
}
export async function passwordFromVault(state, p, pass, key) {
  try {
    const unlocked = key || (await unlock(state.header, pass))
    return { key: unlocked, password: await reveal(unlocked, identity(p), state.blobs[p.id]) }
  } catch {
    throw Error('vault')
  }
}
// The Google grant belongs to OpenChamber. Only its connection state reaches a frame.
export const google = { connected: false, revision: 0 }
export function onGoogleConnection(change) {
  host.onConnection(({ connected }) => {
    if (google.connected === connected) return
    google.connected = connected
    google.revision++
    change()
  })
}
export async function request(profile, password, action, options = {}) {
  if (!isSecureContext) throw Error('service')
  if (profile.engine === 'bigquery') {
    if (!google.connected) throw Error('googleAuth')
    const version = google.revision
    // A long-lived session frame may still have the settings from before a
    // profile change. Test-only connections are deliberately not saved yet.
    if (action.op !== 'test') {
      if (!options.verify) throw Error('profileChanged')
      await options.verify()
    }
    return bigQuery(profile, action, {
      request: host.request,
      confirm: async (offer) => {
        if ((await options.confirm?.(offer)) !== true) return false
        await options.verify()
        return true
      },
      current: () => version === google.revision && (!options.current || options.current()),
    })
  }
  const body = JSON.stringify({ ...action, profile, password })
  if (new TextEncoder().encode(body).length > 64000) throw Error('invalid')
  let data
  try {
    const result = await host.serviceRequest({ method: 'POST', path: '/run', body })
    data = JSON.parse(result.body)
  } catch {
    throw Error('service')
  }
  if (data.error) throw Error(data.error)
  return data
}
