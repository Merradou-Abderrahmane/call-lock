const apiUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '')

export type Terms = {
  mint: string
  entryLow: number
  entryHigh: number
  targets: number[]
  stop: number | null
  hours: number
}

export type Challenge = {
  id: string
  memo: string
  wallet: string
  terms: Terms
  expiresAt: number
  market: { mint: string; pool: string; name: string; side: 'base' | 'quote'; image?: string | null }
}

export type Published = Challenge & { signature: string; startsAt: number; endsAt: number }
export type Pending = { id: string; signature: string }
export type Point = { at: number; price: number }
export type Replay = {
  status: string
  series: Point[]
  events: (Point & { kind: 'entry' | 'target' | 'stop' | 'expiry' })[]
  asOf: number
}

export async function request<T>(path: string, body?: object): Promise<T> {
  if (!apiUrl) throw new Error('Set EXPO_PUBLIC_API_URL to connect to the Call Lock API.')
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 12_000)
  try {
    const response = await fetch(
      apiUrl + path,
      body
        ? {
            method: 'POST',
            body: JSON.stringify(body),
            headers: { 'content-type': 'application/json' },
            signal: controller.signal,
          }
        : { signal: controller.signal },
    )
    const data = await response.json()
    if (!response.ok) throw new Error(data.error ?? 'The Call Lock API could not complete this request.')
    return data as T
  } finally {
    clearTimeout(timeout)
  }
}

export const prepare = (terms: Terms, wallet: string) => request<Challenge>('/v1/challenges', { ...terms, wallet })
export const confirm = ({ id, signature }: Pending) =>
  request<Published | { status: 'pending' }>(`/v1/calls/${id}/confirm`, { signature })
export const getCall = (id: string) => request<Published>(`/v1/calls/${id}`)
export const getReplay = (id: string) => request<Replay>(`/v1/calls/${id}/replay`)

export function money(price: number) {
  if (!Number.isFinite(price)) return '$0'
  const size = Math.abs(price)
  if (size > 0 && size < 0.0000000001) return `$${price.toExponential(2)}`
  // Big prices drop cents, dollar prices keep two decimals, and small prices keep four significant digits.
  const options: Intl.NumberFormatOptions =
    size >= 1000
      ? { maximumFractionDigits: 0 }
      : size >= 1
        ? { minimumFractionDigits: 2, maximumFractionDigits: 2 }
        : { maximumSignificantDigits: 4 }
  return `$${price.toLocaleString('en-US', options)}`
}

/** Turns a picture path the API returns (like /v1/analysts/:id/avatar) into a full address. */
export function assetUrl(uri?: string | null) {
  if (!uri) return null
  if (uri.startsWith('/')) return apiUrl ? apiUrl + uri : null
  return uri
}

export function readSharedText(text: string) {
  const mint = text.match(/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/)?.[0] ?? ''
  const number = '\\$?([0-9]+(?:\\.[0-9]+)?(?:e[+-]?[0-9]+)?)'
  const entry = text.match(new RegExp(`\\bentry\\s*[:=]?\\s*${number}(?:\\s*[-–]\\s*${number})?`, 'i'))
  const targets = [...text.matchAll(new RegExp(`\\bTP[1-3]?\\s*[:=]?\\s*${number}`, 'gi'))]
  const stop = text.match(new RegExp(`\\b(?:SL|stop(?: loss)?)\\s*[:=]?\\s*${number}`, 'i'))
  return {
    mint,
    low: entry?.[1] ?? '',
    high: entry?.[2] ?? entry?.[1] ?? '',
    targets: targets.map((match) => match[1]).join(', '),
    stop: stop?.[1] ?? '',
  }
}
