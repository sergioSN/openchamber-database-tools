import { profile, merge, engines as ports, identity, environments, importSources } from '../profiles.mjs'
import { rdsEndpoint } from '../rds.mjs'
import { googleForm } from './google.mjs'
import { createVault, unlock, seal } from '../vault.mjs'
import {
  engines,
  environment,
  request,
  node,
  t,
  label,
  input,
  select,
  button,
  row,
  secretInput,
  passwordFromVault,
  target,
  rdsLabel,
  option,
  transportWarning,
  message,
} from './common.mjs'
import { space, checkbox, modal, tool } from './ui.mjs'

function scopeMenu(state, current) {
  const choices = [['', t('All projects', 'Todos los proyectos')]]
  if (state.directory) choices.push([state.directory, t('This project', 'Este proyecto')])
  return select(choices, current)
}
const chooseEnv = (id) =>
  select(
    environments.map((e) => [e, environment(e)]),
    id,
  )
const network = () =>
  node(
    'small',
    '',
    t(
      'The connection starts on the OpenChamber server. Check Docker ports and VPN access there.',
      'La conexión sale del servidor de OpenChamber. Comprueba allí los puertos de Docker y la VPN.',
    ),
  )

// The menu offers provider shortcuts while profiles retain the native SQL driver.
function driverMenu(p) {
  const engine = select(Object.entries(engines), p?.engine)
  const aws = node('optgroup', '')
  aws.label = 'Amazon RDS / Aurora'
  for (const id of ['mysql', 'postgresql', 'mariadb']) aws.append(option('aws:' + id, 'AWS · ' + engines[id]))
  engine.append(aws)
  if (p && rdsEndpoint(p)) engine.value = 'aws:' + p.engine
  return engine
}

