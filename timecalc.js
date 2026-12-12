// Time Clock math, shared by the phone app (time-clock/timecalc.js is a copy) and Budget & Bills.
// Plain arithmetic only, no employment-law rules:
// - Seconds are dropped from each clock-in and clock-out, so 9:00:40 counts as 9:00.
// - A shift counts on the day it STARTED (an on-call shift from 11:30 pm to 1:00 am is on the first day).
// - "Rounded up to 15 minutes" means: any part of a 15-minute block counts as the whole block
//   (1 h 01 min -> 1 h 15 min; exactly 1 h stays 1 h).
// - Optional minimum per call-out: an on-call shift shorter than the minimum counts as the minimum.
//   Only use this if your employer's policy or contract says so.

export const KINDS = { regular: 'Regular (9-5)', oncall: 'On-call' }

export const dayKey = (d) => {
  const x = new Date(d)
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
}
const toMinute = (iso) => Math.floor(new Date(iso).getTime() / 60000)

// Minutes worked in one shift (an open shift counts up to "now").
export const shiftMinutes = (e, now = Date.now()) => {
  const end = e.end ? toMinute(e.end) : Math.floor(now / 60000)
  return Math.max(0, end - toMinute(e.start))
}

export const roundUp15 = (m) => (m > 0 ? Math.ceil(m / 15) * 15 : 0)

const paidMinutes = (e, s, now) => {
  const m = shiftMinutes(e, now)
  return e.kind === 'oncall' && s.minCalloutMin > 0 && e.end ? Math.max(m, s.minCalloutMin) : m
}

// Totals for one day's shifts: raw (exact) and counted (after minimum + rounding), per kind.
export function dayTotals(shifts, s = {}, now = Date.now()) {
  const out = {}
  for (const k of Object.keys(KINDS)) {
    const list = shifts.filter((e) => e.kind === k && !e.deleted)
    const raw = list.reduce((a, e) => a + shiftMinutes(e, now), 0)
    const counted = s.roundMode === 'shift'
      ? list.reduce((a, e) => a + roundUp15(paidMinutes(e, s, now)), 0)
      : roundUp15(list.reduce((a, e) => a + paidMinutes(e, s, now), 0))
    out[k] = { raw, counted, count: list.length }
  }
  out.all = { raw: out.regular.raw + out.oncall.raw, counted: out.regular.counted + out.oncall.counted }
  return out
}

// Group shifts by the day they started: { 'YYYY-MM-DD': [shifts] }, newest day first.
export function byDay(entries) {
  const g = {}
  for (const e of entries) if (!e.deleted) (g[dayKey(e.start)] ||= []).push(e)
  for (const k in g) g[k].sort((a, b) => a.start.localeCompare(b.start))
  return Object.fromEntries(Object.entries(g).sort((a, b) => b[0].localeCompare(a[0])))
}

export const hm = (m) => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, '0')}`
export const hours = (m) => (m / 60).toFixed(2)
export const timeOf = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' }) : '...')
