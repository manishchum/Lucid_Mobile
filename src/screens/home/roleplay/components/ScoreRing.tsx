import React, { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { Easing, useAnimatedProps, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import Svg, { Circle } from "react-native-svg";
import { rp } from "../theme";
import { PASS_MARK, scoreTone } from "../reportTheme";
import { CountUp, useReduceMotion } from "./report/motion";

export { PASS_MARK };
export const scoreColor = (score: number) => scoreTone(score).color;

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/**
 * Circular score ring. The ring sweeps in and the number counts up. The number is always
 * printed; colour (green / indigo / amber / red by score) is secondary.
 */
export default function ScoreRing({
  score,
  size = 136,
  strokeWidth = 10,
}: {
  score: number;
  size?: number;
  strokeWidth?: number;
}) {
  const reduce = useReduceMotion();
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const value = Math.min(Math.max(Math.round(score || 0), 0), 100);
  const tone = scoreTone(value);

  const progress = useSharedValue(reduce ? value / 100 : 0);
  useEffect(() => {
    progress.value = reduce
      ? value / 100
      : withDelay(150, withTiming(value / 100, { duration: 1000, easing: Easing.out(Easing.cubic) }));
  }, [value, reduce, progress]);

  const arc = useAnimatedProps(() => ({ strokeDashoffset: circumference * (1 - progress.value) }));

  return (
    <View
      style={{ width: size, height: size, justifyContent: "center", alignItems: "center" }}
      accessible
      accessibilityLabel={`Overall score ${value} out of 100`}
    >
      <Svg width={size} height={size} style={{ transform: [{ rotate: "-90deg" }] }}>
        <Circle cx={size / 2} cy={size / 2} r={radius} stroke={rp.color.surfaceAlt} strokeWidth={strokeWidth} fill="none" />
        <AnimatedCircle
          animatedProps={arc}
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={tone.color}
          strokeWidth={strokeWidth}
          strokeDasharray={`${circumference} ${circumference}`}
          strokeLinecap="round"
          fill="none"
        />
      </Svg>
      <View style={styles.center} pointerEvents="none">
        <CountUp value={value} delay={150} duration={1000} style={[styles.value, { color: tone.color }]} />
        <Text style={styles.outOf}>out of 100</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { position: "absolute", alignItems: "center" },
  value: { fontSize: 44, lineHeight: 50, fontWeight: "800", fontVariant: ["tabular-nums"] },
  outOf: { fontSize: 12, color: rp.color.textSubtle, fontWeight: "600" },
});
