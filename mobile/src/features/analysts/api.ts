import { request } from '../call-lock/api'

export type Platform = 'telegram' | 'x'
export type Point = { at: number; price: number }
export type Score = {
  callPrice: number
  calledAt: number
  peak: number
  peakMultiple: number
  hoursToPeak: number
  low: number
  drawdownPct: number
  last: number
  returnPct: number
  windowEndsAt: number
  windowHours?: number
  complete: boolean
  plan?: { status: string; events: (Point & { kind: string })[] }
  target?: {
    low: number
    high: number
    price: number
    direction: 'up' | 'down'
    hit: boolean
    hoursToHit: number | null
    progressPct: number
  }
  outcomePct?: number
  series: Point[]
}
export type Stats = {
  calls: number
  pending: number
  open: number
  scored: number
  medianPeakMultiple: number | null
  hit2xRate: number | null
  targetCalls: number
  targetHitRate: number | null
  hitRate: number | null
  winRate: number | null
  avgReturnPct: number | null
  best: { pool: string | null; peakMultiple: number; sourceUrl: string } | null
}
export type AnalystCall = {
  id: string
  sourceUrl: string
  postedAt: number
  text: string
  mint: string | null
  ticker: string | null
  call: { entryLow: number | null; entryHigh: number | null; targets: number[]; stop: number | null }
  pool: string | null
  symbol?: string | null
  image?: string | null
  status: 'pending' | 'open' | 'closed' | 'unresolved' | 'no_data'
  score: Score | null
}
export type Analyst = {
  id: string
  platform: Platform
  handle: string
  url: string
  avatarUrl?: string | null
  coins?: { symbol: string; image: string | null }[]
  addedAt: number
  importedAt: number | null
  stats: Stats
  calls?: AnalystCall[]
  windowHours: number
  tickerWindowHours?: number
  imported?: { found: number; added: number } | null
}

export const listAnalysts = () => request<{ analysts: Analyst[] }>('/v1/analysts')
export const addAnalyst = (platform: Platform, handle: string) => request<Analyst>('/v1/analysts', { platform, handle })
export const getAnalyst = (id: string) => request<Analyst>(`/v1/analysts/${id}`)
export const refreshAnalyst = (id: string) => request<Analyst>(`/v1/analysts/${id}/refresh`, {})
export const addPost = (id: string, text: string, url?: string) =>
  request<Analyst>(`/v1/analysts/${id}/calls`, { text, url })

/** An X post link in shared text: the handle and the link. */
export function readXShare(text: string) {
  const match = text.match(
    /https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d{6,20})/i,
  )
  return match ? { handle: match[1], url: `https://x.com/${match[1]}/status/${match[2]}` } : null
}

export const multiple = (value: number | null | undefined) => (value == null ? '–' : `${value.toFixed(2)}x`)
export const percent = (value: number | null | undefined, signed = false) =>
  value == null ? '–' : `${signed && value > 0 ? '+' : ''}${value.toFixed(value % 1 === 0 ? 0 : 1)}%`
export const rate = (value: number | null | undefined) => (value == null ? '–' : `${Math.round(value * 100)}%`)

/** Ranks analysts by how often their calls hit (the stated target, or 2x when no target), then by median peak. */
export function rank(analysts: Analyst[]) {
  return [...analysts].sort(
    (a, b) =>
      (b.stats.hitRate ?? -1) - (a.stats.hitRate ?? -1) ||
      (b.stats.medianPeakMultiple ?? 0) - (a.stats.medianPeakMultiple ?? 0) ||
      b.stats.calls - a.stats.calls,
  )
}
