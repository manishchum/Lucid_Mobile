import React, { useEffect, useState } from "react";
import { AccessibilityInfo, LayoutChangeEvent, StyleProp, View, ViewStyle } from "react-native";
import Animated, {
  useAnimatedProps,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

/**
 * AI Voice Wave: three layered, glowing sine waves for a voice assistant.
 *   idle      calm, almost flat line
 *   listening lively, gently varying ripple
 *   thinking  slow swell
 *   speaking  syllable-like bursts
 *
 * Drawn with react-native-svg and driven on the UI thread by Reanimated, so it never
 * touches React state per frame. Honors the system "Reduce Motion" setting (the wave
 * freezes at a calm, state-appropriate shape).
 */
export type AiVoiceWaveState = "idle" | "listening" | "thinking" | "speaking";

export const DEFAULT_WAVE_COLORS = ["#A3E635", "#22D3EE", "#A78BFA"];

interface Props {
  state: AiVoiceWaveState;
  /** Up to three colors, one per wave layer. */
  colors?: string[];
  /** Wave height in dp. */
  height?: number;
  style?: StyleProp<ViewStyle>;
}

const AnimatedPath = Animated.createAnimatedComponent(Path);

const POINTS = 56;
const TWO_PI = Math.PI * 2;
const MODE: Record<AiVoiceWaveState, number> = { idle: 0, listening: 1, thinking: 2, speaking: 3 };

// Per-layer shape: spatial frequency, travel direction/speed multiplier, phase offset, weight.
const LAYERS = [
  { freq: 1.6, dir: 1.0, offset: 0.0, weight: 1.0 },
  { freq: 2.3, dir: -0.8, offset: 1.9, weight: 0.78 },
  { freq: 3.1, dir: 1.3, offset: 3.7, weight: 0.55 },
] as const;

/** Builds one wave path. Runs on the UI thread. */
function buildPath(
  width: number,
  height: number,
  level: number,
  phase: number,
  freq: number,
  dir: number,
  offset: number,
  weight: number
): string {
  "worklet";
  const mid = height / 2;
  const amp = level * weight * height * 0.42;
  let d = "";
  for (let i = 0; i <= POINTS; i++) {
    const u = i / POINTS;
    // Tails taper to a flat line at both edges.
    const taper = Math.pow(Math.sin(Math.PI * u), 1.6);
    const y = mid + amp * taper * Math.sin(u * TWO_PI * freq + phase * dir + offset);
    d += (i === 0 ? "M" : "L") + (u * width).toFixed(1) + " " + y.toFixed(1);
  }
  return d;
}

export default function AiVoiceWave({
  state,
  colors = DEFAULT_WAVE_COLORS,
  height = 112,
  style,
}: Props) {
  const [width, setWidth] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => mounted && setReduceMotion(v))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  const mode = useSharedValue(MODE[state]);
  const still = useSharedValue(reduceMotion ? 1 : 0);
  const widthSv = useSharedValue(0);
  const clock = useSharedValue(0); // seconds, drives the envelopes
  const phase = useSharedValue(0); // radians, drives wave travel
  const level = useSharedValue(0.05); // smoothed amplitude, 0..1

  useEffect(() => {
    mode.value = MODE[state];
  }, [state, mode]);
  useEffect(() => {
    still.value = reduceMotion ? 1 : 0;
  }, [reduceMotion, still]);
  useEffect(() => {
    widthSv.value = width;
  }, [width, widthSv]);

  useFrameCallback((info) => {
    "worklet";
    const dt = Math.min(0.05, (info.timeSincePreviousFrame ?? 16) / 1000);
    const m = mode.value;
    const frozen = still.value === 1;

    if (!frozen) clock.value += dt;
    const t = clock.value;

    let target: number;
    let speed: number;
    if (m === 1) {
      // listening: lively, slowly varying
      target = 0.34 + 0.16 * Math.sin(t * 2.1) * Math.sin(t * 0.7 + 1.3);
      speed = 1.6;
    } else if (m === 2) {
      // thinking: slow swell
      target = 0.3 + 0.22 * (0.5 + 0.5 * Math.sin(t * 1.1));
      speed = 0.55;
    } else if (m === 3) {
      // speaking: syllable bursts
      const syllable = Math.abs(Math.sin(t * 6.2)) * (0.55 + 0.45 * Math.abs(Math.sin(t * 2.3 + 0.8)));
      target = 0.14 + 0.78 * syllable;
      speed = 2.4;
    } else {
      // idle: calm line
      target = 0.035;
      speed = 0.35;
    }
    if (frozen) {
      target = m === 0 ? 0.035 : 0.26;
      speed = 0;
    }

    // Ease toward the target so state changes glide instead of snapping.
    const k = Math.min(1, dt / (m === 3 ? 0.06 : 0.16));
    level.value += (target - level.value) * k;
    phase.value += dt * speed;
  });

  const d0 = useDerivedValue(() =>
    buildPath(widthSv.value, height, level.value, phase.value, LAYERS[0].freq, LAYERS[0].dir, LAYERS[0].offset, LAYERS[0].weight)
  );
  const d1 = useDerivedValue(() =>
    buildPath(widthSv.value, height, level.value, phase.value, LAYERS[1].freq, LAYERS[1].dir, LAYERS[1].offset, LAYERS[1].weight)
  );
  const d2 = useDerivedValue(() =>
    buildPath(widthSv.value, height, level.value, phase.value, LAYERS[2].freq, LAYERS[2].dir, LAYERS[2].offset, LAYERS[2].weight)
  );

  const p0 = useAnimatedProps(() => ({ d: d0.value }));
  const p1 = useAnimatedProps(() => ({ d: d1.value }));
  const p2 = useAnimatedProps(() => ({ d: d2.value }));

  const c = [
    colors[0] ?? DEFAULT_WAVE_COLORS[0],
    colors[1] ?? colors[0] ?? DEFAULT_WAVE_COLORS[1],
    colors[2] ?? colors[1] ?? DEFAULT_WAVE_COLORS[2],
  ];

  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));

  const label =
    state === "speaking"
      ? "AI is speaking"
      : state === "thinking"
      ? "AI is thinking"
      : state === "listening"
      ? "AI is listening"
      : "AI is idle";

  return (
    <View
      onLayout={onLayout}
      style={[{ height, width: "100%" }, style]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
    >
      {width > 0 ? (
        <Svg width={width} height={height}>
          {/* Soft glow underlays, then crisp lines on top. */}
          <AnimatedPath animatedProps={p0} stroke={c[0]} strokeWidth={7} strokeOpacity={0.18} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <AnimatedPath animatedProps={p1} stroke={c[1]} strokeWidth={7} strokeOpacity={0.18} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <AnimatedPath animatedProps={p2} stroke={c[2]} strokeWidth={7} strokeOpacity={0.18} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <AnimatedPath animatedProps={p0} stroke={c[0]} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <AnimatedPath animatedProps={p1} stroke={c[1]} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <AnimatedPath animatedProps={p2} stroke={c[2]} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      ) : null}
    </View>
  );
}
