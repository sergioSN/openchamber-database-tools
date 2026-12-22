import {
  $,
  init,
  button,
  node,
  engines,
  environment,
  host,
  google,
  input,
  message,
  request,
  row,
  t,
  rdsLabel,
  target,
  workspace,
  label,
} from './common.mjs'
import { confirmCost, googleAccount, watchGoogle } from './google.mjs'
import { configure, importDialog, login } from './connections.mjs'
import { tool, icon, space, modal, checkbox } from './ui.mjs'
import { rdsEndpoint } from '../rds.mjs'
import { canEditProfile } from '../service/policy.mjs'
import { editor } from './editor.mjs'

const root = $('#app')
let state,
  active,
  password,
  sessionKey,
  consoleView,
  idle,
  revision = 0
let rail, work, sources, objects, search
const narrow = () => window.matchMedia('(max-width: 640px)').matches
const badge = (p) => node('span', 'badge ' + p.env, environment(p.env))
const add = () => configure(state, null, show)
const importProfiles = () => importDialog(state, show)
const titleAdd = () => t('New connection', 'Nueva conexión')
const titleImport = () => t('Import from PhpStorm', 'Importar desde PhpStorm')

function lock() {
  sessionKey = null
  document.querySelectorAll('dialog').forEach((el) => el.close())
  if (state) show()
}
function touch() {
  clearTimeout(idle)
  if (password !== undefined || sessionKey || document.querySelector('dialog'))
    idle = setTimeout(lock, 10 * 60 * 1000)
}
document.addEventListener('pointerdown', touch, true)
document.addEventListener('keydown', touch, true)
window.addEventListener('pagehide', lock)
watchGoogle(() => {
  if (active?.engine !== 'bigquery') return
  if (password !== undefined) lock()
  else if ($('#open')) $('#open').disabled = !google.connected
})
init(
  async (ctx) => {
    const version = revision
    const loaded = await workspace(ctx)
    if (version !== revision) return
    state = loaded
    show()
  },
  () => {
    lock()
    revision++
    root.replaceChildren(
      node(
        'p',
        '',
        t(
          'Project changed. Reopen Database Tools.',
          'El proyecto ha cambiado. Vuelve a abrir Database Tools.',
        ),
      ),
    )
    state = null
  },
)
function show(p, pass) {
  revision++
  consoleView?.close()
  consoleView = null
  if (!state.header) sessionKey = null
  active = p
  password = pass
  root.className = 'layout'
  root.classList.toggle('with-rail', !narrow() || (!p && state.visible().length > 0))
  search = input('', 'search', t('Filter connections', 'Filtrar conexiones'))
  search.setAttribute('aria-label', search.placeholder)
  search.oninput = drawSources
  sources = node('section', 'sources')
  objects = node('section', 'objects')
  const heading = node(
    'header',
    '',
    node('b', '', t('Connections', 'Conexiones')),
    space(),
    tool('import', titleImport(), importProfiles, false, '', 'import'),
    tool('plus', titleAdd(), add, false, '', 'add'),
    tool(
      'close',
      t('Hide connections', 'Ocultar conexiones'),
      () => root.classList.remove('with-rail'),
      false,
      'narrow-only',
      'hide-rail',
    ),
  )
  rail = node(
    'aside',
    '',
    heading,
    node('div', 'filter', icon('search'), search),
    sources,
    objects,
    node(
      'footer',
      '',
      tool('chat', t('Session queries', 'Consultas en el chat'), help, true, '', 'help'),
      space(),
      tool('lock', t('Lock and disconnect', 'Bloquear y desconectar'), lock, false, '', 'lock'),
    ),
  )
  if (!state.device)
    rail.append(
      node(
        'p',
        'warning',
        t(
          'Temporary profiles only. Device storage unavailable.',
          'Perfiles temporales. Almacenamiento del dispositivo no disponible.',
        ),
      ),
    )
  work = node('main')
  root.replaceChildren(rail, work)
  drawSources()
  if (!p) welcome()
  else if (pass === undefined) details(p)
  else connected(p)
  touch()
}
function drawSources() {
  sources.replaceChildren()
  const groups = new Map()
  for (const p of state.visible()) {
    if (
      ![
        p.name,
        p.host,
        p.user,
        p.folder,
        p.database,
        p.projectId,
        p.datasetId,
        p.billingProject,
        engines[p.engine],
        rdsEndpoint(p) ? 'AWS RDS Aurora' : '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(search.value.toLowerCase())
    )
      continue
    const group = p.folder || (p.scope ? t('This project', 'Este proyecto') : t('Global', 'Global'))
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group).push(p)
  }
  for (const [name, profiles] of groups) {
    sources.append(node('div', 'group', name, node('span', '', String(profiles.length))))
    for (const p of profiles) {
      const item = button(
        '',
        () => {
          if (active?.id !== p.id) show(p)
          else if (narrow()) root.classList.remove('with-rail')
        },
        'source',
      )
      item.title = p.name + ' · ' + target(p) + ' · ' + environment(p.env)
      item.append(
        icon(p.engine === 'redis' ? 'stack' : 'db'),
        node('span', 'ellipsis', p.name),
        node('i', 'dot ' + p.env),
      )
      item.dataset.engine = p.engine
      const line = row(
        item,
        tool('edit', t('Edit', 'Editar') + ' ' + p.name, () => configure(state, p, show)),
      )
      line.classList.add('source-line')
      if (p.id === active?.id) line.classList.add('chosen')
      sources.append(line)
    }
  }
  if (!groups.size)
    sources.append(
      node(
        'p',
        'blank',
        search.value
          ? t('No matches', 'Sin resultados')
          : t('No connections yet', 'Todavía no hay conexiones'),
      ),
    )
}
function menu() {
  return tool(
    'menu',
    t('Show or hide connections', 'Mostrar u ocultar conexiones'),
    () => root.classList.toggle('with-rail'),
    false,
    '',
    'menu',
  )
}
function help() {
  const d = modal(t('Queries in a session', 'Consultas en una sesión'))
  d.content.append(
    node(
      'p',
      '',
      t(
        'Ask your agent to use the DatabaseQuery UI block. For example',
        'Pide al agente que use el bloque de interfaz DatabaseQuery. Por ejemplo',
      ),
    ),
    node(
      'pre',
      'example',
      t(
        'Use DatabaseQuery to ask me to run SELECT 1 AS ok',
        'Usa DatabaseQuery para pedirme que ejecute SELECT 1 AS ok',
      ),
    ),
    node(
      'p',
      '',
      t(
        'Choose the connection in the block. Review the query before running it. Remove sensitive fields from the response before sharing it with the agent.',
        'Elige la conexión en el bloque y revisa la consulta antes de ejecutarla. Elimina los campos sensibles de la respuesta antes de compartirla con el agente.',
      ),
    ),
    node(
      'small',
      '',
      t(
        'The agent receives only the text you send. Do not put credentials in the chat.',
        'El agente recibe solo el texto que envías. No escribas las credenciales en el chat.',
      ),
    ),
  )
  d.footer.append(button(t('Got it', 'Entendido'), d.close, 'primary'))
}
function welcome() {
  const has = state.visible().length > 0
  const art = node('div', 'art', icon('db'), node('span', 'mini', icon('console')))
  const box = node(
    'div',
    'welcome',
    art,
    node(
      'h1',
      '',
      has
        ? t('Choose a connection', 'Elige una conexión')
        : t('Connect a database', 'Conecta una base de datos'),
    ),
    node(
      'p',
      '',
      has
        ? t(
            'Select a profile to browse its tables or keys and open a console.',
            'Selecciona un perfil para explorar tablas o claves y abrir una consola.',
          )
        : t(
            'Bring your connections from PhpStorm or set one up here. Every connection starts in read-only mode.',
            'Importa tus conexiones de PhpStorm o crea una nueva. Todas empiezan en modo de solo lectura.',
          ),
    ),
  )
  if (has)
    box.append(
      tool(
        'db',
        t('Show connections', 'Ver conexiones'),
        () => {
          root.classList.add('with-rail')
          search.focus()
        },
        true,
        'primary',
      ),
    )
  else
    box.append(
      tool('import', titleImport(), importProfiles, true, 'primary', 'start-import'),
      tool('plus', titleAdd(), add, true, 'outline', 'start-add'),
    )
  box.append(
    node(
      'div',
      'engines',
      ...Object.entries(engines).map(([id, name]) =>
        node('span', id, icon(id === 'redis' ? 'stack' : 'db'), name),
      ),
    ),
  )
  work.append(
    node(
      'header',
      '',
      menu(),
      space(),
      tool('chat', t('Session queries', 'Consultas en el chat'), help, true),
    ),
    node('div', 'center', box),
  )
}
function details(p) {
  const aws = rdsEndpoint(p)
  const bq = p.engine === 'bigquery'
  const open = () => {
    if (bq) {
      if (google.connected) show(p, '')
      return
    }
    const v = revision
    login(state, p, state.header ? sessionKey : null, (pass, key) => {
      if (v !== revision) return
      sessionKey = key
      show(p, pass)
    })
  }
  const info = node('dl')
  const connect = tool('db', t('Connect', 'Conectar'), open, true, 'primary', 'open')
  if (bq) connect.disabled = !google.connected
  for (const [k, v] of [
    [t('Driver', 'Motor'), engines[p.engine]],
    ...(bq
      ? [
          [t('Data project', 'Proyecto de datos'), p.projectId],
          [t('Billing project', 'Facturación'), p.billingProject],
          [t('Dataset', 'Conjunto de datos'), p.datasetId || t('Browse all', 'Explorar todos')],
          [t('Location', 'Ubicación'), p.location || t('Automatic', 'Automática')],
          [t('Query limit', 'Límite'), p.maxMiB + ' MiB'],
        ]
      : [
          ...(aws ? [['RDS / Aurora', rdsLabel(aws)]] : []),
          [aws ? 'Endpoint' : t('Host', 'Servidor'), p.host + ' · ' + p.port],
          [t('Database', 'Base'), p.database],
          [t('User', 'Usuario'), p.user],
          ['TLS', aws ? t('Required', 'Obligatorio') : p.tls ? t('Yes', 'Sí') : 'No'],
        ]),
    [t('Scope', 'Ámbito'), p.scope || t('Global', 'Global')],
  ]) {
    info.append(node('dt', '', k), node('dd', '', v || '—'))
  }
  const card = node(
    'div',
    'details',
    row(icon('db'), node('h1', 'ellipsis', p.name), space(), badge(p)),
    info,
    bq
      ? googleAccount()
      : node(
          'small',
          '',
          t(
            'Use a restricted account. Connections originate on the server running OpenChamber.',
            'Usa una cuenta con permisos limitados. La conexión se inicia desde el servidor que ejecuta OpenChamber.',
          ),
        ),
    row(
      tool('edit', t('Edit', 'Editar'), () => configure(state, p, show), true, 'outline', 'edit-profile'),
      space(),
      connect,
    ),
  )
  work.append(
    node(
      'header',
      '',
      menu(),
      node('b', 'ellipsis', p.name),
      space(),
      node('small', '', t('Disconnected', 'Desconectado')),
    ),
    node('div', 'center', card),
  )
}
function connected(p) {
  const version = revision,
    bq = p.engine === 'bigquery',
    redis = p.engine === 'redis'
  let source = p
  const toggle = checkbox(t('Enable edits', 'Permitir edición'))
  toggle.controlInput.id = 'editing'
  const canEdit = canEditProfile(p)
  const info = node('small', 'ellipsis', target(p))
  info.title = info.textContent
  const head = node(
    'header',
    '',
    menu(),
    node('i', 'dot dev'),
    node('strong', 'ellipsis', p.name),
    badge(p),
    info,
    space(),
    tool('lock', t('Lock and disconnect', 'Bloquear y desconectar'), lock, false, '', 'disconnect'),
  )
  const results = node('section', 'results')
  let latest = 0,
    treeId = 0
  const reset = () => {
    latest++
    results.replaceChildren(
      node('header', '', node('b', '', t('Results', 'Resultados'))),
      node(
        'div',
        'empty',
        icon('table'),
        t(
          'Run a query or select an object to see its data.',
          'Ejecuta una consulta o elige un objeto para ver sus datos.',
        ),
      ),
    )
  }
  const run = () => load({ op: 'query', query: consoleView.read() })
  consoleView = editor(p, run, reset)
  const execute = tool(
    'play',
    bq ? t('Estimate', 'Estimar') : t('Run', 'Ejecutar'),
    run,
    true,
    'primary',
    'run',
  )
  execute.title =
    (bq
      ? t('Estimate before running', 'Estimar antes de ejecutar')
      : t('Run selection or query', 'Ejecutar selección o consulta')) + ' · Ctrl / ⌘ + Enter'
  const bar = node(
    'div',
    'actions',
    execute,
    node('kbd', '', 'Ctrl / ⌘ ↵'),
    space(),
    node('small', '', t('Read-only console', 'Consola de solo lectura')),
  )
  work.append(head, consoleView.tabs, consoleView.area, bar, results)
  const filter = input(
    '',
    'search',
    redis ? t('Pattern · *', 'Patrón · *') : t('Filter this page', 'Filtrar esta página'),
  )
  filter.setAttribute('aria-label', filter.placeholder)
  const list = node('div', 'object-list'),
    pager = node('div', 'pager')
  const title = redis ? t('Keys', 'Claves') : t('Tables & views', 'Tablas y vistas')
  const heading = node('b', 'ellipsis', title)
  const datasets = t('Datasets', 'Conjuntos de datos')
  const up = tool('left', datasets, () => chooseDataset(p), false, '', 'datasets')
  const cursors = []
  function chooseDataset(next) {
    source = next
    info.textContent = info.title = target(source)
    filter.value = ''
    reset()
    consoleView.complete([])
    tree()
  }
  objects.append(
    node(
      'header',
      '',
      up,
      heading,
      space(),
      tool('refresh', t('Refresh', 'Actualizar'), () => tree(), false, '', 'reload'),
    ),
    node('div', 'filter', icon('search'), filter),
    list,
    pager,
  )
  rail.classList.add('connected')
  if (redis) {
    filter.onkeydown = (e) => {
      if (e.key === 'Enter') tree()
    }
  } else
    filter.oninput = () => {
      for (const child of list.children)
        child.hidden = !child.textContent.toLowerCase().includes(filter.value.toLowerCase())
    }
  async function tree(page = 0, cursor = bq ? cursors[page] : '0') {
    const id = ++treeId
    const picking = bq && !source.datasetId
    up.hidden = !bq || !!p.datasetId || picking
    heading.textContent = picking ? datasets : bq ? source.datasetId : title
    heading.title = heading.textContent
    if (bq) cursors.splice(page, cursors.length, cursor)
    list.textContent = t('Loading…', 'Cargando…')
    pager.replaceChildren()
    try {
      const data = await request(
        source,
        password,
        redis
          ? { op: 'keys', cursor, pattern: filter.value }
          : { op: 'objects', page, ...(bq ? { cursor } : {}) },
        { verify: () => state.verifyProfile(p), current: () => version === revision && treeId === id },
      )
      if (version !== revision || treeId !== id) return
      list.replaceChildren()
      if (!redis) consoleView.complete(data.rows.map((r) => r[1]))
      for (const [schema, name, type] of data.rows) {
        if (picking) {
          const item = tool(
            'stack',
            name,
            () => chooseDataset({ ...p, datasetId: name, location: p.location || type }),
            true,
            'view',
          )
          item.title = name + (type ? ' · ' + type : '')
          list.append(row(item, node('small', '', type)))
          continue
        }
        const query = redis ? { op: 'value', key: schema } : { op: 'table', table: { schema, name }, page: 0 }
        const text = redis ? JSON.stringify(schema) : (p.engine === 'postgresql' ? schema + '.' : '') + name
        const view = tool(redis ? 'key' : 'table', text, () => load(query), true, 'view')
        view.title = text + (type ? ' · ' + type : '')
        const item = row(view)
        if (!redis)
          item.append(
            tool('columns', t('Columns', 'Columnas') + ' · ' + text, () => load({ ...query, op: 'columns' })),
          )
        list.append(item)
      }
      if (data.clipped || (redis && data.more))
        list.append(
          node(
            'small',
            'warning',
            bq
              ? t('Some regions could not be reached.', 'Hay regiones no disponibles.')
              : t('Some keys were omitted. Narrow the pattern.', 'Se han omitido claves. Acota el patrón.'),
          ),
        )
      if (!data.rows.length) list.append(node('p', 'blank', t('No objects found', 'No hay objetos')))
      if (!redis) filter.oninput()
      if (page || (redis && cursor !== '0'))
        pager.append(button(t('Back', 'Volver'), () => tree(Math.max(0, page - 1))))
      if (redis ? data.cursor !== '0' : data.more)
        pager.append(button(t('Next', 'Siguiente'), () => tree(page + 1, data.cursor)))
    } catch (e) {
      if (treeId === id) list.textContent = message(e)
    }
  }
  tree()
  async function load(action, history = []) {
    const id = ++latest
    if (narrow()) root.classList.remove('with-rail')
    const estimating = bq && action.op === 'query'
    results.replaceChildren(
      node('div', 'empty', estimating ? t('Estimating…', 'Estimando…') : t('Running…', 'Consultando…')),
    )
    const start = performance.now()
    try {
      const data = await request(source, password, action, {
        verify: () => state.verifyProfile(p),
        current: () =>
          revision === version && id === latest && (!estimating || action.query === consoleView.read()),
        confirm: async (offer) => {
          const approved = await confirmCost(offer)
          if (approved && revision === version && id === latest)
            results.replaceChildren(node('div', 'empty', t('Running…', 'Consultando…')))
          return approved
        },
      })
      if (revision !== version || id !== latest) return
      const ms = Math.round(performance.now() - start)
      const title = action.table
        ? action.table.schema + '.' + action.table.name
        : action.op === 'value'
          ? JSON.stringify(action.key)
          : t('Results', 'Resultados')
      const editable =
        canEdit &&
        !data.clipped &&
        ((action.op === 'table' && data.pk?.length) || (action.op === 'value' && data.type === 'string'))
      const grid = node('table')
      const tools = node(
        'header',
        '',
        node('b', 'ellipsis', title),
        ...(estimating ? [] : [tool('refresh', t('Reload', 'Recargar'), () => load(action, history))]),
        space(),
      )
      if (editable) tools.append(toggle)
      tools.append(tool('copy', t('Copy results', 'Copiar resultados'), () => copy(data), true, '', 'copy'))
      const body = node('tbody')
      grid.append(
        node('thead', '', node('tr', '', node('th', '', '#'), ...data.columns.map((c) => node('th', '', c)))),
        body,
      )
      data.rows.forEach((values, i) => {
        const cells = node('tr', '', node('td', 'index', String((action.page || 0) * 100 + i + 1)))
        values.forEach((value, j) => {
          const column = data.columns[j]
          const cell = node(
            'td',
            value === null ? 'null' : /^-?\d+(\.\d+)?$/.test(value) ? 'number' : '',
            value ?? 'NULL',
          )
          cell.tabIndex = 0
          cell.onclick = () => {
            const enabled = editable && toggle.controlInput.checked && !data.pk?.includes(column)
            const pk = Object.fromEntries((data.pk || []).map((k) => [k, values[data.columns.indexOf(k)]]))
            const save = async (newValue) => {
              if (revision !== version || !toggle.controlInput.checked || id !== latest)
                throw Error('readonly')
              await request(p, password, {
                op: 'edit',
                table: action.table,
                key: action.key,
                column,
                old: value,
                pk,
                value: newValue,
                editing: true,
                confirmed: true,
              })
              if (revision === version) await load(action)
            }
            inspect(source, title, column, value, enabled ? save : null, redis, pk)
          }
          cell.onkeydown = (e) => {
            if (e.key === 'Enter') cell.click()
          }
          cells.append(cell)
        })
        body.append(cells)
      })
      const foot = node(
        'footer',
        '',
        node(
          'small',
          '',
          data.rows.length + (data.more ? '+' : '') + t(' rows', ' filas') + ' · ' + ms + ' ms',
        ),
        space(),
      )
      if (data.billed !== undefined)
        foot.append(node('small', '', t('Billed', 'Facturado') + ' · ' + data.billed + ' B'))
      if (data.clipped || ((action.op === 'query' || (bq && action.op === 'columns') || redis) && data.more))
        foot.append(node('small', 'warning', t('Partial result', 'Resultado parcial')))
      if (bq && action.op === 'table' && (history.length || data.cursor)) {
        const prev = tool('left', t('Previous', 'Anterior'), () => load(history.at(-1), history.slice(0, -1)))
        const next = tool('right', t('Next', 'Siguiente'), () =>
          load({ ...action, page: history.length + 1, cursor: data.cursor }, [...history, action]),
        )
        prev.disabled = !history.length
        next.disabled = !data.cursor
        foot.append(prev, String(history.length + 1), next)
      }
      if (!bq && action.page !== undefined && (action.page > 0 || data.more)) {
        const prev = tool('left', t('Previous', 'Anterior'), () => load({ ...action, page: action.page - 1 }))
        const next = tool('right', t('Next', 'Siguiente'), () => load({ ...action, page: action.page + 1 }))
        prev.disabled = !action.page
        next.disabled = !data.more
        foot.append(prev, String(action.page + 1), next)
      }
      if (redis && data.cursor && data.cursor !== '0')
        foot.append(button(t('Next', 'Siguiente'), () => load({ ...action, cursor: data.cursor })))
      results.replaceChildren(tools, node('div', 'scroll', grid), foot)
    } catch (e) {
      if (id === latest) results.replaceChildren(node('p', 'error', message(e)))
    }
  }
}
function copy(data) {
  const d = modal(t('Copy results', 'Copiar resultados'))
  const area = node('textarea', 'code')
  area.readOnly = true
  area.rows = 10
  // Neutralize spreadsheet formulas, including in column names.
  const csv = (v) =>
    v === null ? '' : '"' + (/^[\s]*[=+\-@]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"'
  const json = () => {
    area.value = JSON.stringify({ columns: data.columns, rows: data.rows }, null, 2)
  }
  json()
  d.content.append(
    row(
      button('JSON', json, 'outline'),
      button(
        'CSV',
        () => {
          area.value = [data.columns, ...data.rows].map((r) => r.map(csv).join(',')).join('\r\n')
        },
        'outline',
      ),
    ),
    area,
  )
  d.footer.append(
    tool(
      'copy',
      t('Copy', 'Copiar'),
      async () => {
        try {
          await host.writeClipboard(area.value)
          d.close()
        } catch {
          area.select()
          d.status.textContent = t('Press Ctrl / ⌘ + C', 'Pulsa Ctrl / ⌘ + C')
        }
      },
      true,
      'primary',
    ),
  )
}
function inspect(p, title, column, value, save, redis, pk) {
  const d = modal(title + ' · ' + column)
  const area = node('textarea', 'code')
  area.rows = 6
  area.value = value ?? ''
  area.readOnly = !save
  const asNull = checkbox('NULL', value === null)
  asNull.controlInput.onchange = () => {
    area.disabled = asNull.controlInput.checked
  }
  asNull.controlInput.onchange()
  d.content.append(row(badge(p), node('strong', '', p.name)), node('small', '', target(p)))
  if (!redis && Object.keys(pk).length) d.content.append(node('pre', 'example', JSON.stringify(pk)))
  if (!save && value === null) d.content.append(node('i', '', 'NULL'))
  else d.content.append(label(save ? t('New value', 'Nuevo valor') : t('Value', 'Valor'), area))
  if (save) {
    if (!redis) d.content.append(asNull)
    d.content.append(
      node('small', '', t('Current value', 'Valor actual')),
      node('pre', 'example', value ?? 'NULL'),
    )
    d.footer.append(
      button(t('Cancel', 'Cancelar'), d.close),
      d.action(
        t('Confirm change', 'Confirmar cambio'),
        async () => {
          await save(asNull.controlInput.checked ? null : area.value)
          d.close()
        },
        'primary',
        'confirm',
      ),
    )
  }
}
