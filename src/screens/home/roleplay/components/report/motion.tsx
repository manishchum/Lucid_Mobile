import React, { useEffect, useState } from "react";
import { AccessibilityInfo, LayoutChangeEvent, Pressable, StyleProp, Text, TextStyle, View, ViewStyle, PressableProps } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import Animated, {
  Easing,
  FadeInDown,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { tapLight } from "../../reportHaptics";

/** Follows the system "Reduce Motion" setting. */
export const useReduceMotion = () => {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => mounted && setReduce(v))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);
  return reduce;
};

/** Fades and lifts a section in, staggered by its position on the screen. */
export function Reveal({
  index = 0,
  children,
  style,
  onLayout,
}: {
  index?: number;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onLayout?: (e: LayoutChangeEvent) => void;
}) {
  return (
    <Animated.View
      entering={FadeInDown.delay(Math.min(index, 8) * 70)
        .duration(380)
        .reduceMotion(ReduceMotion.System)}
      style={style}
      onLayout={onLayout}
    >
      {children}
    </Animated.View>
  );
}

/** A pressable that shrinks slightly under the finger and springs back, with a light haptic tap. */
export function PressableScale({
  children,
  style,
  containerStyle,
  scaleTo = 0.98,
  haptic = true,
  onPress,
  ...rest
}: PressableProps & {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  scaleTo?: number;
  haptic?: boolean;
}) {
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Pressable
      {...rest}
      style={containerStyle}
      onPressIn={() => {
        scale.value = withTiming(scaleTo, { duration: 90 });
      }}
      onPressOut={() => {
        scale.value = withSpring(1, { damping: 14, stiffness: 260 });
      }}
      onPress={(e) => {
        if (haptic) tapLight();
        onPress?.(e);
      }}
    >
      <Animated.View style={[style, animated]}>{children}</Animated.View>
    </Pressable>
  );
}

/** A chevron that rotates when its section opens. */
export function Chevron({ open, size = 20, color }: { open: boolean; size?: number; color: string }) {
  const reduce = useReduceMotion();
  const p = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    p.value = reduce ? (open ? 1 : 0) : withTiming(open ? 1 : 0, { duration: 240, easing: Easing.out(Easing.cubic) });
  }, [open, reduce, p]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${p.value * 180}deg` }] }));
  return (
    <Animated.View style={style}>
      <MaterialCommunityIcons name="chevron-down" size={size} color={color} />
    </Animated.View>
  );
}

/** Smoothly animates its height open/closed. Content stays mounted so its height can be measured. */
export function Accordion({ open, children }: { open: boolean; children: React.ReactNode }) {
  const reduce = useReduceMotion();
  const progress = useSharedValue(open ? 1 : 0);
  const contentHeight = useSharedValue(0);

  useEffect(() => {
    progress.value = reduce ? (open ? 1 : 0) : withTiming(open ? 1 : 0, { duration: 280, easing: Easing.out(Easing.cubic) });
  }, [open, reduce, progress]);

  const style = useAnimatedStyle(() => ({
    height: contentHeight.value * progress.value,
    opacity: progress.value,
  }));

  return (
    <Animated.View
      style={[{ overflow: "hidden" }, style]}
      importantForAccessibility={open ? "auto" : "no-hide-descendants"}
      accessibilityElementsHidden={!open}
    >
      {/* Absolutely positioned so it can be measured at its natural height while the parent is 0. */}
      <View
        style={{ position: "absolute", left: 0, right: 0, top: 0 }}
        onLayout={(e) => {
          contentHeight.value = e.nativeEvent.layout.height;
        }}
      >
        {children}
      </View>
    </Animated.View>
  );
}

/** A horizontal bar that fills to `percent`. */
export function AnimatedBar({
  percent,
  color,
  trackColor,
  height = 8,
  delay = 0,
}: {
  percent: number;
  color: string;
  trackColor: string;
  height?: number;
  delay?: number;
}) {
  const reduce = useReduceMotion();
  const target = Math.min(1, Math.max(0, percent / 100));
  const p = useSharedValue(reduce ? target : 0);
  useEffect(() => {
    p.value = reduce ? target : withDelay(delay, withTiming(target, { duration: 800, easing: Easing.out(Easing.cubic) }));
  }, [target, reduce, delay, p]);
  const fill = useAnimatedStyle(() => ({ width: `${p.value * 100}%` }));
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: trackColor, overflow: "hidden" }}>
      <Animated.View style={[{ height, borderRadius: height / 2, backgroundColor: color }, fill]} />
    </View>
  );
}

/** Counts up to `value` (integers or one decimal). Static when Reduce Motion is on. */
export function CountUp({
  value,
  style,
  suffix = "",
  duration = 900,
  delay = 0,
  decimals = 0,
}: {
  value: number;
  style?: StyleProp<TextStyle>;
  suffix?: string;
  duration?: number;
  delay?: number;
  decimals?: number;
}) {
  const reduce = useReduceMotion();
  const [shown, setShown] = useState(reduce ? value : 0);

  useEffect(() => {
    if (reduce) {
      setShown(value);
      return;
    }
    let raf = 0;
    const start = Date.now() + delay;
    const tick = () => {
      const t = Math.min(1, Math.max(0, (Date.now() - start) / duration));
      const eased = 1 - Math.pow(1 - t, 3);
      const f = Math.pow(10, decimals);
      setShown(Math.round(value * eased * f) / f);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, reduce, duration, delay, decimals]);

  return (
    <Text style={style}>
      {decimals > 0 ? shown.toFixed(decimals) : Math.round(shown)}
      {suffix}
    </Text>
  );
}

/** A softly pulsing placeholder block for loading states. */
export function SkeletonBlock({ style }: { style?: StyleProp<ViewStyle> }) {
  const reduce = useReduceMotion();
  const o = useSharedValue(0.55);
  useEffect(() => {
    if (reduce) return;
    o.value = withTiming(1, { duration: 800, easing: Easing.inOut(Easing.quad) }, () => {});
    const id = setInterval(() => {
      o.value = withTiming(o.value > 0.8 ? 0.5 : 1, { duration: 800, easing: Easing.inOut(Easing.quad) });
    }, 800);
    return () => clearInterval(id);
  }, [reduce, o]);
  const a = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[{ backgroundColor: "#E2E8F0", borderRadius: 12 }, style, a]} />;
}
