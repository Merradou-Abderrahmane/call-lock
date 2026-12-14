import { useCallback, useState } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useFocusEffect, useRouter } from 'expo-router'
import { useIncomingShare } from 'expo-sharing'
import { DMSans_400Regular, DMSans_700Bold, useFonts } from '@expo-google-fonts/dm-sans'
import { addAnalyst, addPost, listAnalysts, multiple, rank, rate, readXShare, type Analyst, type Platform } from './api'
import Ionicons from '@expo/vector-icons/Ionicons'
import { Avatar, Button, CoinLogo, Header, Link, Stat, coingeckoUrl, useStyles } from './ui'
import { network } from '../call-lock/network'
import { useShade } from '@/features/shell/data-access/use-palette'

// Filled with public channels whose posts carry Solana token addresses.
const examples: { platform: Platform; handle: string }[] = []

const medals = ['#f5c76b', '#c0cad6', '#d9925b']

function describeError(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}

export function AnalystListScreen() {
  const styles = useStyles()
  const shade = useShade()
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
        <ActivityIndicator color={shade('#9ecaff')} />
      </View>
    )
  }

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
                  <View style={styles.row}>
                    <Ionicons
                      name={value === 'telegram' ? 'paper-plane' : 'logo-x'}
                      size={15}
                      color={platform === value ? shade('#b3d6ff') : shade('#bdc7d4')}
                    />
                    <Text style={[styles.chipText, platform === value && styles.activeText]}>
                      {value === 'telegram' ? 'Telegram channel' : 'X account'}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </View>
            <TextInput
              accessibilityLabel={platform === 'telegram' ? 'Telegram channel' : 'X handle'}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={platform === 'telegram' ? 't.me/channel or @channel' : '@handle'}
              placeholderTextColor={shade('#748190')}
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

          <View style={styles.row}>
            <Ionicons name="trophy" size={18} color={shade('#f5c76b')} />
            <Text style={styles.section}>Leaderboard</Text>
          </View>
          {loading ? <ActivityIndicator color={shade('#9ecaff')} /> : null}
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
                <View style={styles.rankBox}>
                  {index < 3 ? <Ionicons name="medal" size={18} color={medals[index]} /> : null}
                  <Text style={[styles.rank, index < 3 && { color: medals[index] }]}>#{index + 1}</Text>
                </View>
                <Avatar uri={analyst.avatarUrl} handle={analyst.handle} platform={analyst.platform} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.section} numberOfLines={1}>
                    {analyst.platform === 'telegram' ? `t.me/${analyst.handle}` : `@${analyst.handle}`}
                  </Text>
                  <Text style={styles.caption}>
                    {analyst.platform === 'telegram' ? 'Telegram' : 'X'} · {analyst.stats.calls} calls
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={shade('#6f7d8d')} />
              </View>
              {analyst.coins?.length ? (
                <View style={styles.row}>
                  {analyst.coins.map((coin) => (
                    <CoinLogo key={coin.symbol} uri={coin.image} symbol={coin.symbol} size={22} />
                  ))}
                  <Text style={styles.caption} numberOfLines={1}>
                    {analyst.coins.map((coin) => coin.symbol).join(' · ')}
                  </Text>
                </View>
              ) : null}
              <View style={styles.stats}>
                <Stat icon="flag" label="HIT RATE" value={rate(analyst.stats.hitRate)} />
                <Stat
                  icon="rocket"
                  accent="#c4b5fd"
                  label="MEDIAN PEAK"
                  value={multiple(analyst.stats.medianPeakMultiple)}
                />
                <Stat
                  icon="checkmark-done"
                  accent="#f5c76b"
                  label="RIGHT AT CLOSE"
                  value={rate(analyst.stats.winRate)}
                />
              </View>
            </Pressable>
          ))}

          <View style={styles.card}>
            <View style={styles.row}>
              <Ionicons name="lock-closed" size={18} color={shade('#9ecaff')} />
              <Text style={styles.section}>Are you the analyst?</Text>
            </View>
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
