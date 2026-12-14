import { useCallback, useState } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { DMSans_400Regular, DMSans_700Bold, useFonts } from '@expo-google-fonts/dm-sans'
import { money } from '../call-lock/api'
import {
  addPost,
  getAnalyst,
  listAnalysts,
  multiple,
  percent,
  rank,
  rate,
  readXShare,
  refreshAnalyst,
  type Analyst,
  type AnalystCall,
} from './api'
import Ionicons from '@expo/vector-icons/Ionicons'
import { Avatar, Button, CoinLogo, Header, Link, PeakChart, Pill, Stat, coingeckoUrl, useStyles } from './ui'
import { useShade } from '@/features/shell/data-access/use-palette'

const statusText: Record<AnalystCall['status'], string> = {
  pending: 'Waiting for market data',
  open: 'Window open',
  closed: 'Window closed',
  unresolved: 'CoinGecko has no market for this coin',
  no_data: 'No candles after the call',
}

/** A short label, icon and tone for where a call stands. */
function standing(call: AnalystCall) {
  const score = call.score
  if (call.status === 'pending') return { text: 'Waiting for data', icon: 'hourglass-outline', tone: 'muted' } as const
  if (call.status === 'unresolved' || call.status === 'no_data' || !score)
    return { text: 'No market data', icon: 'alert-circle-outline', tone: 'warn' } as const
  const hit = score.target ? score.target.hit : score.peakMultiple >= 2
  if (hit) return { text: score.target ? 'Target hit' : 'Hit 2x', icon: 'checkmark-circle', tone: 'good' } as const
  if (score.complete) return { text: 'Missed', icon: 'close-circle', tone: 'bad' } as const
  return { text: 'Window open', icon: 'time-outline', tone: 'info' } as const
}

function describeError(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}

