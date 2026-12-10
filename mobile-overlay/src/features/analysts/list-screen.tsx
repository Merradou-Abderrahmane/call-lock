import { useCallback, useState } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useFocusEffect, useRouter } from 'expo-router'
import { useIncomingShare } from 'expo-sharing'
import { DMSans_400Regular, DMSans_700Bold, useFonts } from '@expo-google-fonts/dm-sans'
import { addAnalyst, addPost, listAnalysts, multiple, rank, rate, readXShare, type Analyst, type Platform } from './api'
import { Button, Header, Link, Stat, coingeckoUrl, styles } from './ui'
import { network } from '../call-lock/network'

// Filled with public channels whose posts carry Solana token addresses.
const examples: { platform: Platform; handle: string }[] = []

function describeError(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}

export function AnalystListScreen() {
  const router = useRouter()
  const [fontReady, fontError] = useFonts({ DMSans_400Regular, DMSans_700Bold })
  const { sharedPayloads, clearSharedPayloads } = useIncomingShare()
  const [platform, setPlatform] = useState<Platform>('telegram')
  const [handle, setHandle] = useState('')
  const [analysts, setAnalysts] = useState<Analyst[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [handledShare, setHandledShare] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setAnalysts(rank((await listAnalysts()).analysts))
      setError('')
    } catch (failure) {
      setError(describeError(failure))
    } finally {
      setLoading(false)
    }
  }, [])

  useFocusEffect(
    useCallback(() => {
      void load()
    }, [load]),
  )

  // A shared X post is logged on its author's profile. Any other share goes to Lock a call.
  const shared = sharedPayloads.find((payload) => !payload.shareType || payload.shareType !== 'image')?.value
  if (shared && shared !== handledShare && !busy) {
    setHandledShare(shared)
    const post = readXShare(shared)
    if (post) {
      setBusy(`Logging @${post.handle}'s call…`)
      clearSharedPayloads()
      void (async () => {
        try {
          const analyst = await addAnalyst('x', post.handle)
          await addPost(analyst.id, shared, post.url)
          router.push({ pathname: '/analysts/[id]', params: { id: analyst.id } })
        } catch (failure) {
          setError(describeError(failure))
        } finally {
          setBusy('')
        }
      })()
    } else {
      router.replace('/call-lock')
    }
  }

  async function onAdd(input = { platform, handle }) {
    if (busy) return
    setBusy(input.platform === 'telegram' ? 'Reading the channel and scoring calls…' : 'Adding profile…')
    setError('')
    try {
      const analyst = await addAnalyst(input.platform, input.handle)
      setHandle('')
      router.push({ pathname: '/analysts/[id]', params: { id: analyst.id } })
    } catch (failure) {
      setError(describeError(failure))
    } finally {
      setBusy('')
    }
  }

  if (!fontReady && !fontError) {
    return (
      <View style={[styles.safe, { justifyContent: 'center' }]}>
        <ActivityIndicator color="#9ecaff" />
      </View>
    )
  }

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} tintColor="#9ecaff" />}
        >
          <Header badge={network.name.toUpperCase()} />
          <Text style={styles.title}>Who actually calls it right?</Text>
          <Text style={styles.body}>
            Add a Telegram channel or an X account. Call Lock logs each token call and scores it against the market.
          </Text>

          <View style={styles.card}>
            <View style={styles.row}>
              {(['telegram', 'x'] as const).map((value) => (
                <Pressable
                  key={value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: platform === value }}
                  onPress={() => setPlatform(value)}
                  style={[styles.chip, platform === value && styles.activeChip]}
                >
                  <Text style={[styles.chipText, platform === value && styles.activeText]}>
                    {value === 'telegram' ? 'Telegram channel' : 'X account'}
                  </Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              accessibilityLabel={platform === 'telegram' ? 'Telegram channel' : 'X handle'}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={platform === 'telegram' ? 't.me/channel or @channel' : '@handle'}
              placeholderTextColor="#748190"
              style={styles.input}
              value={handle}
              onChangeText={setHandle}
              onSubmitEditing={() => void onAdd()}
            />
            <Text style={styles.caption}>
              {platform === 'telegram'
                ? 'Public channels are read from their web preview, so past calls show up right away.'
                : 'For X, share a post to Call Lock from the X app, or paste it on the profile.'}
            </Text>
            <Button text="Add analyst" disabled={!!busy || handle.trim().length < 2} onPress={() => void onAdd()} />
          </View>

          {busy ? <Text style={styles.progress}>{busy}</Text> : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}

          <Text style={styles.section}>Leaderboard</Text>
          {loading ? <ActivityIndicator color="#9ecaff" /> : null}
          {!loading && analysts.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.body}>No analysts yet. Try a public channel to see how scoring works.</Text>
              {examples.map((example) => (
                <Button
                  key={example.handle}
                  secondary
                  text={`Try t.me/${example.handle}`}
                  disabled={!!busy}
                  onPress={() => void onAdd(example)}
                />
              ))}
            </View>
          ) : null}
          {analysts.map((analyst, index) => (
            <Pressable
              key={analyst.id}
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/analysts/[id]', params: { id: analyst.id } })}
              style={({ pressed }) => [styles.card, pressed && styles.quiet]}
            >
              <View style={styles.row}>
                <Text style={styles.rank}>{index + 1}</Text>
                <Text style={[styles.section, { flex: 1 }]} numberOfLines={1}>
                  {analyst.platform === 'telegram' ? `t.me/${analyst.handle}` : `@${analyst.handle}`}
                </Text>
                <Text style={styles.caption}>{analyst.stats.calls} calls</Text>
              </View>
              <View style={styles.stats}>
                <Stat label="HIT RATE" value={rate(analyst.stats.hitRate)} />
                <Stat label="MEDIAN PEAK" value={multiple(analyst.stats.medianPeakMultiple)} />
                <Stat label="RIGHT AT CLOSE" value={rate(analyst.stats.winRate)} />
              </View>
            </Pressable>
          ))}

          <View style={styles.card}>
            <Text style={styles.section}>Are you the analyst?</Text>
            <Text style={styles.body}>
              Lock your own call on Solana before the move: your wallet signs it, so nobody can edit the time later.
            </Text>
            <Button secondary text="Lock a call with my wallet" onPress={() => router.push('/call-lock')} />
          </View>
          <Link href={coingeckoUrl}>Data by CoinGecko API</Link>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}
