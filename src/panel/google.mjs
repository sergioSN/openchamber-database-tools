import {
  button,
  google,
  host,
  input,
  label,
  message,
  node,
  onGoogleConnection,
  row,
  t,
  target,
} from './common.mjs'
import { modal, space } from './ui.mjs'
import { defaultMaxMiB, largestMaxMiB } from '../profiles.mjs'

const shared = () =>
  t(
    'One Google account is shared across this OpenChamber installation. Sign in only on a private, trusted host.',
    'La cuenta de Google se comparte en esta instalación de OpenChamber. Inicia sesión solo en un servidor privado y de confianza.',
  )

function renderAccount(box) {
  const note = node('small', '')
  note.setAttribute('role', 'status')
  const connected = google.connected
  const control = button(
    connected
      ? t('Disconnect Google', 'Desconectar Google')
      : t('Sign in with Google', 'Iniciar sesión con Google'),
    async () => {
      if (connected) {
        const d = modal(t('Disconnect Google?', '¿Desconectar Google?'))
        d.content.append(
          node(
            'p',
            '',
            t(
              'All BigQuery profiles on this host will be disconnected. Existing jobs may continue.',
              'Se desconectarán todos los perfiles de BigQuery de este servidor. Los trabajos iniciados podrían continuar.',
            ),
          ),
        )
        d.footer.append(
          button(t('Cancel', 'Cancelar'), d.close),
          d.action(
            t('Disconnect', 'Desconectar'),
            async () => {
              await host.oauthDisconnect()
              d.close()
            },
            'danger',
            'google-confirm-disconnect',
          ),
        )
        return
      }
      control.disabled = true
      try {
        await host.oauthStart()
        note.className = ''
        note.textContent = t(
          'Complete sign-in in the Google tab.',
          'Completa el inicio de sesión en la pestaña de Google.',
        )
      } catch {
        note.className = 'error'
        note.textContent = message(Error('googleSetup'))
      } finally {
        control.disabled = false
      }
    },
    connected ? 'quiet' : 'outline',
    (box.dataset.form ? 'form-' : '') + (connected ? 'google-signout' : 'google-signin'),
  )
  box.replaceChildren(
    row(
      node('b', connected ? 'ok' : '', connected ? t('Google connected', 'Google conectado') : 'Google SSO'),
      space(),
      control,
    ),
    node('small', '', shared()),
    note,
  )
}
export function googleAccount(form = false) {
  const box = node('div', 'google-account')
  if (form) box.dataset.form = 'true'
  renderAccount(box)
  return box
}
export function watchGoogle(changed) {
  onGoogleConnection(() => {
    document.querySelectorAll('.google-account').forEach(renderAccount)
    document.querySelectorAll('dialog.google-cost').forEach((d) => d.close())
    changed()
  })
}

export function googleForm(p) {
  const field = (id, value, hint, type = 'text') => Object.assign(input(value, type, hint), { id })
  const project = field('project-id', p?.projectId, 'sample-project')
  const billing = field(
    'billing-project',
    p?.billingProject === p?.projectId ? '' : p?.billingProject,
    t('Same project', 'Mismo proyecto'),
  )
  const dataset = field('dataset-id', p?.datasetId, t('Browse all', 'Explorar todos'))
  const location = field('location', p?.location, t('Automatic', 'Automática'))
  const limit = field('max-mib', p?.maxMiB ?? defaultMaxMiB, '', 'number')
  limit.min = '1'
  limit.max = String(largestMaxMiB)
  limit.step = '1'
  const box = node(
    'div',
    'settings-group',
    row(
      label(t('Data project ID', 'ID del proyecto de datos'), project),
      label(t('Billing project ID', 'ID de facturación'), billing),
    ),
    row(label(t('Dataset', 'Conjunto de datos'), dataset), label(t('Location', 'Ubicación'), location)),
    row(
      label(t('Limit per query (MiB)', 'Límite por consulta (MiB)'), limit),
      node(
        'small',
        'stretch',
        t(
          'Read only. Each query needs your approval.',
          'Solo lectura. Cada consulta requiere tu aprobación.',
        ),
      ),
    ),
    googleAccount(true),
  )
  return {
    box,
    read: () => ({
      projectId: project.value,
      billingProject: billing.value.trim(),
      datasetId: dataset.value,
      location: location.value,
      maxMiB: limit.valueAsNumber,
    }),
  }
}

export function confirmCost({ profile, query, bytes }) {
  const d = modal(t('Review BigQuery cost', 'Revisar coste de BigQuery'))
  d.el.classList.add('google-cost')
  const mib = new Intl.NumberFormat(document.documentElement.lang, { maximumFractionDigits: 2 }).format(
    bytes / 1048576,
  )
  d.content.append(
    node('small', '', target(profile)),
    node('strong', '', t('Estimated scan', 'Lectura estimada') + ' · ' + mib + ' MiB (' + bytes + ' B)'),
    node('pre', 'example', query),
    node(
      'small',
      'warning',
      t(
        'Google may charge this project. The estimate can differ from billed bytes.',
        'Google puede aplicar cargos al proyecto. La estimación puede diferir de los bytes facturados.',
      ),
    ),
  )
  return new Promise((resolve) => {
    let approved = false
    d.el.addEventListener('close', () => resolve(approved), { once: true })
    const cancel = button(t('Cancel', 'Cancelar'), d.close, 'outline', 'google-cancel')
    d.footer.append(
      cancel,
      button(
        t('Confirm and run', 'Confirmar y ejecutar'),
        () => {
          approved = true
          d.close()
        },
        'primary',
        'google-confirm',
      ),
    )
    cancel.focus()
  })
}
