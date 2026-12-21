import { button, input, node, row, t, message } from './common.mjs'

const paths = {
  db: 'M3.5 5a8.5 3.25 0 1 0 17 0a8.5 3.25 0 1 0-17 0M3.5 5v14a8.5 3.25 0 0 0 17 0V5M3.5 12a8.5 3.25 0 0 0 17 0',
  stack: 'm12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M6 18 18 6',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  play: 'M6 4v16l13-8z',
  import: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  search: 'M18 10a7.5 7.5 0 1 0-15 0 7.5 7.5 0 1 0 15 0m-2.2 5.4 5.4 5.4',
  refresh: 'M20 5v6h-6M4 19v-6h6M5 8a8 8 0 0 1 14.6 2.2M19 16a8 8 0 0 1-14.6-2.2',
  edit: 'M16 4l4 4M3 21l5-1L21 7l-4-4L4 16z',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  table: 'M3 4h18v16H3zM3 9h18M3 14.5h18M10 9v11',
  columns: 'M3 4h18v16H3zM9 4v16M15 4v16',
  console: 'M4 6l6 6-6 6M13 18h7',
  key: 'M13 8a4.5 4.5 0 1 0 9 0 4.5 4.5 0 0 0-9 0M14 11 4 21l-2-2 2-2 2 2M8 17l-2-2',
  chat: 'M3 4h18v13H9l-5 4v-4H3zM8 9h8M8 13h5',
  copy: 'M8 8h12v13H8zM4 16V3h12',
  menu: 'M3 4h18v16H3zM9 4v16',
}
export function icon(name) {
  const ns = 'http://www.w3.org/2000/svg',
    svg = document.createElementNS(ns, 'svg'),
    path = document.createElementNS(ns, 'path')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  path.setAttribute('d', paths[name])
  svg.append(path)
  return svg
}
export function tool(glyph, title, action, text = false, cls = '', id = '') {
  const el = button(text ? title : '', action, cls + (text ? '' : ' icon'), id)
  el.title = title
  el.setAttribute('aria-label', title)
  el.prepend(icon(glyph))
  return el
}
export function checkbox(title, checked = false) {
  const el = input('', 'checkbox')
  el.checked = checked
  const box = node('label', 'check', el, title)
  box.controlInput = el
  return box
}
export const space = () => node('span', 'space')
export function modal(title) {
  const el = node('dialog'),
    content = node('section', 'form'),
    footer = node('footer'),
    status = node('div', 'status')
  status.setAttribute('role', 'status')
  el.setAttribute('aria-label', title)
  const close = () => el.close()
  el.append(
    node('header', '', node('h2', '', title), space(), tool('close', t('Close', 'Cerrar'), close)),
    content,
    status,
    footer,
  )
  document.body.append(el)
  el.onclose = () => el.remove()
  el.showModal()
  function action(title, fn, cls = 'primary', id = '') {
    return button(
      title,
      async () => {
        status.textContent = ''
        content.inert = footer.inert = el.firstChild.inert = true
        el.oncancel = (e) => e.preventDefault()
        try {
          await fn()
        } catch (err) {
          status.className = 'status error'
          status.textContent = message(err)
        } finally {
          el.oncancel = null
          content.inert = footer.inert = el.firstChild.inert = false
        }
      },
      cls,
      id,
    )
  }
  return { el, content, footer, status, close, action }
}
