export type Theme = 'auto' | 'light' | 'dark'
const KEY = 'every-so-often:theme'

export function readTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'auto'
  } catch {
    return 'auto'
  }
}

/** Auto leaves it to the device, or to Claude's own theme where the page is hosted. */
export function applyTheme(t: Theme) {
  if (t === 'auto') delete document.documentElement.dataset.mode
  else document.documentElement.dataset.mode = t
  try {
    localStorage.setItem(KEY, t)
  } catch { /* not remembered, still applied */ }
}
