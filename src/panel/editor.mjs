import { EditorView, keymap, lineNumbers, highlightActiveLine, drawSelection } from '@codemirror/view'
import { EditorState, Compartment } from '@codemirror/state'
import { sql, MariaSQL, MySQL, PostgreSQL, StandardSQL } from '@codemirror/lang-sql'
import { autocompletion, completionKeymap, closeBrackets } from '@codemirror/autocomplete'
import { syntaxHighlighting, HighlightStyle, bracketMatching } from '@codemirror/language'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { tags } from '@lezer/highlight'
import { node, t, button } from './common.mjs'
import { tool } from './ui.mjs'
const colors = HighlightStyle.define([
  { tag: tags.keyword, color: 'var(--accent)', fontWeight: 600 },
  { tag: tags.string, color: 'var(--ok)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--number)' },
  { tag: tags.comment, color: 'var(--muted)' },
])
export function editor(p, run, reset) {
  const tabs = node('div', 'tabs'),
    area = node('div', 'editor'),
    language = new Compartment()
  const dialect = { postgresql: PostgreSQL, mysql: MySQL, mariadb: MariaSQL, bigquery: StandardSQL }[p.engine]
  let schema = [],
    count = 0,
    active,
    view
  const list = []
  const languageSupport = () => (dialect ? sql({ dialect, schema, upperCaseKeywords: true }) : [])
  function add() {
    const state = EditorState.create({
      doc: dialect ? 'SELECT 1;' : 'PING',
      extensions: [
        lineNumbers(),
        drawSelection(),
        highlightActiveLine(),
        history(),
        bracketMatching(),
        language.of(languageSupport()),
        syntaxHighlighting(colors),
        autocompletion(),
        closeBrackets(),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ 'aria-label': t('Query editor', 'Editor de consultas') }),
        keymap.of([
          {
            key: 'Mod-Enter',
            run: () => {
              run()
              return true
            },
          },
          ...completionKeymap,
          ...defaultKeymap,
          ...historyKeymap,
        ]),
      ],
    })
    const tab = { name: t('Console ', 'Consola ') + ++count, state }
    list.push(tab)
    focus(tab)
  }
  function focus(tab) {
    if (active) active.state = view.state
    active = tab
    if (!view) view = new EditorView({ state: tab.state, parent: area })
    else view.setState(tab.state)
    view.dispatch({ effects: language.reconfigure(languageSupport()) })
    reset()
    draw()
  }
  function draw() {
    tabs.replaceChildren()
    for (const tab of list) {
      const el = node(
        'div',
        tab === active ? 'tab current' : 'tab',
        button(tab.name, () => focus(tab)),
      )
      if (list.length > 1)
        el.append(
          tool('close', t('Close', 'Cerrar'), () => {
            const i = list.indexOf(tab)
            list.splice(i, 1)
            if (tab === active) focus(list[i - 1] || list[0])
            else draw()
          }),
        )
      tabs.append(el)
    }
    tabs.append(tool('plus', t('New console', 'Nueva consola'), add, false, '', 'new-tab'))
  }
  add()
  return {
    tabs,
    area,
    close: () => view.destroy(),
    read: () => {
      const { selection, doc } = view.state
      return (
        selection.main.empty ? doc.toString() : doc.sliceString(selection.main.from, selection.main.to)
      ).trim()
    },
    complete: (names) => {
      schema = names
      view.dispatch({ effects: language.reconfigure(languageSupport()) })
    },
  }
}