export function configure(state, p, refresh) {
  const d = modal(p ? t('Edit connection', 'Editar conexión') : t('New connection', 'Nueva conexión'))
  const engine = driverMenu(p),
    driver = () => engine.value.replace(/^aws:/, ''),
    awsSelected = () => engine.value.startsWith('aws:'),
    env = chooseEnv(p?.env || 'other'),
    name = input(p?.name),
    user = input(p?.user),
    database = input(p?.database)
  const host = input(p?.host || 'localhost'),
    port = input(p?.port || ports[driver()], 'number')
  const folder = input(p?.folder),
    scope = scopeMenu(state, p?.scope),
    tls = checkbox(t('TLS · verify certificate', 'TLS · verificar certificado'), p?.tls)
  const pw = secretInput()
  const transport = node('small', 'warning')
  const hostTitle = node('span')
  const databaseTitle = node('span')
  const address = row(label(hostTitle, host), label(t('Port', 'Puerto'), port))
  address.classList.add('address')
  const rdsInfo = node('div', 'rds-info')
  const route = () => rdsEndpoint({ engine: driver(), host: host.value })
  const help = network()
  rdsInfo.id = 'rds-info'
  rdsInfo.setAttribute('role', 'status')
  tls.controlInput.id = 'verify-tls'
  name.id = 'name'
  engine.id = 'engine'
  host.id = 'host'
  port.id = 'port'
  user.id = 'user'
  database.id = 'database'
  env.id = 'env'
  const cloud = googleForm(p)
  const server = node(
    'div',
    'settings-group',
    address,
    rdsInfo,
    row(label(databaseTitle, database), label(t('User', 'Usuario'), user)),
    tls,
    transport,
    help,
    label(t('Password for connection test only', 'Contraseña solo para probar la conexión'), pw),
  )
  function updateEndpoint() {
    const aws = route()
    const managed = awsSelected() || !!aws
    d.el.classList.toggle('aws', managed)
    hostTitle.textContent = managed ? 'Endpoint' : t('Host', 'Servidor')
    host.title = aws ? host.value.trim() : ''
    host.placeholder = managed ? t('Paste the AWS endpoint', 'Pega el endpoint de AWS') : ''
    tls.controlInput.disabled = managed
    if (managed) tls.controlInput.checked = true
    help.hidden = managed
    rdsInfo.hidden = !managed
    if (managed) {
      rdsInfo.replaceChildren(
        node('strong', '', 'Amazon RDS / Aurora' + (aws ? ' · ' + rdsLabel(aws) : '')),
        node(
          'small',
          '',
          aws?.kind === 'reader'
            ? t('Read only in every environment.', 'Solo lectura en todos los entornos.')
            : t(
                'Use the database user. The OpenChamber server needs network access to the endpoint.',
                'Usa el usuario de la base. El servidor de OpenChamber necesita acceso de red al endpoint.',
              ),
        ),
      )
    }
    transport.textContent = transportWarning({
      engine: driver(),
      host: host.value,
      tls: tls.controlInput.checked,
    })
  }
  const display = () => {
    const google = engine.value === 'bigquery'
    server.hidden = google
    cloud.box.hidden = !google
    databaseTitle.textContent =
      driver() === 'redis' ? t('Redis index', 'Índice de Redis') : t('Database', 'Base de datos')
    if (awsSelected() && host.value === 'localhost') host.value = ''
    pw.value = ''
    updateEndpoint()
  }
  display()
  let previousDriver = driver()
  engine.onchange = () => {
    if (['redis', 'bigquery'].includes(driver()) && rdsEndpoint({ engine: previousDriver, host: host.value }))
      host.value = ''
    display()
    if (previousDriver !== driver()) port.value = ports[driver()] ?? ''
    if (engine.value === 'redis') database.value = '0'
    else if (previousDriver === 'redis' && database.value === '0') database.value = ''
    previousDriver = driver()
  }
  d.content.append(
    label(t('Name', 'Nombre'), name),
    row(label(t('Driver', 'Motor'), engine), label(t('Environment', 'Entorno'), env)),
    server,
    cloud.box,
    row(label(t('Folder', 'Carpeta'), folder), label(t('Scope', 'Ámbito'), scope)),
  )
  const read = () => {
    if (awsSelected() && !route()) throw Error('awsHost')
    const data = profile({
      id: p?.id,
      name: name.value,
      engine: driver(),
      env: env.value,
      host: host.value,
      port: port.value,
      database: database.value,
      user: user.value,
      folder: folder.value,
      scope: scope.value,
      tls: tls.controlInput.checked,
      ...(engine.value === 'bigquery' ? cloud.read() : {}),
    })
    // The old TLS bit is authenticated vault metadata. A rename must not
    // discard a saved password. The service always forces TLS for RDS.
    if (
      p &&
      state.blobs[p.id] &&
      !p.tls &&
      rdsEndpoint(p) &&
      identity({ ...data, tls: false }) === identity(p)
    )
      data.tls = false
    return data
  }
  if (p) {
    const remove = button(
      t('Delete', 'Eliminar'),
      () => {
        const confirm = modal(t('Delete connection?', '¿Eliminar la conexión?'))
        confirm.content.append(node('p', '', p.name + ' · ' + target(p)))
        confirm.footer.append(
          button(t('Cancel', 'Cancelar'), confirm.close),
          confirm.action(
            t('Delete', 'Eliminar'),
            async () => {
              const blobs = { ...state.blobs }
              delete blobs[p.id]
              await state.save(
                state.profiles.filter((a) => a.id !== p.id),
                blobs,
              )
              confirm.close()
              d.close()
              refresh()
            },
            'danger',
          ),
        )
      },
      'danger-text',
    )
    d.footer.append(remove)
  }
  const warning = node('small', 'warning')
  d.content.append(warning)
  d.content.oninput = (e) => {
    if ([host, port, engine, user, database, tls.controlInput].includes(e.target)) pw.value = ''
    if (e.target === host && route()) engine.value = 'aws:' + driver()
    if ([engine, host, tls.controlInput].includes(e.target)) updateEndpoint()
    d.status.textContent = ''
    if (!p || !state.blobs[p.id]) return
    try {
      warning.textContent =
        identity(read()) !== identity(p)
          ? t(
              'Changing the destination removes the saved password.',
              'Cambiar el destino elimina la contraseña guardada.',
            )
          : ''
    } catch {
      warning.textContent = ''
    }
  }
  d.footer.append(
    space(),
    d.action(
      t('Test connection', 'Probar conexión'),
      async () => {
        const password = pw.value
        pw.value = ''
        await request(read(), password, { op: 'test' })
        d.status.className = 'status ok'
        d.status.textContent = t('Connected', 'Conexión correcta')
      },
      'outline',
      'test',
    ),
    d.action(
      t('Save', 'Guardar'),
      async () => {
        pw.value = ''
        const value = read()
        const blobs = { ...state.blobs }
        if (p && identity(value) !== identity(p)) delete blobs[p.id]
        await state.save(
          p ? state.profiles.map((a) => (a.id === p.id ? value : a)) : [...state.profiles, value],
          blobs,
        )
        d.close()
        refresh(value)
      },
      'primary',
      'save',
    ),
  )
  name.focus()
}

