import { always, next, now } from '@antithesishq/bombadil'
import { extract, actions, weighted } from '@antithesishq/bombadil/browser'
import * as defaults from '@antithesishq/bombadil/browser/defaults'

export * from '@antithesishq/bombadil/browser/defaults'

const ESCAPE_KEY_CODE = 27

const WEBGL_NOISE = 'Error: WebGL not supported'

const firstLine = (message: string) => message.split('\n', 1)[0]

const unexpectedConsoleErrors = extract((state) =>
  state.console
    .filter((entry) => entry.level === 'error')
    .filter(
      (entry) =>
        !(
          entry.args.length === 1 &&
          typeof entry.args[0] === 'string' &&
          firstLine(entry.args[0]) === WEBGL_NOISE
        ),
    )
    .map((entry) =>
      entry.args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '),
    ),
)

export const noConsoleErrors = always(() => unexpectedConsoleErrors.current.length === 0)

const unexpectedExceptions = extract((state) =>
  state.errors.uncaughtExceptions
    .filter((e) => !e.text.startsWith('Uncaught (in promise)'))
    .map((e) => e.remote_object?.description ?? e.text)
    .filter((message) => ![WEBGL_NOISE, `Uncaught ${WEBGL_NOISE}`].includes(firstLine(message))),
)

export const noUncaughtExceptions = always(() => unexpectedExceptions.current.length === 0)

const horizontalFit = extract(
  (state) => state.document.documentElement.scrollWidth <= state.window.innerWidth,
)

export const noHorizontalOverflow = always(() => horizontalFit.current)

const TAB_KEY_CODE = 9

const viewportWidths = actions(() => [
  { SetViewport: { width: 360, height: 640 } },
  { SetViewport: { width: 768, height: 1024 } },
  { SetViewport: { width: 1280, height: 800 } },
])

const keys = actions(() => [
  { PressKey: { code: ESCAPE_KEY_CODE } },
  { PressKey: { code: TAB_KEY_CODE } },
])

export const defaultActions = weighted([
  [8, defaults.defaultActions],
  [1, viewportWidths],
  [1, keys],
])

const dialogOpen = extract((state) =>
  Array.from(state.document.querySelectorAll('dialog[open], [role=dialog]')).some((el) => {
    const rect = el.getBoundingClientRect()
    const style = state.window.getComputedStyle(el)
    return (
      rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden'
    )
  }),
)

const escapeJustPressed = extract((state) => {
  const last = state.lastAction
  return (
    last !== null &&
    typeof last === 'object' &&
    'PressKey' in last &&
    last.PressKey.code === ESCAPE_KEY_CODE
  )
})

export const escapeClosesDialog = always(
  now(() => dialogOpen.current).implies(
    next(() => !escapeJustPressed.current || !dialogOpen.current),
  ),
)

const focusIndicatorMissing = extract((state) => {
  const last = state.lastAction
  const keyboard =
    last !== null && typeof last === 'object' && ('PressKey' in last || 'TypeText' in last)
  const el = state.document.activeElement
  if (!keyboard || !el || el === state.document.body || el === state.document.documentElement) {
    return false
  }
  const style = state.window.getComputedStyle(el)
  const outline = style.outlineStyle !== 'none' && style.outlineWidth !== '0px'
  const shadow = style.boxShadow !== 'none'
  return !outline && !shadow
})

export const focusVisible = always(() => !focusIndicatorMissing.current)

const unnamedControls = extract((state) => {
  const doc = state.document
  const text = (el: Element | null) => (el?.textContent ?? '').trim()
  const named = (el: Element): boolean => {
    if ((el.getAttribute('aria-label') ?? '').trim() !== '') return true
    const labelledby = (el.getAttribute('aria-labelledby') ?? '')
      .split(/\s+/)
      .filter((id) => id !== '')
    if (labelledby.some((id) => text(doc.getElementById(id)) !== '')) return true
    if ((el.getAttribute('title') ?? '').trim() !== '') return true
    if (text(el) !== '') return true
    if (
      Array.from(el.querySelectorAll('img[alt]')).some(
        (img) => (img.getAttribute('alt') ?? '').trim() !== '',
      )
    )
      return true
    if (Array.from(el.querySelectorAll('svg title')).some((t) => text(t) !== '')) return true
    if (el instanceof HTMLInputElement) {
      if (
        (el.type === 'submit' || el.type === 'button' || el.type === 'reset') &&
        el.value.trim() !== ''
      )
        return true
    }
    if (
      el instanceof HTMLInputElement ||
      el instanceof HTMLSelectElement ||
      el instanceof HTMLTextAreaElement
    ) {
      return Array.from(el.labels ?? []).some((l) => text(l) !== '')
    }
    return false
  }
  const visible = (el: Element): boolean => {
    const style = state.window.getComputedStyle(el)
    return (
      el.getClientRects().length > 0 && style.display !== 'none' && style.visibility !== 'hidden'
    )
  }
  return Array.from(
    doc.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea'),
  )
    .filter((el) => visible(el) && !named(el))
    .map((el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}`)
})

export const accessibleNames = always(() => unnamedControls.current.length === 0)

const imagesWithoutAlt = extract(
  (state) => state.document.querySelectorAll('img:not([alt])').length,
)

export const imgAlt = always(() => imagesWithoutAlt.current === 0)
