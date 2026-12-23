import React, { useEffect, useMemo } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  SharedValue,
  useAnimatedProps,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Defs, Line, Polygon, RadialGradient, Stop, Text as SvgText, TSpan } from "react-native-svg";
import { rp } from "../../theme";
import { scoreTone } from "../../reportTheme";
import { useReduceMotion } from "./motion";

const AnimatedPolygon = Animated.createAnimatedComponent(Polygon);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export type RadarAxis = { label: string; value: number };

interface Props {
  axes: RadarAxis[];
  /** Total width and height of the square chart. */
  size: number;
  color: string;
  glow: string;
  /** Rendered in the middle of the chart (e.g. the overall score). */
  center?: React.ReactNode;
}

const LABEL_PAD = 62;
const LINE_H = 13;

/** Break a label into at most two short lines. */
const wrapLabel = (label: string, max = 13): string[] => {
  const words = label.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    if (line && (line + " " + w).length > max) {
      lines.push(line);
      line = w;
    } else {
      line = line ? line + " " + w : w;
    }
  }
  if (line) lines.push(line);
  if (lines.length > 2) {
    const rest = lines.slice(1).join(" ");
    return [lines[0], rest.length > max + 2 ? rest.slice(0, max) + "…" : rest];
  }
  return lines;
};

/** One vertex marker that travels outward with the polygon. */
function Dot({
  index,
  n,
  cx,
  cy,
  R,
  values,
  progress,
  color,
}: {
  index: number;
  n: number;
  cx: number;
  cy: number;
  R: number;
  values: SharedValue<number[]>;
  progress: SharedValue<number>;
  color: string;
}) {
  const props = useAnimatedProps(() => {
    const a = -Math.PI / 2 + (index * 2 * Math.PI) / n;
    const r = R * ((values.value[index] ?? 0) / 100) * progress.value;
    return { cx: cx + Math.cos(a) * r, cy: cy + Math.sin(a) * r };
  });
  return <AnimatedCircle animatedProps={props} r={4.5} fill="#FFFFFF" stroke={color} strokeWidth={2.5} />;
}

/**
 * Radar ("composition") chart of the score breakdown. The shape draws outward from the
 * centre when it appears. Needs at least 3 axes.
 */
export default function RadarChart({ axes, size, color, glow, center }: Props) {
  const reduce = useReduceMotion();
  const n = axes.length;
  const cx = size / 2;
  const cy = size / 2;
  const R = size / 2 - LABEL_PAD;

  const progress = useSharedValue(reduce ? 1 : 0);
  const values = useSharedValue<number[]>(axes.map((a) => Math.min(100, Math.max(0, a.value))));

  useEffect(() => {
    values.value = axes.map((a) => Math.min(100, Math.max(0, a.value)));
  }, [axes, values]);

  useEffect(() => {
    progress.value = reduce ? 1 : withDelay(250, withTiming(1, { duration: 950, easing: Easing.out(Easing.cubic) }));
  }, [reduce, progress]);

  const polyProps = useAnimatedProps(() => {
    let pts = "";
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      const r = R * ((values.value[i] ?? 0) / 100) * progress.value;
      pts += `${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)} `;
    }
    return { points: pts.trim() };
  });

  const rings = useMemo(
    () =>
      [0.25, 0.5, 0.75, 1].map((lvl) =>
        axes
          .map((_, i) => {
            const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
            return `${(cx + Math.cos(a) * R * lvl).toFixed(1)},${(cy + Math.sin(a) * R * lvl).toFixed(1)}`;
          })
          .join(" ")
      ),
    [axes, n, cx, cy, R]
  );

  const a11y = `Skill chart. ${axes.map((a) => `${a.label} ${Math.round(a.value)} percent`).join(", ")}.`;

  return (
    <View
      style={{ width: size, height: size, alignSelf: "center" }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={a11y}
    >
      <Svg width={size} height={size}>
        <Defs>
          <RadialGradient id="radarGlow" cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor={glow} stopOpacity={0.38} />
            <Stop offset="100%" stopColor={glow} stopOpacity={0} />
          </RadialGradient>
        </Defs>

        {/* soft glow behind the shape */}
        <Circle cx={cx} cy={cy} r={R * 1.05} fill="url(#radarGlow)" />

        {/* grid */}
        {rings.map((pts, i) => (
          <Polygon key={i} points={pts} fill="none" stroke={rp.color.divider} strokeWidth={1} />
        ))}
        {axes.map((_, i) => {
          const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
          return (
            <Line
              key={i}
              x1={cx}
              y1={cy}
              x2={cx + Math.cos(a) * R}
              y2={cy + Math.sin(a) * R}
              stroke={rp.color.divider}
              strokeWidth={1}
            />
          );
        })}

        {/* the score shape */}
        <AnimatedPolygon
          animatedProps={polyProps}
          fill={color}
          fillOpacity={0.22}
          stroke={color}
          strokeWidth={2.5}
          strokeLinejoin="round"
        />
        {axes.map((_, i) => (
          <Dot key={i} index={i} n={n} cx={cx} cy={cy} R={R} values={values} progress={progress} color={color} />
        ))}

        {/* axis labels: name (wrapped) + value */}
        {axes.map((ax, i) => {
          const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
          const cos = Math.cos(a);
          const sin = Math.sin(a);
          const lx = cx + cos * (R + 12);
          const ly = cy + sin * (R + 14);
          const anchor = cos > 0.3 ? "start" : cos < -0.3 ? "end" : "middle";
          const lines = wrapLabel(ax.label);
          const total = lines.length + 1; // + value line
          // Keep the whole label block outside the chart: shift up for top/side labels.
          const shift = sin < -0.5 ? -(total - 1) * LINE_H : sin > 0.5 ? 6 : -((total - 1) * LINE_H) / 2 + 4;
          return (
            <SvgText key={i} x={lx} y={ly + shift} textAnchor={anchor} fontSize={11} fill={rp.color.textSubtle}>
              {lines.map((ln, li) => (
                <TSpan key={li} x={lx} dy={li === 0 ? 0 : LINE_H}>
                  {ln}
                </TSpan>
              ))}
              <TSpan x={lx} dy={LINE_H} fontWeight="700" fill={scoreTone(ax.value).color}>
                {Math.round(ax.value)}%
              </TSpan>
            </SvgText>
          );
        })}
      </Svg>

      {center ? (
        <View
          pointerEvents="none"
          style={{ position: "absolute", left: 0, right: 0, top: cy - 30, height: 60, alignItems: "center", justifyContent: "center" }}
        >
          {center}
        </View>
      ) : null}
    </View>
  );
}
