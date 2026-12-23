import React, { useEffect, useRef } from "react";
import { View, StyleSheet, StatusBar, useWindowDimensions } from "react-native";
import Svg, { Path } from "react-native-svg";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { COLORS, FONTS } from "../../constants/theme";

const L_BOTTOM_LEFT_PATH = "M0 256v512h512v-256h-256v-256z";
const L_TOP_RIGHT_PATH = "M256 0h512v512h-256v-256h-256z";
const ACCENT_SQUARE_PATH = "M512 768h256v256h-256z";

const PURPLE_FILL = "#6d28d9";
const ACCENT_FILL = "#cbdbf5";

// Preserves exact 768:1024 (3:4) aspect ratio of the SVG viewBox
const LOGO_WIDTH = 108;
const LOGO_HEIGHT = 144;

export interface LucidAnimatedSplashProps {
  /** Called on first layout so native expo-splash-screen can hide without a flash */
  onReady?: () => void;
  /** Called once the 2.4s animation + cross-dissolve finishes */
  onComplete: () => void;
}

export const LucidAnimatedSplash: React.FC<LucidAnimatedSplashProps> = ({
  onReady,
  onComplete,
}) => {
  const { height: screenHeight } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const hasSignaledReadyRef = useRef(false);
  const hasCompletedRef = useRef(false);

  const finishOnce = () => {
    if (hasCompletedRef.current) return;
    hasCompletedRef.current = true;
    onComplete();
  };

  // Layer 1: l_bottom_left
  const blScale = useSharedValue(reducedMotion ? 1 : 1.55);
  const blX = useSharedValue(reducedMotion ? 0 : -36);
  const blY = useSharedValue(reducedMotion ? 0 : 32);
  const blRotate = useSharedValue(reducedMotion ? 0 : -6);
  const blOpacity = useSharedValue(reducedMotion ? 1 : 0);

  // Layer 2: l_top_right
  const trScale = useSharedValue(reducedMotion ? 1 : 1.55);
  const trX = useSharedValue(reducedMotion ? 0 : 36);
  const trY = useSharedValue(reducedMotion ? 0 : -32);
  const trRotate = useSharedValue(reducedMotion ? 0 : 6);
  const trOpacity = useSharedValue(reducedMotion ? 1 : 0);

  // Layer 3: accent_square
  const sqScale = useSharedValue(reducedMotion ? 1 : 0.3);
  const sqOpacity = useSharedValue(reducedMotion ? 1 : 0);

  // Whole logo micro-recoil + snap-zoom into inner white square (center at y = -18px from stage center)
  const logoStageScale = useSharedValue(1);
  const logoStageY = useSharedValue(0);

  // Sheen sweep across locked logo
  const sheenX = useSharedValue(-140);
  const sheenOpacity = useSharedValue(0);

  // Wordmark: "Lucid"
  const wordmarkOpacity = useSharedValue(reducedMotion ? 1 : 0);
  const wordmarkY = useSharedValue(reducedMotion ? 0 : 16);
  const wordmarkScale = useSharedValue(reducedMotion ? 1 : 0.9);

  // Root quick-wipe slide up + reduced-motion opacity
  const rootY = useSharedValue(0);
  const rootOpacity = useSharedValue(1);

  useEffect(() => {
    const easeOut = Easing.out(Easing.cubic);
    const lockSpring = { damping: 12, stiffness: 280, mass: 0.7 };
    const popSpring = { damping: 10, stiffness: 340, mass: 0.65 };
    const textSpring = { damping: 14, stiffness: 270, mass: 0.75 };

    if (reducedMotion) {
      blScale.value = 1;
      blX.value = 0;
      blY.value = 0;
      blRotate.value = 0;
      blOpacity.value = 1;
      trScale.value = 1;
      trX.value = 0;
      trY.value = 0;
      trRotate.value = 0;
      trOpacity.value = 1;
      sqScale.value = 1;
      sqOpacity.value = 1;
      logoStageScale.value = 1;
      logoStageY.value = 0;
      sheenOpacity.value = 0;
      wordmarkOpacity.value = 1;
      wordmarkY.value = 0;
      wordmarkScale.value = 1;
      rootY.value = 0;

      rootOpacity.value = withDelay(
        400,
        withTiming(0, { duration: 250, easing: easeOut }, (finished) => {
          if (finished) runOnJS(finishOnce)();
        }),
      );
      return;
    }

    // 0.00s - 0.45s: Ultra-snappy spring convergence + micro-rotation (50ms stagger)
    blOpacity.value = withTiming(1, { duration: 180, easing: easeOut });
    blScale.value = withSpring(1, lockSpring);
    blX.value = withSpring(0, lockSpring);
    blY.value = withSpring(0, lockSpring);
    blRotate.value = withSpring(0, lockSpring);

    trOpacity.value = withDelay(50, withTiming(1, { duration: 180, easing: easeOut }));
    trScale.value = withDelay(50, withSpring(1, lockSpring));
    trX.value = withDelay(50, withSpring(0, lockSpring));
    trY.value = withDelay(50, withSpring(0, lockSpring));
    trRotate.value = withDelay(50, withSpring(0, lockSpring));

    // 0.38s - 0.68s: Keystone accent_square snaps in with overshoot
    sqOpacity.value = withDelay(380, withTiming(1, { duration: 140, easing: easeOut }));
    sqScale.value = withDelay(380, withSpring(1, popSpring));

    // 0.58s - 0.94s: Polished diagonal sheen sweep across locked mark
    sheenOpacity.value = withDelay(
      580,
      withSequence(
        withTiming(1, { duration: 80, easing: easeOut }),
        withDelay(180, withTiming(0, { duration: 100, easing: easeOut })),
      ),
    );
    sheenX.value = withDelay(
      580,
      withTiming(150, { duration: 360, easing: Easing.inOut(Easing.cubic) }),
    );

    // 0.58s - 0.92s: "Lucid" wordmark springs up & settles, then fades out at 1.00s before snap-zoom
    wordmarkOpacity.value = withDelay(
      580,
      withSequence(
        withTiming(1, { duration: 200, easing: easeOut }),
        withDelay(220, withTiming(0, { duration: 150, easing: easeOut })),
      ),
    );
    wordmarkY.value = withDelay(580, withSpring(0, textSpring));
    wordmarkScale.value = withDelay(580, withSpring(1, textSpring));

    // 0.38s recoil -> 1.05s - 1.48s Snap-Zoom into the inner white square (24x scale, centered on inner square)
    const zoomEasing = Easing.bezier(0.75, 0, 0.85, 0);
    logoStageScale.value = withDelay(
      380,
      withSequence(
        withTiming(0.95, { duration: 80, easing: easeOut }),
        withSpring(1, { damping: 11, stiffness: 300, mass: 0.65 }),
        withDelay(
          390,
          withTiming(24, { duration: 430, easing: zoomEasing }),
        ),
      ),
    );
    logoStageY.value = withDelay(
      1050,
      withTiming(18, { duration: 430, easing: zoomEasing }),
    );

    // 1.50s - 1.88s: Quick Wipe — white square cover slides straight up to reveal next screen
    rootY.value = withDelay(
      1500,
      withTiming(
        -(screenHeight + 40),
        { duration: 380, easing: Easing.inOut(Easing.cubic) },
        (finished) => {
          if (finished) runOnJS(finishOnce)();
        },
      ),
    );
  }, [
    reducedMotion,
    screenHeight,
    blScale,
    blX,
    blY,
    blRotate,
    blOpacity,
    trScale,
    trX,
    trY,
    trRotate,
    trOpacity,
    sqScale,
    sqOpacity,
    logoStageScale,
    logoStageY,
    sheenX,
    sheenOpacity,
    wordmarkOpacity,
    wordmarkY,
    wordmarkScale,
    rootY,
    rootOpacity,
  ]);

  const rootStyle = useAnimatedStyle(() => ({
    opacity: rootOpacity.value,
    transform: [{ translateY: rootY.value }],
  }));

  const logoStageStyle = useAnimatedStyle(() => ({
    transform: [
      { scale: logoStageScale.value },
      { translateY: logoStageY.value },
    ],
  }));

  const blStyle = useAnimatedStyle(() => ({
    opacity: blOpacity.value,
    transform: [
      { translateX: blX.value },
      { translateY: blY.value },
      { scale: blScale.value },
      { rotate: `${blRotate.value}deg` },
    ],
  }));

  const trStyle = useAnimatedStyle(() => ({
    opacity: trOpacity.value,
    transform: [
      { translateX: trX.value },
      { translateY: trY.value },
      { scale: trScale.value },
      { rotate: `${trRotate.value}deg` },
    ],
  }));

  const sqStyle = useAnimatedStyle(() => ({
    opacity: sqOpacity.value,
    transform: [{ scale: sqScale.value }],
  }));

  const sheenStyle = useAnimatedStyle(() => ({
    opacity: sheenOpacity.value,
    transform: [{ translateX: sheenX.value }, { rotate: "24deg" }],
  }));

  const wordmarkStyle = useAnimatedStyle(() => ({
    opacity: wordmarkOpacity.value,
    transform: [
      { translateY: wordmarkY.value },
      { scale: wordmarkScale.value },
    ],
  }));

  const handleLayout = () => {
    if (!hasSignaledReadyRef.current) {
      hasSignaledReadyRef.current = true;
      onReady?.();
    }
  };

  return (
    <Animated.View
      onLayout={handleLayout}
      pointerEvents="auto"
      style={[styles.container, rootStyle]}
    >
      <StatusBar barStyle="dark-content" />

      <Animated.View
        style={[styles.logoStage, logoStageStyle]}
        accessible
        accessibilityLabel="Lucid"
      >
        {/* l_bottom_left */}
        <Animated.View style={[StyleSheet.absoluteFill, blStyle]}>
          <Svg width={LOGO_WIDTH} height={LOGO_HEIGHT} viewBox="0 0 768 1024">
            <Path d={L_BOTTOM_LEFT_PATH} fill={PURPLE_FILL} />
          </Svg>
        </Animated.View>

        {/* l_top_right */}
        <Animated.View style={[StyleSheet.absoluteFill, trStyle]}>
          <Svg width={LOGO_WIDTH} height={LOGO_HEIGHT} viewBox="0 0 768 1024">
            <Path d={L_TOP_RIGHT_PATH} fill={PURPLE_FILL} />
          </Svg>
        </Animated.View>

        {/* accent_square */}
        <Animated.View style={[StyleSheet.absoluteFill, sqStyle]}>
          <Svg width={LOGO_WIDTH} height={LOGO_HEIGHT} viewBox="0 0 768 1024">
            <Path d={ACCENT_SQUARE_PATH} fill={ACCENT_FILL} />
          </Svg>
        </Animated.View>

        {/* Polished Sheen Sweep */}
        <View style={styles.sheenClip} pointerEvents="none">
          <Animated.View style={[styles.sheenBand, sheenStyle]}>
            <LinearGradient
              colors={[
                "rgba(255, 255, 255, 0)",
                "rgba(255, 255, 255, 0.55)",
                "rgba(255, 255, 255, 0)",
              ]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        </View>
      </Animated.View>

      <Animated.Text style={[styles.wordmark, wordmarkStyle]}>
        Lucid
      </Animated.Text>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFill,
    backgroundColor: COLORS.pureWhite,
    justifyContent: "center",
    alignItems: "center",
    zIndex: 9999,
  },
  logoStage: {
    width: LOGO_WIDTH,
    height: LOGO_HEIGHT,
  },
  sheenClip: {
    ...StyleSheet.absoluteFill,
    overflow: "hidden",
    borderRadius: 4,
  },
  sheenBand: {
    position: "absolute",
    top: -30,
    bottom: -30,
    width: 56,
  },
  wordmark: {
    marginTop: 24,
    fontFamily: FONTS.bold,
    fontSize: 32,
    color: COLORS.textPrimary,
    letterSpacing: -0.6,
  },
});

export default LucidAnimatedSplash;
