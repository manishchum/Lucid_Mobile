import React, { useEffect, useMemo } from "react";
import Animated, { Easing, useAnimatedProps, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from "react-native-svg";
import { useReduceMotion } from "./motion";

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** Score trend line (values are 0-100, oldest first). The line draws itself in. */
export default function Sparkline({
  values,
  width,
  height,
  color,
}: {
  values: number[];
  width: number;
  height: number;
  color: string;
}) {
  const reduce = useReduceMotion();
  const progress = useSharedValue(reduce ? 1 : 0);

  useEffect(() => {
    progress.value = reduce ? 1 : withDelay(300, withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) }));
  }, [reduce, progress, values.length]);

  const { d, area, length, last } = useMemo(() => {
    const pad = 6;
    const n = values.length;
    const pts = values.map((v, i) => ({
      x: pad + (n === 1 ? 0 : (i * (width - pad * 2)) / (n - 1)),
      y: pad + (1 - Math.min(100, Math.max(0, v)) / 100) * (height - pad * 2),
    }));
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    const line = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
    return {
      d: line,
      area: `${line} L${pts[pts.length - 1].x.toFixed(1)} ${height} L${pts[0].x.toFixed(1)} ${height} Z`,
      length: Math.max(1, len),
      last: pts[pts.length - 1],
    };
  }, [values, width, height]);

  const lineProps = useAnimatedProps(() => ({ strokeDashoffset: length * (1 - progress.value) }));
  const dotProps = useAnimatedProps(() => ({ opacity: progress.value, r: 2 + 2.5 * progress.value }));

  if (values.length < 2) return null;

  return (
    <Svg width={width} height={height}>
      <Defs>
        <LinearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0%" stopColor={color} stopOpacity={0.18} />
          <Stop offset="100%" stopColor={color} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Path d={area} fill="url(#sparkFill)" />
      <AnimatedPath
        animatedProps={lineProps}
        d={d}
        stroke={color}
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={`${length} ${length}`}
        fill="none"
      />
      <AnimatedCircle animatedProps={dotProps} cx={last.x} cy={last.y} fill="#FFFFFF" stroke={color} strokeWidth={2} />
    </Svg>
  );
}
