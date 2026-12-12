// Time Clock: clock in and out on your phone, keep proof of every shift, send it to your PC at home.
// Everything is saved on this phone (localStorage key tc.v1). Nothing goes to the internet.
import { logError, logWarn, logInfo, readLog, clearLog, toLine, linesSince, logText } from './log.js'
import { KINDS, dayKey, shiftMinutes, dayTotals, byDay, hm, hours, timeOf } from './timecalc.js'

const KEY = 'tc.v1'
const VERSION = 3
const $ = (s) => document.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
const nowIso = () => new Date().toISOString()
const longDate = (k) => new Date(k + 'T12:00').toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
const shortDate = (k) => new Date(k + 'T12:00').toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' })
const fullStamp = (iso) => new Date(iso).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' })
// <input type="datetime-local"> works in local time without a time zone
const toLocalInput = (iso) => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16) }
const fromLocalInput = (v) => new Date(v).toISOString()

function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s?.entries) return s } catch (e) {
    // Saved hours that can't be read: keep a copy so they can be rescued, and write it in the error log.
    try { localStorage.setItem(KEY + '.unreadable-' + Date.now(), localStorage.getItem(KEY)) } catch { /* storage full */ }
    logError('load', e)
  }
  return { v: 1, deviceId: uid(), entries: [], notes: {}, settings: { roundMode: 'day', minCalloutMin: 0, pcIp: '', code: '', name: '', employer: '' }, syncedUpTo: '', lastSync: '' }
}
let S = load()
const save = () => {
  try { localStorage.setItem(KEY, JSON.stringify(S)) } catch (e) { logError('save', e); alert('Your phone could not save this change (storage full?). Free up some space, then try again.') }
}
let view = 'today', msg = '', warn = false, chosenKind = null

// Practice shifts only show (and count) while Practice mode is on, so they never mix with real hours.
const live = () => S.entries.filter((e) => S.settings.practice || !e.test)
const open = () => S.entries.find((e) => !e.end && !e.deleted)
const defaultKind = () => { const d = new Date(), m = d.getHours() * 60 + d.getMinutes(); return d.getDay() >= 1 && d.getDay() <= 5 && m >= 8 * 60 + 30 && m < 17 * 60 + 30 ? 'regular' : 'oncall' }
const touch = (e) => { e.updatedAt = nowIso() }
const say = (m, w = false) => { msg = m; warn = w }

// ---------- Clock in / out ----------
function clockIn() {
  if (open()) return
  const t = nowIso()
  // Sanity check: a saved shift that starts later than "now" means the phone's clock jumped back.
  if (S.entries.some((x) => !x.deleted && x.start > t)) logWarn('clock in', "A saved shift starts later than the phone's current time (phone clock changed?)")
  const e = { id: uid(), kind: chosenKind || defaultKind(), start: t, end: null, note: '', source: 'clock', createdAt: t, updatedAt: t, history: [], ...(S.settings.practice ? { test: true } : {}) }
  S.entries.push(e); chosenKind = null; save()
  if (navigator.vibrate) navigator.vibrate(80)
  say(`Clocked in at ${timeOf(t)} (${KINDS[e.kind]}).`); render()
}
function clockOut() {
  const e = open(); if (!e) return
  e.end = nowIso(); e.endedAt = e.end; touch(e); save()
  if (e.end < e.start) logWarn('clock out', "Shift ends before it starts (phone clock changed?)")
  else if (shiftMinutes(e) > 24 * 60) logWarn('clock out', 'Shift longer than 24 hours (forgot to clock out?)')
  if (navigator.vibrate) navigator.vibrate([60, 60, 60])
  say(`Clocked out at ${timeOf(e.end)}, that shift was ${hm(shiftMinutes(e))}.`); render()
}

