// Error log for the Time Clock: a small diary of program and phone problems (not your hours or notes).
// Kept on this phone for 30 days (localStorage key tc.log). Each Sync also sends new problems to the
// PC helper, which saves them in Budget & Bills\helper\logs\phone-YYYY-MM-DD.log so Claude can read them.
const KEY = 'tc.log', DAYS = 30, MAX = 300
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || [] } catch { return [] } }
const write = (l) => { try { localStorage.setItem(KEY, JSON.stringify(l)) } catch { /* phone storage full */ } }
const trim = (l) => { const cut = new Date(Date.now() - DAYS * 864e5).toISOString(); return l.filter((e) => e.t >= cut).slice(-MAX) }
const scrub = (s) => String(s ?? '').replace(/"[^"]*"\s+is not valid JSON/g, '"…" is not valid JSON').replace(/[$€£]\s?-?\d[\d,]*(\.\d+)?/g, '$…').slice(0, 400)

export function logEvent(level, where, msg) {
  const l = read(), m = scrub(msg), last = l.at(-1)
  if (last && last.where === where && last.msg === m && Date.now() - new Date(last.t).getTime() < 60e3) { last.n = (last.n || 1) + 1; last.t = new Date().toISOString(); return write(l) }
  l.push({ t: new Date().toISOString(), level, where, msg: m }); write(trim(l))
}
export const logError = (where, e) => logEvent('error', where, (e?.message || String(e)) + (e?.stack ? ' | ' + String(e.stack).split('\n').slice(1, 3).map((x) => x.trim()).join(' | ') : ''))
export const logWarn = (where, msg) => logEvent('warn', where, msg)
export const logInfo = (where, msg) => logEvent('info', where, msg)
export const readLog = () => trim(read())
export const clearLog = () => write([])
export const toLine = (e) => `${new Date(e.t).toLocaleString('sv-SE')}  ${e.level.toUpperCase().padEnd(5)}  [${e.where}] ${e.msg}${e.n > 1 ? ` (x${e.n})` : ''}`
// Problems (not normal events) newer than `since`, as text lines for the PC.
export const linesSince = (since) => readLog().filter((e) => e.level !== 'info' && e.t > (since || '')).slice(-30).map(toLine)
export const logText = (version) => `Time Clock error log (app version ${version}), copied ${new Date().toLocaleString('sv-SE')}\nPhone: ${navigator.userAgent}\nOnline: ${navigator.onLine ? 'yes' : 'no'}  ·  Time zone: ${Intl.DateTimeFormat().resolvedOptions().timeZone}\n\n${readLog().map(toLine).join('\n') || '(no entries in the last 30 days)'}\n`

// Catch-all: anything that breaks in the app gets written down.
window.addEventListener('error', (ev) => logError('page', ev.error || new Error(`${ev.message} (${ev.filename}:${ev.lineno})`)))
window.addEventListener('unhandledrejection', (ev) => logError('promise', ev.reason instanceof Error ? ev.reason : new Error(String(ev.reason))))
write(trim(read()))
