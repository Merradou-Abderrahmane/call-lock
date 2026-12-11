import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg'
import { selectionAsync } from 'expo-haptics'
import { money, type Replay, type Terms } from './api'
import { themed, useShade, useThemed } from '@/features/shell/data-access/use-palette'

export function ReplayChart({ replay, terms }: { replay: Replay; terms: Terms }) {
  const styles = useThemed(pickStyles)
  const shade = useShade()
  const [cursor, setCursor] = useState<number | null>(null)
  const [layoutWidth, setLayoutWidth] = useState(0)
  const points = replay.series
  if (points.length === 0) return <Text style={styles.caption}>Waiting for complete market candles.</Text>
  const selected = Math.min(cursor ?? points.length - 1, points.length - 1)
  const point = points[selected]
  const width = 320,
    height = 140
  const levels = [terms.entryLow, ...terms.targets, ...(terms.stop === null ? [] : [terms.stop])]
  const prices = [...points.map((item) => item.price), ...levels]
  const floor = Math.min(...prices)
  const range = Math.max(...prices) - floor || floor * 0.04
  const x = (i: number) => 12 + ((width - 24) * i) / Math.max(1, points.length - 1)
  const y = (price: number) => height - 12 - ((price - floor) / range) * (height - 24)
  const path = points.map((item, index) => `${index === 0 ? 'M' : 'L'}${x(index)} ${y(item.price)}`).join(' ')
  const event = replay.events.filter((item) => item.at <= point.at).at(-1)
  function move(index: number) {
    if (index === selected || index < 0 || index >= points.length) return
    setCursor(index)
    void selectionAsync().catch(() => undefined)
  }
  function scrub(offset: number) {
    if (layoutWidth === 0) return
    const coordinate = (offset / layoutWidth) * width
    move(Math.max(0, Math.min(points.length - 1, Math.round(((coordinate - 12) / (width - 24)) * (points.length - 1)))))
  }
  const selectedEvent = event
    ? { entry: 'Entry observed', target: 'Target observed', stop: 'Stop observed', expiry: 'Expiry marked' }[event.kind]
    : 'Waiting for entry'
  return (
    <View>
      <Text style={styles.amount}>{money(point.price)}</Text>
      <Text style={styles.caption}>
        {selectedEvent} · {new Date(point.at).toLocaleString()}
      </Text>
      <View
        style={styles.chart}
        onLayout={(event) => setLayoutWidth(event.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={(event) => scrub(event.nativeEvent.locationX)}
        onResponderMove={(event) => scrub(event.nativeEvent.locationX)}
      >
        <View pointerEvents="none">
          <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
            {levels.map((level, index) => (
              <Line
                key={index}
                x1="0"
                x2={width}
                y1={y(level)}
                y2={y(level)}
                stroke={level === terms.stop ? shade('#ff938e') : shade('#547287')}
                strokeDasharray="4 6"
              />
            ))}
            <Path d={path} fill="none" stroke={shade('#9ecaff')} strokeWidth="2.5" />
            <Rect
              x={x(selected)}
              y={0}
              width={width - x(selected)}
              height={height}
              fill={shade('#131920')}
              opacity={0.76}
            />
            <Line x1={x(selected)} x2={x(selected)} y1={0} y2={height} stroke={shade('#9ecaff')} opacity={0.55} />
            <Circle cx={x(selected)} cy={y(point.price)} r={4.5} fill={shade('#b9f3bc')} />
          </Svg>
        </View>
      </View>
      <View style={styles.controls}>
        <Pressable
          accessibilityRole="button"
          disabled={selected === 0}
          onPress={() => move(selected - 1)}
          style={[styles.control, selected === 0 && styles.disabled]}
        >
          <Text style={styles.button}>Earlier</Text>
        </Pressable>
        <Text style={styles.caption}>
          {selected + 1} of {points.length} closes
        </Text>
        <Pressable
          accessibilityRole="button"
          disabled={selected === points.length - 1}
          onPress={() => move(selected + 1)}
          style={[styles.control, selected === points.length - 1 && styles.disabled]}
        >
          <Text style={styles.button}>Later</Text>
        </Pressable>
      </View>
    </View>
  )
}

const pickStyles = themed((c) =>
  StyleSheet.create({
    amount: { color: c('#edf3fb'), fontFamily: 'DMSans_700Bold', fontSize: 37, fontVariant: ['tabular-nums'] },
    caption: { color: c('#aebbc9'), fontFamily: 'DMSans_400Regular', fontSize: 13 },
    chart: { borderRadius: 20, overflow: 'hidden', backgroundColor: c('#131920'), marginVertical: 16 },
    controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
    control: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 10 },
    disabled: { opacity: 0.42 },
    button: { color: c('#9ecaff'), fontFamily: 'DMSans_700Bold', fontSize: 14 },
  }),
)