export function importDialog(state, refresh) {
  const d = modal(t('Import from PhpStorm', 'Importar desde PhpStorm'))
  d.el.classList.add('import')
  const file = input('', 'file')
  file.multiple = true
  file.accept = '.xml'
  file.id = 'files'
  const preview = node('div', 'preview'),
    scope = scopeMenu(state, '')
  const notes = node('small', '')
  const paste = node('textarea', 'code')
  paste.rows = 4
  paste.placeholder = '<data-sources>…</data-sources>'
  paste.spellcheck = false
  const more = node('details', '', node('summary', '', t('Or paste XML', 'O pega el XML')), paste)
  const choose = tool(
    'import',
    t('Choose XML files', 'Elegir archivos XML'),
    () => file.click(),
    true,
    'outline',
  )
  file.hidden = true
  const fileLabel = node('small', '')
  const samples = button(
    t('Try an example', 'Probar ejemplo'),
    () => {
      file.value = ''
      paste.value =
        '<data-sources><data-source name="Catalog · Dev"><jdbc-url>jdbc:mariadb://catalog.example.invalid:13306/catalog</jdbc-url><group-name>Docker</group-name></data-source><data-source name="Reporting · Test"><jdbc-url>jdbc:postgresql://reports.example.invalid:5432/reports</jdbc-url></data-source><data-source name="Cache · Dev"><jdbc-url>jdbc:redis://cache.example.invalid:6379/0</jdbc-url></data-source></data-sources>'
      parse()
    },
    'quiet',
    'example',
  )
  d.content.append(
    node(
      'p',
      '',
      t(
        'Select dataSources.xml and optionally dataSources.local.xml together. Passwords and driver options are discarded.',
        'Selecciona dataSources.xml y, si lo tienes, dataSources.local.xml a la vez. Se descartan contraseñas y opciones del controlador.',
      ),
    ),
    row(choose, file, fileLabel, space(), samples),
    more,
    label(t('Scope', 'Ámbito'), scope),
    notes,
    preview,
    network(),
  )
  let entries = [],
    revision = 0
  const selected = () =>
    entries.filter((e) => e.use.checked).map((e) => ({ ...e.p, env: e.env.value, scope: scope.value }))
  const save = d.action(
    '',
    async () => {
      const profiles = merge(state.profiles, selected())
      await state.save(profiles)
      d.close()
      refresh(profiles[state.profiles.length - 1])
    },
    'primary',
    'import-save',
  )
  const update = () => {
    const n = selected().length
    save.textContent = t('Import', 'Importar') + ' (' + n + ')'
    save.disabled = !n
  }
  d.footer.append(button(t('Cancel', 'Cancelar'), d.close), save)
  async function parse() {
    const local = ++revision
    entries = []
    preview.replaceChildren()
    update()
    notes.textContent = d.status.textContent = ''
    const files = [...file.files]
    fileLabel.textContent = files.map((f) => f.name).join(', ')
    try {
      if (files.reduce((sum, f) => sum + f.size, 0) + paste.value.length > 4000000) throw Error('xml')
      const texts = await Promise.all(files.map((f) => f.text()))
      if (local !== revision) return
      if (paste.value.trim()) texts.push(paste.value)
      const { profiles, skipped } = importSources(texts, scope.value)
      const unique = merge(state.profiles, profiles).slice(state.profiles.length)
      notes.textContent =
        t(
          'Review each destination and environment. Skipped or duplicate',
          'Revisa cada destino y entorno. Omitidas o duplicadas',
        ) +
        ' · ' +
        (profiles.length - unique.length + skipped)
      if (!unique.length) notes.textContent += ' · ' + t('No new connections', 'Sin conexiones nuevas')
      for (const p of unique) {
        const use = input('', 'checkbox')
        use.checked = true
        use.onchange = update
        const env = chooseEnv(p.env)
        env.setAttribute('aria-label', p.name)
        entries.push({ p, use, env })
        preview.append(
          row(
            node(
              'label',
              'check',
              use,
              node('div', 'stretch', node('b', '', p.name), node('small', '', target(p))),
            ),
            env,
          ),
        )
      }
      update()
    } catch {
      d.status.className = 'status error'
      d.status.textContent = message(Error('xml'))
    }
  }
  file.onchange = paste.oninput = scope.onchange = parse
  update()
}
export function login(state, p, sessionKey, connected) {
  const d = modal(t('Connect', 'Conectar') + ' · ' + p.name)
  const hasVault = !!state.blobs[p.id],
    secret = secretInput(),
    master = secretInput(),
    repeat = secretInput()
  master.id = 'master'
  secret.id = 'password'
  repeat.id = 'repeat'
  const saved = checkbox(t('Use saved password', 'Usar contraseña guardada'), hasVault)
  const store = checkbox(
    t('Save in encrypted vault on this device', 'Guardar en bóveda cifrada en este dispositivo'),
  )
  store.controlInput.id = 'remember'
  const dbField = label(t('Database password', 'Contraseña de la base'), secret)
  const masterField = label(
    state.header
      ? t('Master password', 'Contraseña maestra')
      : t('New master password · 12 characters minimum', 'Nueva contraseña maestra · mínimo 12 caracteres'),
    master,
  )
  const repeatField = label(t('Repeat master password', 'Repite la contraseña maestra'), repeat)
  const note = node(
    'small',
    '',
    t(
      'Only the database password travels to your OpenChamber server. Keep your master password safe. It cannot be recovered.',
      'Solo la contraseña de la base viaja al servidor de OpenChamber. Guarda tu contraseña maestra. No se puede recuperar.',
    ),
  )
  const use = () => saved.controlInput.checked
  function update() {
    saved.hidden = !hasVault
    dbField.hidden = use()
    store.hidden = use() || !state.device || !crypto.subtle
    masterField.hidden = !!sessionKey || !(use() || store.controlInput.checked)
    repeatField.hidden = !!state.header || masterField.hidden
    note.hidden = masterField.hidden
  }
  saved.onchange = store.onchange = update
  update()
  d.content.append(
    node('strong', '', environment(p.env)),
    node('small', '', target(p)),
    node('small', 'warning', transportWarning(p)),
    saved,
    dbField,
    store,
    masterField,
    repeatField,
    note,
    network(),
  )
  if (hasVault)
    d.footer.append(
      d.action(
        t('Forget password', 'Olvidar contraseña'),
        async () => {
          const blobs = { ...state.blobs }
          delete blobs[p.id]
          await state.save(state.profiles, blobs, Object.keys(blobs).length ? state.header : null)
          d.close()
          login(state, p, null, connected)
        },
        'danger-text',
      ),
    )
  const go = d.action(
    t('Connect', 'Conectar'),
    async () => {
      let key = sessionKey,
        header = state.header,
        password = secret.value
      const pass = master.value
      if (!repeatField.hidden && (pass !== repeat.value || pass.length < 12)) throw Error('master')
      master.value = repeat.value = secret.value = ''
      if (use()) {
        const unlocked = await passwordFromVault(state, p, pass, key)
        key = unlocked.key
        password = unlocked.password
      } else if (store.controlInput.checked && !key) {
        if (header)
          try {
            key = await unlock(header, pass)
          } catch {
            throw Error('vault')
          }
        else {
          const created = await createVault(pass)
          key = created.key
          header = created.header
        }
      }
      await request(p, password, { op: 'test' })
      if (!use() && store.controlInput.checked)
        await state.save(
          state.profiles,
          { ...state.blobs, [p.id]: await seal(key, identity(p), password) },
          header,
        )
      d.close()
      connected(password, key)
    },
    'primary',
    'connect',
  )
  d.footer.append(space(), go)
  d.content.onkeydown = (e) => {
    if (e.key === 'Enter' && !d.content.inert) go.click()
  }
  if (!dbField.hidden) secret.focus()
  else if (!masterField.hidden) master.focus()
  else go.focus()
}