function when(at: number) {
  return new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function name(analyst: Analyst) {
  return analyst.platform === 'telegram' ? `t.me/${analyst.handle}` : `@${analyst.handle}`
}

export function AnalystProfileScreen() {
  const styles = useStyles()
  const shade = useShade()
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const [fontReady, fontError] = useFonts({ DMSans_400Regular, DMSans_700Bold })
  const [analyst, setAnalyst] = useState<Analyst | null>(null)
  const [place, setPlace] = useState<{ at: number; of: number } | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [paste, setPaste] = useState('')
  const [open, setOpen] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!id) return
    try {
      setAnalyst(await getAnalyst(id))
      setError('')
      // The leaderboard position uses the same order as the leaderboard.
      const board = rank((await listAnalysts()).analysts)
      const at = board.findIndex((item) => item.id === id)
      setPlace(at >= 0 ? { at: at + 1, of: board.length } : null)
    } catch (failure) {
      setError(describeError(failure))
    }
  }, [id])

  useFocusEffect(
    useCallback(() => {
      void load()
    }, [load]),
  )

  async function work(label: string, task: () => Promise<Analyst>) {
    if (busy) return
    setBusy(label)
    setError('')
    try {
      setAnalyst(await task())
    } catch (failure) {
      setError(describeError(failure))
    } finally {
      setBusy('')
    }
  }

  function onPaste() {
    if (!analyst) return
    const link = readXShare(paste)
    void work('Logging the call…', async () => {
      const result = await addPost(analyst.id, paste, link?.url)
      setPaste('')
      return result
    })
  }

  function onShare() {
    if (!analyst) return
    const { stats } = analyst
    void Share.share({
      message:
        `${name(analyst)} on Call Lock: ${stats.scored} scored calls, ${rate(stats.hitRate)} hit their target ` +
        `(or 2x when no target was given). Data by CoinGecko API.`,
    }).catch(() => undefined)
  }

  if ((!fontReady && !fontError) || (!analyst && !error)) {
    return (
      <View style={[styles.safe, { justifyContent: 'center' }]}>
        <ActivityIndicator color={shade('#9ecaff')} />
      </View>
    )
  }

  const stats = analyst?.stats
  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl refreshing={false} onRefresh={() => void load()} tintColor={shade('#9ecaff')} />
          }
        >
          <Header badge={analyst?.platform === 'x' ? 'X' : 'TELEGRAM'} />
          <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.linkHit}>
            <Text style={styles.link}>‹ Leaderboard</Text>
          </Pressable>
          {analyst && stats ? (
            <>
              <View style={[styles.row, { gap: 14 }]}>
                <Avatar uri={analyst.avatarUrl} handle={analyst.handle} platform={analyst.platform} size={64} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.title, { fontSize: 26, lineHeight: 31 }]} numberOfLines={2}>
                    {name(analyst)}
                  </Text>
                  {place ? (
                    <View style={{ flexDirection: 'row', marginVertical: 4 }}>
                      <Pill
                        icon="trophy"
                        tone={place.at <= 3 ? 'warn' : 'muted'}
                        text={`Rank #${place.at} of ${place.of}`}
                      />
                    </View>
                  ) : null}
                  <Link href={analyst.url}>Open the source profile</Link>
                </View>
              </View>
              <View style={styles.stats}>
                <Stat icon="megaphone" accent="#a7cde9" label="CALLS" value={String(stats.calls)} />
                <Stat icon="flag" label="HIT RATE" value={rate(stats.hitRate)} />
                <Stat icon="rocket" accent="#c4b5fd" label="MEDIAN PEAK" value={multiple(stats.medianPeakMultiple)} />
                <Stat
                  icon="stats-chart"
                  accent="#f5c76b"
                  label="AVG AT CLOSE"
                  value={percent(stats.avgReturnPct, true)}
                  tone={stats.avgReturnPct == null ? undefined : stats.avgReturnPct >= 0 ? 'good' : 'bad'}
                />
              </View>
              <Text style={styles.caption}>
                Each call is priced at the first hourly close after the post, then followed for{' '}
                {analyst.windowHours / 24} days, or {(analyst.tickerWindowHours ?? analyst.windowHours) / 24} days for a
                coin called by ticker. A call with a price target hits when a close reaches it, in the direction it
                points; any other call hits at 2x. {stats.open} open, {stats.pending} waiting for data.
              </Text>
              <View style={styles.row}>
                {analyst.platform === 'telegram' ? (
                  <View style={{ flex: 1 }}>
                    <Button
                      secondary
                      text="Refresh calls"
                      disabled={!!busy}
                      onPress={() => void work('Reading the channel…', () => refreshAnalyst(analyst.id))}
                    />
                  </View>
                ) : null}
                <View style={{ flex: 1 }}>
                  <Button secondary text="Share score" disabled={stats.scored === 0} onPress={onShare} />
                </View>
              </View>

              {analyst.platform === 'x' ? (
                <View style={styles.card}>
                  <Text style={styles.section}>Log a post</Text>
                  <Text style={styles.body}>
                    Share a post from the X app to Call Lock, or paste its text with its link. The time comes from the
                    link, so a call can&apos;t be backdated.
                  </Text>
                  <TextInput
                    accessibilityLabel="Post text and link"
                    multiline
                    placeholder={`Text and link of a post by @${analyst.handle}`}
                    placeholderTextColor={shade('#748190')}
                    style={[styles.input, styles.multiline]}
                    value={paste}
                    onChangeText={setPaste}
                  />
                  <Button text="Log call" disabled={!!busy || !readXShare(paste)} onPress={onPaste} />
                </View>
              ) : null}
            </>
          ) : null}

          {busy ? <Text style={styles.progress}>{busy}</Text> : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}

          {analyst?.calls?.length === 0 ? (
            <Text style={styles.body}>
              No calls found yet. A call names a Solana token address, or one coin with a price target.
            </Text>
          ) : null}
          {analyst?.calls?.map((call) => {
            const score = call.score
            const expanded = open === call.id
            const state = standing(call)
            const symbol = (call.symbol ?? call.ticker ?? call.mint?.slice(0, 4) ?? '?').toUpperCase()
            return (
              <Pressable
                key={call.id}
                accessibilityRole="button"
                accessibilityState={{ expanded }}
                onPress={() => setOpen(expanded ? null : call.id)}
                style={styles.card}
              >
                <View style={styles.row}>
                  <CoinLogo uri={call.image} symbol={symbol} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.section} numberOfLines={1}>
                      {symbol}
                    </Text>
                    <Text style={styles.caption} numberOfLines={1}>
                      {call.pool ?? (call.mint ? `${call.mint.slice(0, 4)}…${call.mint.slice(-4)}` : 'Coin call')}
                    </Text>
                  </View>
                  <Text style={styles.caption}>{when(call.postedAt)}</Text>
                </View>
                <View style={[styles.row, { flexWrap: 'wrap', gap: 6 }]}>
                  <Pill text={state.text} icon={state.icon} tone={state.tone} />
                  {score?.target ? (
                    <Pill
                      text={score.target.direction === 'down' ? 'Calls it down' : 'Calls it up'}
                      icon={score.target.direction === 'down' ? 'trending-down' : 'trending-up'}
                      tone={score.target.direction === 'down' ? 'bad' : 'good'}
                    />
                  ) : null}
                  <Pill
                    text={call.mint ? 'Token address' : 'Ticker'}
                    icon={call.mint ? 'link' : 'pricetag'}
                    tone="muted"
                  />
                </View>
                {score?.target ? (
                  <View style={styles.stats}>
                    <Stat
                      label={score.target.direction === 'down' ? 'TARGET ↓' : 'TARGET ↑'}
                      value={money(score.target.price)}
                    />
                    <Stat
                      label={score.target.hit ? 'HIT AFTER' : 'OF TARGET'}
                      value={
                        score.target.hit ? `${score.target.hoursToHit}h` : `${Math.round(score.target.progressPct)}%`
                      }
                      tone={score.target.hit ? 'good' : score.complete ? 'bad' : undefined}
                    />
                    <Stat
                      label={score.complete ? `AT ${(score.windowHours ?? analyst.windowHours) / 24}D` : 'NOW'}
                      value={percent(score.outcomePct, true)}
                      tone={(score.outcomePct ?? 0) >= 0 ? 'good' : 'bad'}
                    />
                  </View>
                ) : score ? (
                  <View style={styles.stats}>
                    <Stat
                      label="PEAK"
                      value={multiple(score.peakMultiple)}
                      tone={score.peakMultiple >= 2 ? 'good' : undefined}
                    />
                    <Stat
                      label={score.complete ? `AT ${(score.windowHours ?? analyst.windowHours) / 24}D` : 'NOW'}
                      value={percent(score.returnPct, true)}
                      tone={score.returnPct >= 0 ? 'good' : 'bad'}
                    />
                    <Stat
                      label="WORST"
                      value={percent(score.drawdownPct)}
                      tone={score.drawdownPct <= -50 ? 'bad' : undefined}
                    />
                  </View>
                ) : (
                  <Text style={styles.caption}>{statusText[call.status]}</Text>
                )}
                <View style={[styles.row, { justifyContent: 'center' }]}>
                  <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={shade('#6f7d8d')} />
                  <Text style={styles.caption}>{expanded ? 'Hide details' : 'Chart and post'}</Text>
                </View>
                {expanded ? (
                  <View style={{ gap: 8 }}>
                    {score ? (
                      <>
                        <PeakChart series={score.series} callPrice={score.callPrice} />
                        <Text style={styles.body}>
                          {score.target
                            ? `Called at ${money(score.callPrice)}, aiming ${score.target.direction} to ${money(score.target.price)}. ` +
                              (score.target.hit
                                ? `A close reached it after ${score.target.hoursToHit}h.`
                                : `It got ${Math.round(score.target.progressPct)}% of the way.`)
                            : `Called at ${money(score.callPrice)}, peaked at ${money(score.peak)} after ${score.hoursToPeak}h.`}{' '}
                          {statusText[call.status]}.
                        </Text>
                        {score.plan ? (
                          <Text style={styles.body}>Stated plan: {score.plan.status.replace('_', ' ')}</Text>
                        ) : null}
                      </>
                    ) : null}
                    <Text style={styles.caption} numberOfLines={6}>
                      {call.text}
                    </Text>
                    {call.mint ? (
                      <Text selectable style={styles.caption}>
                        {call.mint}
                      </Text>
                    ) : null}
                    <Link href={call.sourceUrl}>Open the original post</Link>
                  </View>
                ) : null}
              </Pressable>
            )
          })}
          <Link href={coingeckoUrl}>Data by CoinGecko API</Link>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}
