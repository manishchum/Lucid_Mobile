import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  StatusBar,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import * as WebBrowser from "expo-web-browser";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { LucidXLogo } from "../../components/LucidXLogo";
import { COLORS, FONTS, PRIVACY_POLICY_URL, RADII } from "../../constants/theme";
import { safeHaptics } from "../../utils/haptics";

export interface WelcomeScreenProps {
  onContinue: () => Promise<void> | void;
}

export default function WelcomeScreen({ onContinue }: WelcomeScreenProps) {
  const reducedMotion = useReducedMotion();
  const [isContinuing, setIsContinuing] = useState(false);

  // Shared animation values
  const gradientOpacity = useSharedValue(reducedMotion ? 0 : 0);
  const logoProgress = useSharedValue(reducedMotion ? 1 : 0);
  const wordmarkOpacity = useSharedValue(0);
  const wordmarkTranslateY = useSharedValue(reducedMotion ? 0 : 12);
  const heroTranslateY = useSharedValue(reducedMotion ? -56 : 0);
  const footerOpacity = useSharedValue(0);
  const footerTranslateY = useSharedValue(reducedMotion ? 0 : 24);
  const buttonScale = useSharedValue(1);

  useEffect(() => {
    const easing = Easing.out(Easing.cubic);

    if (reducedMotion) {
      logoProgress.value = 1;
      heroTranslateY.value = -56;
      wordmarkTranslateY.value = 0;
      footerTranslateY.value = 0;

      gradientOpacity.value = withTiming(1, { duration: 200, easing });
      wordmarkOpacity.value = withTiming(1, { duration: 200, easing });
      footerOpacity.value = withTiming(1, { duration: 200, easing });
      return;
    }

    // 0.0s - 0.4s: Gradient fades in over #FFFFFF base
    gradientOpacity.value = withTiming(1, { duration: 400, easing });

    // 0.3s - 1.2s: 3 geometric shapes draw in stroke-by-stroke
    logoProgress.value = withDelay(
      300,
      withTiming(1, { duration: 900, easing }),
    );

    // 1.0s - 1.5s: LucidX wordmark fades in and gently rises
    wordmarkOpacity.value = withDelay(
      1000,
      withTiming(1, { duration: 500, easing }),
    );
    wordmarkTranslateY.value = withDelay(
      1000,
      withTiming(0, { duration: 500, easing }),
    );

    // 1.6s - 2.5s: Hero shifts upward, bottom CTA & footer fade and slide up
    heroTranslateY.value = withDelay(
      1600,
      withTiming(-56, { duration: 900, easing }),
    );
    footerOpacity.value = withDelay(
      1600,
      withTiming(1, { duration: 900, easing }),
    );
    footerTranslateY.value = withDelay(
      1600,
      withTiming(0, { duration: 900, easing }),
    );
  }, [
    reducedMotion,
    gradientOpacity,
    logoProgress,
    wordmarkOpacity,
    wordmarkTranslateY,
    heroTranslateY,
    footerOpacity,
    footerTranslateY,
  ]);

  const gradientStyle = useAnimatedStyle(() => ({
    opacity: gradientOpacity.value,
  }));

  const heroGroupStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: heroTranslateY.value }],
  }));

  const wordmarkStyle = useAnimatedStyle(() => ({
    opacity: wordmarkOpacity.value,
    transform: [{ translateY: wordmarkTranslateY.value }],
  }));

  const footerStyle = useAnimatedStyle(() => ({
    opacity: footerOpacity.value,
    transform: [{ translateY: footerTranslateY.value }],
  }));

  const buttonAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: buttonScale.value }],
  }));

  const handleContinue = async () => {
    if (isContinuing) return;
    setIsContinuing(true);
    try {
      safeHaptics.selection();
      await onContinue();
    } finally {
      setIsContinuing(false);
    }
  };

  const handleOpenPrivacyPolicy = async () => {
    try {
      await WebBrowser.openBrowserAsync(PRIVACY_POLICY_URL);
    } catch {
      // Fallback ignored safely if browser cannot open
    }
  };

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" />

      {/* 0.0s - 0.4s: Blue-to-white gradient fading in over #FFFFFF base */}
      <Animated.View style={[StyleSheet.absoluteFill, gradientStyle]}>
        <LinearGradient
          colors={[COLORS.primaryBlue, COLORS.gradientMidBlue, COLORS.pureWhite]}
          locations={[0, 0.42, 0.88]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
        {/* Center Hero */}
        <View style={styles.centerContainer}>
          <Animated.View style={[styles.heroGroup, heroGroupStyle]}>
            <LucidXLogo
              size={96}
              variant="outline"
              animatedProgress={logoProgress}
              strokeWidth={2.5}
            />
            <Animated.Text style={[styles.wordmark, wordmarkStyle]}>
              Lucid
            </Animated.Text>
          </Animated.View>
        </View>

        {/* Bottom CTA & Legal Footer */}
        <Animated.View style={[styles.bottomContainer, footerStyle]}>
          <Animated.View style={buttonAnimatedStyle}>
            <Pressable
              onPress={handleContinue}
              onPressIn={() => {
                buttonScale.value = withTiming(0.98, { duration: 100 });
              }}
              onPressOut={() => {
                buttonScale.value = withTiming(1, { duration: 120 });
              }}
              disabled={isContinuing}
              style={({ pressed }) => [
                styles.ctaButton,
                pressed && styles.ctaButtonPressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Login"
            >
              <Text style={styles.ctaText}>Login</Text>
            </Pressable>
          </Animated.View>

          <Text style={styles.legalText}>
            By continuing, you agree to our{" "}
            <Text
              onPress={handleOpenPrivacyPolicy}
              style={styles.legalLink}
              accessibilityRole="link"
              accessibilityLabel="Privacy Policy"
            >
              Privacy Policy
            </Text>
            .
          </Text>
        </Animated.View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.pureWhite,
  },
  safeArea: {
    flex: 1,
    paddingHorizontal: 24,
  },
  centerContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  heroGroup: {
    alignItems: "center",
    justifyContent: "center",
  },
  wordmark: {
    marginTop: 20,
    fontFamily: FONTS.bold,
    fontSize: 36,
    color: COLORS.pureWhite,
    letterSpacing: -0.5,
  },
  bottomContainer: {
    paddingBottom: 16,
  },
  ctaButton: {
    width: "100%",
    height: 54,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.primaryBlue,
    justifyContent: "center",
    alignItems: "center",
    shadowColor: COLORS.primaryBlue,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 4,
  },
  ctaButtonPressed: {
    opacity: 0.9,
  },
  ctaText: {
    fontFamily: FONTS.semiBold,
    fontSize: 16,
    color: COLORS.pureWhite,
  },
  legalText: {
    marginTop: 16,
    textAlign: "center",
    fontFamily: FONTS.regular,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.textSecondary,
  },
  legalLink: {
    fontFamily: FONTS.medium,
    color: COLORS.primaryBlue,
    textDecorationLine: "underline",
  },
});
