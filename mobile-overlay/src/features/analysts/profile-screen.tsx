import { useCallback, useState } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StatusBar,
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
  multiple,
  percent,
  rate,
  readXShare,
  refreshAnalyst,
  type Analyst,
  type AnalystCall,
} from './api'
import { Button, Header, Link, PeakChart, Stat, coingeckoUrl, styles } from './ui'

const statusText: Record<AnalystCall['status'], string> = {
  pending: 'Waiting for market data',
  open: 'Window open',
  closed: 'Window closed',
  unresolved: 'CoinGecko has no market for this coin',
  no_data: 'No candles after the call',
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
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const [fontReady, fontError] = useFonts({ DMSans_400Regular, DMSans_700Bold })
  const [analyst, setAnalyst] = useState<Analyst | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [paste, setPaste] = useState('')
  const [open, setOpen] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!id) return
    try {
      setAnalyst(await getAnalyst(id))
      setError('')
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
        <ActivityIndicator color="#9ecaff" />
      </View>
    )
  }

  const stats = analyst?.stats
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} tintColor="#9ecaff" />}
        >
          <Header badge={analyst?.platform === 'x' ? 'X' : 'TELEGRAM'} />
          <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.linkHit}>
            <Text style={styles.link}>‹ Leaderboard</Text>
          </Pressable>
          {analyst && stats ? (
            <>
              <Text style={styles.title} numberOfLines={2}>
                {name(analyst)}
              </Text>
              <Link href={analyst.url}>Open the source profile</Link>
              <View style={styles.stats}>
                <Stat label="CALLS" value={String(stats.calls)} />
                <Stat label="HIT RATE" value={rate(stats.hitRate)} />
                <Stat label="MEDIAN PEAK" value={multiple(stats.medianPeakMultiple)} />
                <Stat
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
                      text="Check for new calls"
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
                    placeholderTextColor="#748190"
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
            return (
              <Pressable
                key={call.id}
                accessibilityRole="button"
                accessibilityState={{ expanded }}
                onPress={() => setOpen(expanded ? null : call.id)}
                style={styles.card}
              >
                <View style={styles.row}>
                  <Text style={[styles.section, { flex: 1 }]} numberOfLines={1}>
                    {call.pool ?? call.ticker ?? `${call.mint?.slice(0, 4)}…${call.mint?.slice(-4)}`}
                  </Text>
                  <Text style={styles.caption}>{when(call.postedAt)}</Text>
                </View>
                {score?.target ? (
                  <View style={styles.stats}>
                    <Stat
                      label={score.target.direction === 'down' ? 'TARGET ↓' : 'TARGET ↑'}
                      value={money(score.target.price)}
                    />
                    <Stat
                      label="HIT"
                      value={
                        score.target.hit
                          ? `Yes, ${score.target.hoursToHit}h`
                          : `${Math.round(score.target.progressPct)}% of the way`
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