// ---------- Editing (the original times are always kept in the history) ----------
function editDialog(e, dayForNew) {
  const isNew = !e
  const d = $('#dlg')
  const base = e || { kind: 'oncall', start: new Date(dayForNew + 'T09:00').toISOString(), end: new Date(dayForNew + 'T10:00').toISOString(), note: '' }
  d.innerHTML = `
    <h2>${isNew ? 'Add a shift by hand' : 'Change this shift'}</h2>
    ${isNew ? '<p class="dim">Shifts added by hand are marked "added by hand" on your timesheet. Clocking in live is stronger proof.</p>' : ''}
    <label>Type</label><select id="fKind">${Object.entries(KINDS).map(([k, l]) => `<option value="${k}" ${base.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <label>Started</label><input id="fStart" type="datetime-local" value="${toLocalInput(base.start)}">
    <label>Ended ${!isNew && !e.end ? '(still clocked in: leave empty)' : ''}</label><input id="fEnd" type="datetime-local" value="${base.end ? toLocalInput(base.end) : ''}">
    <label>What was the call about? (optional)</label><input id="fNote" value="${esc(base.note)}" placeholder="e.g. pump alarm at shop">
    <label style="display:flex;gap:8px;align-items:center;color:var(--text)"><input type="checkbox" id="fTest" style="width:auto" ${base.test || (isNew && S.settings.practice) ? 'checked' : ''}> Practice shift (not real work: left out of totals, the PC and timesheets)</label>
    <label>Why the change? (kept with the shift)</label><input id="fWhy" placeholder="${isNew ? 'e.g. forgot to clock in' : 'e.g. forgot to clock out'}">
    <div class="btns">
      <button class="btn" id="fSave">Save</button>
      <button class="btn ghost" id="fCancel">Cancel</button>
      ${isNew ? '' : '<button class="btn danger" id="fDel">Remove shift</button>'}
    </div><p class="dim" id="fErr"></p>`
  d.showModal()
  $('#fCancel').onclick = () => d.close()
  $('#fSave').onclick = () => {
    const kind = $('#fKind').value, sv = $('#fStart').value, ev = $('#fEnd').value, note = $('#fNote').value.trim(), why = $('#fWhy').value.trim()
    if (!sv) return ($('#fErr').textContent = 'Please fill in when it started.')
    const start = fromLocalInput(sv), end = ev ? fromLocalInput(ev) : null
    if (end && end <= start) return ($('#fErr').textContent = 'The end has to be after the start.')
    if (!end && (isNew || e.end)) return ($('#fErr').textContent = 'Please fill in when it ended.')
    if (!end && S.entries.some((x) => x !== e && !x.end && !x.deleted)) return ($('#fErr').textContent = 'Another shift is still clocked in.')
    if (!why) return ($('#fErr').textContent = 'Please write a short reason. It makes your record believable later.')
    const t = nowIso()
    if (isNew) {
      S.entries.push({ id: uid(), kind, start, end, note, source: 'manual', createdAt: t, updatedAt: t, history: [{ at: t, reason: why, changes: { added: [null, 'by hand'] } }], ...(S.settings.practice || $('#fTest').checked ? { test: true } : {}) })
    } else {
      const changes = {}
      if (kind !== e.kind) changes.kind = [e.kind, kind]
      if (start !== e.start) changes.start = [e.start, start]
      if (end !== e.end) changes.end = [e.end, end]
      if (note !== (e.note || '')) changes.note = [e.note || '', note]
      const test = $('#fTest').checked
      if (test !== !!e.test) changes.practice = [!!e.test, test]
      if (!Object.keys(changes).length) return d.close()
      if (!e.original) e.original = { kind: e.kind, start: e.start, end: e.end }
      Object.assign(e, { kind, start, end, note }); if (test) e.test = true; else delete e.test; e.history.push({ at: t, reason: why, changes }); touch(e)
    }
    save(); d.close(); say('Saved. The original times are kept in the shift history.'); render()
  }
  if (!isNew) $('#fDel').onclick = () => {
    const why = $('#fWhy').value.trim()
    if (!why) return ($('#fErr').textContent = 'Please write why you are removing it (it is hidden, never erased).')
    e.deleted = true; e.history.push({ at: nowIso(), reason: why, changes: { removed: [false, true] } }); touch(e)
    save(); d.close(); say('Shift removed from your totals. It is still kept in the history.'); render()
  }
}

function historyText(e) {
  if (!e.history?.length) return ''
  const f = (k, v) => (v == null ? '-' : k === 'kind' ? KINDS[v] : k === 'start' || k === 'end' ? fullStamp(v) : v === true ? 'yes' : v === false ? 'no' : v)
  return e.history.map((h) => `${fullStamp(h.at)}: ${Object.entries(h.changes).map(([k, [a, b]]) => k === 'added' ? 'added by hand' : k === 'removed' ? 'removed' : `${k} ${f(k, a)} → ${f(k, b)}`).join(', ')} (${esc(h.reason)})`).join('<br>')
}

const tags = (e) => `${e.kind === 'oncall' ? '<span class="tag oncall">On-call</span>' : '<span class="tag">Regular</span>'}${e.source === 'manual' ? '<span class="tag manual">added by hand</span>' : ''}${e.original ? '<span class="tag edited">edited</span>' : ''}${e.test ? '<span class="tag" style="background:#0369a1;color:white">PRACTICE</span>' : ''}`

function shiftRows(list) {
  if (!list.length) return '<p class="dim">No shifts.</p>'
  return list.map((e) => `<div class="row" data-edit="${e.id}"><div><b>${timeOf(e.start)} – ${e.end ? timeOf(e.end) : 'now'}</b>${tags(e)}
    ${e.note ? `<div class="dim">${esc(e.note)}</div>` : ''}${e.original ? `<div class="hist">${historyText(e)}</div>` : ''}</div>
    <div style="text-align:right">${hm(shiftMinutes(e))}<div class="dim">edit ›</div></div></div>`).join('')
}

function totalsBox(list) {
  const t = dayTotals(list, S.settings)
  return `<div class="tot">
    <div><small>Regular, rounded up</small><b>${hm(t.regular.counted)}</b><small>exact ${hm(t.regular.raw)}</small></div>
    <div><small>On-call, rounded up</small><b>${hm(t.oncall.counted)}</b><small>exact ${hm(t.oncall.raw)} · ${t.oncall.count} call${t.oncall.count === 1 ? '' : 's'}</small></div>
  </div>`
}

function notesBox(k) {
  const n = S.notes[k]
  return `<div class="card"><h2>Notes for ${k === dayKey(new Date()) ? 'today' : shortDate(k)}</h2>
    <textarea data-note="${k}" placeholder="What happened today? Who called, what you fixed...">${esc(n?.text)}</textarea>
    <div class="dim">${n?.updatedAt ? 'Saved ' + fullStamp(n.updatedAt) : 'Saves as you type.'}</div></div>`
}

// ---------- Screens ----------
function today() {
  const o = open(), k = dayKey(new Date())
  const list = byDay(live())[k] || []
  const kind = chosenKind || defaultKind()
  return `
    <div class="card">
      ${o ? `<button class="big out" id="out">Clock OUT</button>
        <p class="running">On the clock since ${timeOf(o.start)} · ${KINDS[o.kind]}<b id="tick">${hm(shiftMinutes(o))}</b></p>`
      : `<div class="kinds">${Object.entries(KINDS).map(([k2, l]) => `<button data-kind="${k2}" class="${kind === k2 ? 'on' : ''}">${l}</button>`).join('')}</div>
        <button class="big in" id="in">Clock IN</button>`}
    </div>
    <div class="card"><h2>Today · ${shortDate(k)}</h2>${totalsBox(list)}<div style="margin-top:8px">${shiftRows(list)}</div>
      <div class="btns"><button class="btn ghost" data-add="${k}">+ Add a shift by hand</button></div></div>
    ${notesBox(k)}`
}

function days() {
  const g = byDay(live())
  const keys = Object.keys(g)
  if (!keys.length) return '<div class="card"><p class="dim">No shifts yet. Clock in on the Today screen.</p></div>'
  return `<div class="card"><h2>Your days</h2>${keys.slice(0, 120).map((k) => { const t = dayTotals(g[k], S.settings)
    return `<div class="row" data-day="${k}"><div><b>${shortDate(k)}</b><div class="dim">${g[k].length} shift${g[k].length === 1 ? '' : 's'}${S.notes[k]?.text ? ' · 📝' : ''}</div></div>
      <div style="text-align:right">${hm(t.all.counted)}<div class="dim">reg ${hm(t.regular.counted)} · call ${hm(t.oncall.counted)}</div></div></div>` }).join('')}</div>`
}

function day(k) {
  const all = live().filter((e) => dayKey(e.start) === k)
  const list = all.filter((e) => !e.deleted), gone = all.filter((e) => e.deleted)
  return `<div class="btns no-print" style="margin:0 0 12px"><button class="btn ghost" id="back">‹ All days</button></div>
    <div class="card"><h2>${longDate(k)}</h2>${totalsBox(list)}<div style="margin-top:8px">${shiftRows(list)}</div>
      <div class="btns"><button class="btn ghost" data-add="${k}">+ Add a shift by hand</button></div>
      ${gone.length ? `<p class="dim" style="margin-top:12px">Removed shifts (kept for the record):</p>${gone.map((e) => `<div class="hist">${timeOf(e.start)} – ${timeOf(e.end)}: ${historyText(e)}</div>`).join('')}` : ''}</div>
    ${notesBox(k)}`
}

function sheet() {
  const to = S.sheetTo || dayKey(new Date()), from = S.sheetFrom || dayKey(Date.now() - 13 * 864e5)
  const g = byDay(live()), keys = Object.keys(g).filter((k) => k >= from && k <= to).sort()
  let reg = 0, call = 0, n = 0
  const rows = keys.map((k) => { const t = dayTotals(g[k], S.settings); reg += t.regular.counted; call += t.oncall.counted; n += t.oncall.count
    return `<tr><td><b>${shortDate(k)}</b></td><td>${g[k].map((e) => `${timeOf(e.start)}–${timeOf(e.end)} ${e.kind === 'oncall' ? '(call)' : '(reg)'}${e.source === 'manual' ? ' *by hand' : ''}${e.original ? ' *edited' : ''}${e.note ? ` <i>${esc(e.note)}</i>` : ''}${e.original ? `<div class="hist">${historyText(e)}</div>` : ''}`).join('<br>')}
      ${S.notes[k]?.text && (S.settings.practice || !S.notes[k].test) ? `<div class="dim">Note: ${esc(S.notes[k].text)}</div>` : ''}</td><td>${hours(t.regular.counted)}</td><td>${hours(t.oncall.counted)}</td></tr>` }).join('')
  const s = S.settings
  return `<div class="card no-print"><h2>Timesheet</h2>
      <div class="tot"><div><label>From</label><input type="date" id="sFrom" value="${from}"></div><div><label>To</label><input type="date" id="sTo" value="${to}"></div></div>
      <div class="btns"><button class="btn" id="print">Print or save as PDF</button><button class="btn ghost" id="csv">Download spreadsheet (CSV)</button></div>
      <p class="dim">Tip: in the print screen choose "Save as PDF", then share it by email or text.</p></div>
    <div class="card">
      <div class="print-only"><h2 style="font-size:18px">Timesheet${s.name ? ' · ' + esc(s.name) : ''}${s.employer ? ' · ' + esc(s.employer) : ''}</h2></div>
      <p>${shortDate(from)} to ${shortDate(to)}</p>
      <table><thead><tr><th>Day</th><th>Shifts (clock in – out)</th><th>Regular h</th><th>On-call h</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="4">No shifts in these dates.</td></tr>'}</tbody>
      <tfoot><tr><th></th><th>Total (${n} on-call shift${n === 1 ? '' : 's'})</th><th>${hours(reg)}</th><th>${hours(call)}</th></tr></tfoot></table>
      <p class="dim">Hours are decimal (7.25 = 7 h 15 min). Times were recorded live on a phone app when the person clocked in and out, unless marked "by hand" or "edited"; every change keeps the original time and the reason.
      Daily totals are rounded up to the next 15 minutes ${s.roundMode === 'shift' ? 'for each shift' : 'for each day'}${s.minCalloutMin > 0 ? `; each on-call shift counts at least ${hm(s.minCalloutMin)}` : ''}. A shift counts on the day it started.</p>
      <p class="print-only" style="margin-top:30px">Signature: ____________________________ &nbsp; Date: ______________</p>
    </div>`
}

function csv() {
  const to = S.sheetTo || dayKey(new Date()), from = S.sheetFrom || dayKey(Date.now() - 13 * 864e5)
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const lines = [['Day', 'Type', 'Clock in', 'Clock out', 'Minutes', 'How recorded', 'Original clock in', 'Original clock out', 'Note'].join(',')]
  for (const e of live().filter((x) => !x.deleted && dayKey(x.start) >= from && dayKey(x.start) <= to).sort((a, b) => a.start.localeCompare(b.start)))
    lines.push([dayKey(e.start), KINDS[e.kind], fullStamp(e.start), e.end ? fullStamp(e.end) : '', shiftMinutes(e), e.source === 'manual' ? 'added by hand' : e.original ? 'clocked live, then edited' : 'clocked live', e.original ? fullStamp(e.original.start) : '', e.original?.end ? fullStamp(e.original.end) : '', e.note].map(q).join(','))
  download(`timesheet-${from}-to-${to}.csv`, lines.join('\r\n'), 'text/csv')
}

function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

function settings() {
  const s = S.settings
  const changed = S.entries.filter((e) => e.updatedAt > (S.syncedUpTo || '')).length + Object.values(S.notes).filter((n) => n.updatedAt > (S.syncedUpTo || '')).length
  const nTest = S.entries.filter((e) => e.test).length
  return `<div class="card"><h2>Practice mode</h2>
      <p class="dim">Turn this on to try the app. Shifts and notes you make while it's on are marked PRACTICE: they're left out of your real totals, Budget &amp; Bills and timesheets, and you can delete them all at once when you're done. Real shifts can't be deleted that way, so your proof stays safe.</p>
      <div class="btns"><button class="btn ${s.practice ? '' : 'ghost'}" id="practice">${s.practice ? 'Practice mode is ON: tap to turn off' : 'Turn on practice mode'}</button>
      <button class="btn danger" id="delTest" ${nTest ? '' : 'disabled'}>Delete ${nTest} practice shift${nTest === 1 ? '' : 's'}</button></div></div>
    <div class="card"><h2>Send to my PC</h2>
      <p class="dim">At home, with the phone on your Wi-Fi and the Time Clock helper running on the PC ("Start Time Clock helper.bat" in your Budget &amp; Bills folder), tap Sync. The helper window shows the PC address and the phone code.</p>
      <label>PC address (from the helper window, like 192.168.1.25)</label><input id="pcIp" inputmode="decimal" value="${esc(s.pcIp)}" placeholder="192.168.1.25">
      <label>Phone code (6 digits, from the helper window)</label><input id="code" inputmode="numeric" value="${esc(s.code)}" placeholder="123456">
      <div class="btns"><button class="btn" id="sync">Sync now (${changed} new change${changed === 1 ? '' : 's'})</button><button class="btn ghost" id="resync">Send everything again</button></div>
      <p class="dim">Last sync: ${S.lastSync ? fullStamp(S.lastSync) : 'never'}</p></div>
    <div class="card"><h2>How hours are counted</h2>
      <label>Round up to 15 minutes</label><select id="round"><option value="day" ${s.roundMode !== 'shift' ? 'selected' : ''}>Once per day (add up the day, then round)</option><option value="shift" ${s.roundMode === 'shift' ? 'selected' : ''}>For each shift separately</option></select>
      <label>Minimum hours per on-call shift (0 = none). Only if your employer pays a minimum.</label><input id="minc" type="number" min="0" step="0.25" value="${(s.minCalloutMin || 0) / 60}">
      <label>Your name (for the timesheet)</label><input id="name" value="${esc(s.name)}">
      <label>Employer (for the timesheet)</label><input id="emp" value="${esc(s.employer)}">
      <div class="btns"><button class="btn" id="saveSet">Save settings</button></div></div>
    <div class="card"><h2>Backup</h2>
      <p class="dim">Your hours live only on this phone until you sync. A backup file is a second copy you can keep in Google Drive or email to yourself.</p>
      <div class="btns"><button class="btn ghost" id="bak">Download backup file</button><button class="btn ghost" id="res">Restore from file</button></div>
      <input type="file" id="resFile" accept=".json,application/json" hidden></div>
    <div class="card"><h2>Error log</h2>
      <p class="dim">If something seems wrong, tap Copy log and paste it to Claude. It lists program and phone problems with the time they happened, never your hours or notes. New problems are also sent to the PC with each Sync. Kept 30 days.</p>
      ${(() => { const l = readLog(), p = l.filter((e) => e.level !== 'info'); return `<p>${p.length ? `<b style="color:var(--amber)">${p.length} problem${p.length === 1 ? '' : 's'} in the last 30 days</b>` : '<b style="color:var(--green)">No problems in the last 30 days</b>'}</p>
      <pre style="white-space:pre-wrap;font-size:11px;max-height:220px;overflow:auto;background:#0f172a;border-radius:8px;padding:8px">${esc(l.slice(-60).reverse().map(toLine).join('\n') || 'Nothing logged.')}</pre>` })()}
      <div class="btns"><button class="btn" id="copyLog">Copy log</button><button class="btn ghost" id="clearLog">Empty</button></div></div>
    <p class="dim">${S.entries.length} shifts stored. App version ${VERSION}.</p>`
}

// ---------- Sync to the PC helper ----------
// The app lives on a secure (https) web page, and a secure page may not talk to a plain-http address
// in the background. So Sync opens the helper's own page on the PC, carrying the new shifts in the
// part of the link after "#" (that part never leaves the phone and the PC). The helper saves them and
// sends you straight back here with a receipt.
const b64 = (str) => { const bytes = new TextEncoder().encode(str); let bin = ''; for (const b of bytes) bin += String.fromCharCode(b); return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') }
function sync(all) {
  const s = S.settings
  const ip = s.pcIp.trim(), code = s.code.replace(/\D/g, '')
  if (!ip || code.length !== 6) { say('Fill in the PC address and the 6-digit phone code first.', true); return render() }
  const since = all ? '' : (S.syncedUpTo || '')
  const entries = S.entries.filter((e) => e.updatedAt > since)
  const notes = Object.fromEntries(Object.entries(S.notes).filter(([, n]) => n.updatedAt > since))
  const upTo = [...S.entries.map((e) => e.updatedAt), ...Object.values(S.notes).map((n) => n.updatedAt)].sort().pop() || nowIso()
  const log = linesSince(S.logSentUpTo)
  const payload = { v: 1, device: S.deviceId, code, upTo, settings: s, entries, notes, log, purge: S.purged || [], purgeNotes: S.purgedNotes || [], back: location.origin + location.pathname }
  S.logSending = new Date().toISOString(); save()
  location.href = `http://${ip}:5181/receive#${b64(JSON.stringify(payload))}`
}
function readReceipt() {
  const h = new URLSearchParams(location.hash.slice(1))
  if (h.has('ack')) { S.syncedUpTo = h.get('ack'); S.lastSync = nowIso(); if (S.logSending) S.logSentUpTo = S.logSending; save(); logInfo('sync', `Synced ${h.get('n')} change(s)`); say(`Synced to your PC: ${h.get('n')} change(s) saved. ${h.get('total')} shifts on the PC in all.`) }
  if (h.has('syncerr')) { say('Sync did not work: ' + h.get('syncerr'), true); logWarn('sync', 'PC refused the sync: ' + h.get('syncerr')) }
  if (h.toString()) history.replaceState(null, '', location.pathname)
}

// ---------- Draw ----------
function render() {
  const v = view.startsWith('day:') ? day(view.slice(4)) : { today, days, sheet, settings }[view]()
  $('#app').innerHTML = (S.settings.practice ? '<div class="msg" style="background:#0c4a6e;border-color:#0ea5e9">Practice mode is on: new shifts are marked PRACTICE and do not count. Turn it off in Sync &amp; settings when you start real work.</div>' : '') + (msg ? `<div class="msg ${warn ? 'warn' : ''}">${esc(msg)}</div>` : '') + v
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', view.startsWith(b.dataset.v)))
  const pending = S.entries.filter((e) => e.updatedAt > (S.syncedUpTo || '')).length
  $('#syncInfo').innerHTML = S.lastSync ? `PC sync ${new Date(S.lastSync).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })}${pending ? `<br><span style="color:var(--amber)">${pending} not sent yet</span>` : ''}` : (S.entries.length ? '<span style="color:var(--amber)">Not synced yet</span>' : '')
  const on = (id, f) => { const el = document.getElementById(id); if (el) el.onclick = f }
  on('in', clockIn); on('out', clockOut); on('back', () => go('days'))
  on('print', () => window.print()); on('csv', csv)
  on('sync', () => sync(false)); on('resync', () => sync(true))
  on('saveSet', () => {
    Object.assign(S.settings, { pcIp: $('#pcIp').value.trim(), code: $('#code').value.trim(), roundMode: $('#round').value, minCalloutMin: Math.max(0, Number($('#minc').value) || 0) * 60, name: $('#name').value.trim(), employer: $('#emp').value.trim() })
    save(); say('Settings saved.'); render()
  })
  ;['pcIp', 'code'].forEach((id) => { const el = document.getElementById(id); if (el) el.onchange = () => { S.settings[id] = el.value.trim(); save() } })
  on('bak', () => download(`time-clock-backup-${dayKey(new Date())}.json`, JSON.stringify({ app: 'time-clock', ...S }, null, 1), 'application/json'))
  on('practice', () => {
    if (S.settings.practice && open()?.test) { say('Clock out of the practice shift first.', true); return render() }
    if (!S.settings.practice && open()) { say('Clock out first, then turn on practice mode.', true); return render() }
    S.settings.practice = !S.settings.practice; save(); say(S.settings.practice ? 'Practice mode on. Try anything; delete it all later.' : 'Practice mode off. New shifts are real again.'); render()
  })
  on('delTest', () => {
    const t = S.entries.filter((e) => e.test)
    if (!t.length || !confirm(`Delete ${t.length} practice shift(s) and practice notes from this phone? They'll also be removed from the PC at the next Sync.`)) return
    S.purged = [...new Set([...(S.purged || []), ...t.map((e) => e.id)])]
    S.entries = S.entries.filter((e) => !e.test)
    for (const [k, n] of Object.entries(S.notes)) if (n.test) { delete S.notes[k]; S.purgedNotes = [...new Set([...(S.purgedNotes || []), k])] }
    S.purgeUpdatedAt = nowIso(); save(); say('Practice shifts deleted. Sync at home to remove them from the PC too.'); render()
  })
  on('copyLog', async () => {
    const t = logText(VERSION)
    try { await navigator.clipboard.writeText(t); say('Log copied. Paste it into your message to Claude.') } catch { say('Could not copy on this phone. Use Sync instead: the log goes to the PC too.', true) }
    render()
  })
  on('clearLog', () => { if (confirm('Empty the error log on this phone?')) { clearLog(); render() } })
  on('res', () => $('#resFile').click())
  const rf = $('#resFile'); if (rf) rf.onchange = async () => {
    const f = rf.files[0]; if (!f) return
    try { const d = JSON.parse(await f.text()); if (d.app !== 'time-clock' || !Array.isArray(d.entries)) throw 0
      if (!confirm(`Replace what's on this phone with the backup (${d.entries.length} shifts)?`)) return
      delete d.app; S = d; save(); say('Backup restored.') } catch (e) { say('That file is not a Time Clock backup.', true); logWarn('restore', 'Not a Time Clock backup: ' + (e?.message || 'wrong file')) }
    render()
  }
  const sf = $('#sFrom'), st = $('#sTo'); if (sf) { sf.onchange = () => { S.sheetFrom = sf.value; save(); render() }; st.onchange = () => { S.sheetTo = st.value; save(); render() } }
  document.querySelectorAll('[data-kind]').forEach((b) => { b.onclick = () => { chosenKind = b.dataset.kind; render() } })
  document.querySelectorAll('[data-edit]').forEach((r) => { r.onclick = () => editDialog(S.entries.find((e) => e.id === r.dataset.edit)) })
  document.querySelectorAll('[data-add]').forEach((b) => { b.onclick = () => editDialog(null, b.dataset.add) })
  document.querySelectorAll('[data-day]').forEach((r) => { r.onclick = () => go('day:' + r.dataset.day) })
  document.querySelectorAll('[data-note]').forEach((t) => { t.oninput = () => { const prev = S.notes[t.dataset.note], test = prev?.text && !prev.test ? false : !!S.settings.practice; S.notes[t.dataset.note] = { text: t.value, updatedAt: nowIso(), createdAt: prev?.createdAt || nowIso(), ...(test ? { test: true } : {}) }; save() } })
}
function go(v) { view = v; msg = ''; render(); scrollTo(0, 0) }
document.querySelectorAll('nav button').forEach((b) => { b.onclick = () => go(b.dataset.v) })

// Keep the running clock ticking without redrawing the page (so typing a note isn't interrupted).
setInterval(() => { const o = open(), t = document.getElementById('tick'); if (o && t) t.textContent = hm(shiftMinutes(o)) }, 15000)
// Another tab or a restore may have changed the data
window.addEventListener('storage', () => { S = load(); render() })

readReceipt()
render()
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js')
// Ask Chrome not to clear this app's storage when the phone runs low on space
navigator.storage?.persist?.()
