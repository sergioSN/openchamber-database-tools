import {
  $,
  button,
  environment,
  google,
  host,
  init,
  label,
  message,
  node,
  passwordFromVault,
  request,
  row,
  secretInput,
  select,
  t,
  target,
  transportWarning,
  workspace,
} from './common.mjs'

import { confirmCost, watchGoogle } from './google.mjs'

const root = $('#app')
let refreshGoogle
watchGoogle(() => refreshGoogle?.())
let changed = false,
  current,
  revision = 0
function clear() {
  revision++
  refreshGoogle = undefined
  document.querySelectorAll('dialog.google-cost').forEach((d) => d.close())
  root.replaceChildren()
}
function answer(text) {
  clear()
  root.append(node('b', '', t('Sent to the session', 'Enviado a la sesión')), node('pre', '', text))
}
init(
  async (ctx) => {
    const state = await workspace(ctx)
    if (changed) return
    host.onBlock((call) => {
      if (changed) return
      if (call.name !== 'DatabaseQuery') return
      if (call.answered !== null) return answer(call.answered)
      const query = call.args.query ?? ''
      if (current === query) return
      current = query
      show(state, current)
    })
    new ResizeObserver(() =>
      host.setHeight(Math.ceil(root.getBoundingClientRect().height) + 4).catch(() => {}),
    ).observe(root)
  },
  () => {
    changed = true
    clear()
    root.textContent = t(
      'Project changed. Reopen this session.',
      'El proyecto ha cambiado. Vuelve a abrir la sesión.',
    )
  },
)

function show(state, query) {
  clear()
  const version = revision
  const profiles = state.visible()
  const picker = select([
    ['', t('Choose a connection…', 'Elige una conexión…')],
    ...profiles.map((p) => [p.id, p.name + ' · ' + environment(p.env)]),
  ])
  picker.id = 'connection'
  const sql = node('textarea', 'code')
  sql.value = query
  sql.id = 'query'
  sql.rows = 3
  sql.spellcheck = false
  const auth = node('div', 'auth'),
    targetLabel = node('small', 'target'),
    warning = node('small', 'warning'),
    status = node('div', 'status'),
    review = node('div', 'review')
  const chosen = () => profiles.find((p) => p.id === picker.value)
  let secret,
    stored,
    runId = 0
  function invalidate() {
    runId++
    review.replaceChildren()
    status.textContent = ''
    const bq = chosen()?.engine === 'bigquery'
    run.textContent = bq ? t('Estimate', 'Estimar') : t('Run query', 'Ejecutar consulta')
    run.disabled = !chosen() || !sql.value.trim() || (bq && !google.connected)
  }
  sql.oninput = invalidate
  function credentials() {
    invalidate()
    if (secret) secret.value = ''
    auth.replaceChildren()
    const p = chosen()
    targetLabel.textContent = p ? target(p) : ''
    warning.textContent = p ? transportWarning(p) : ''
    if (!p) return
    if (p.engine === 'bigquery') {
      secret = undefined
      stored = false
      auth.append(
        node(
          'small',
          google.connected ? 'ok' : 'warning',
          google.connected
            ? t(
                'Using the Google account linked to this host.',
                'Se usará la cuenta de Google vinculada al servidor.',
              )
            : message(Error('googleAuth')),
        ),
      )
      return
    }
    secret = secretInput()
    let expiry
    secret.oninput = () => {
      clearTimeout(expiry)
      expiry = setTimeout(() => {
        if (secret) secret.value = ''
      }, 600000)
    }
    const hasVault = !!state.blobs[p.id]
    stored = hasVault
    const toggle = button(
      '',
      () => {
        stored = !stored
        secret.value = ''
        invalidate()
        update()
      },
      'quiet',
    )
    const update = () => {
      secret.placeholder = stored
        ? t('Master password', 'Contraseña maestra')
        : t('Database password', 'Contraseña de la base')
      secret.setAttribute('aria-label', secret.placeholder)
      toggle.textContent = stored
        ? t('Use DB password', 'Usar clave de la base')
        : t('Use vault', 'Usar bóveda')
    }
    update()
    auth.append(secret)
    if (hasVault) auth.append(toggle)
  }
  picker.onchange = credentials
  refreshGoogle = () => {
    if (chosen()?.engine === 'bigquery') credentials()
  }
  async function send(text) {
    if (!text.trim() || text.length > 2000) return
    try {
      await host.answerBlock(text)
      if (version === revision) answer(text)
    } catch {
      status.textContent = message(Error('answer'))
    }
  }
  const decline = button(
    t('Decline', 'Rechazar'),
    () => send(t('Database request declined.', 'Consulta rechazada.')),
    'quiet',
    'decline',
  )
  const run = button(
    t('Run query', 'Ejecutar consulta'),
    async () => {
      const p = chosen()
      if (!p) return
      invalidate()
      const id = runId,
        source = sql.value
      run.disabled = true
      status.textContent =
        p.engine === 'bigquery' ? t('Estimating…', 'Estimando…') : t('Running…', 'Consultando…')
      try {
        const pending = stored ? passwordFromVault(state, p, secret.value) : { password: secret?.value ?? '' }
        if (secret) secret.value = ''
        const { password } = await pending
        if (id !== runId || version !== revision) return
        const data = await request(
          p,
          password,
          { op: 'query', query: source },
          {
            verify: () => state.verifyProfile(p),
            current: () => id === runId && version === revision && chosen() === p && source === sql.value,
            confirm: async (offer) => {
              const approved = await confirmCost(offer)
              if (approved && version === revision && id === runId)
                status.textContent = t('Running…', 'Consultando…')
              return approved
            },
          },
        )
        if (id !== runId || version !== revision) return
        const out = node('textarea', 'code')
        const text = JSON.stringify({ columns: data.columns, rows: data.rows }).replace(
          /\p{Bidi_Control}/gu,
          (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
        )
        out.value = text.slice(0, 2000)
        out.maxLength = 2000
        out.rows = 5
        out.id = 'result'
        status.textContent =
          data.more || data.clipped || text.length > 2000
            ? t('Partial result. Edit before sharing.', 'Resultado parcial. Edítalo antes de enviar.')
            : t('Only the text below will be shared.', 'Solo se compartirá el texto de abajo.')
        const counter = node('small')
        const share = button(
          t('Share with session', 'Compartir con la sesión'),
          () => send(out.value),
          'primary',
          'share',
        )
        out.oninput = () => {
          counter.textContent = out.value.length + ' / 2000'
          share.disabled = !out.value.trim()
        }
        out.oninput()
        review.append(
          label(t('Review and remove sensitive data', 'Revisa y elimina datos sensibles'), out),
          row(counter, node('span', 'space'), share),
        )
      } catch (err) {
        if (id === runId) status.textContent = message(err)
      } finally {
        if (id === runId && version === revision) run.disabled = p.engine === 'bigquery' && !google.connected
      }
    },
    'primary',
    'run',
  )
  run.disabled = true
  root.append(
    row(
      node('strong', '', 'Database Tools'),
      node('span', 'space'),
      node('span', 'badge', t('Read only', 'Solo lectura')),
    ),
  )
  root.append(label(t('Proposed query', 'Consulta propuesta'), sql))
  if (profiles.length) root.append(picker, targetLabel, warning, auth)
  else
    root.append(
      node(
        'p',
        '',
        t(
          'Add a connection in Database Tools and reopen this session.',
          'Añade una conexión en Database Tools y vuelve a abrir esta sesión.',
        ),
      ),
    )
  root.append(row(decline, node('span', 'space'), run), status, review)
}
