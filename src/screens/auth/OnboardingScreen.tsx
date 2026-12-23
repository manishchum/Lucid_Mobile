import React, { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
} from "react-native";
import { LucidXLogo } from "../../components/LucidXLogo";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useAuth } from "../../contex/AuthContext";
import { useNotifications } from "../../contex/NotificationContext";
import { safeHaptics } from "../../utils/haptics";

const BENEFITS: Array<{
  icon: React.ComponentProps<typeof MaterialCommunityIcons>["name"];
  title: string;
  description: string;
}> = [
  {
    icon: "lightning-bolt-outline",
    title: "Sprint & task updates",
    description: "Know right away when new modules or sprints are assigned.",
  },
  {
    icon: "message-reply-text-outline",
    title: "Coach & AI feedback",
    description: "Get notified as soon as your roleplays and drills are reviewed.",
  },
  {
    icon: "calendar-check-outline",
    title: "Gentle progress nudges",
    description: "Stay on track with timely reminders before deadlines.",
  },
];

export default function OnboardingScreen() {
  const insets = useSafeAreaInsets();
  const { cachedUser, completeOnboarding } = useAuth();
  const { requestNotificationPermission } = useNotifications();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const firstName = cachedUser?.name?.trim()?.split(" ")[0] || "";

  const handleEnableNotifications = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const granted = await requestNotificationPermission();
      if (granted) {
        safeHaptics.successNotification();
      } else {
        safeHaptics.selection();
      }
      await completeOnboarding({ notificationsSkipped: !granted });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSkip = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      safeHaptics.selection();
      await completeOnboarding({ notificationsSkipped: true });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <View
      style={[
        styles.container,
        {
          paddingTop: insets.top,
          paddingBottom: Math.max(insets.bottom, 20),
        },
      ]}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        bounces={false}
        showsVerticalScrollIndicator={false}
      >
        {/* Minimal Brand Header */}
        <View style={styles.brandRow}>
          <View style={styles.brandBadge}>
            <LucidXLogo size={26} variant="brand" />
          </View>
          <Text style={styles.brandName}>Lucid</Text>
        </View>

        {/* Hero */}
        <View style={styles.heroIconWrap}>
          <MaterialCommunityIcons
            name="bell-ring-outline"
            size={32}
            color="#2563EB"
          />
        </View>

        <Text style={styles.title}>
          {firstName ? `Welcome, ${firstName}` : "Welcome to Lucid"}
        </Text>
        <Text style={styles.subtitle}>
          Turn on notifications so you never miss important sprint updates or
          feedback.
        </Text>

        {/* Value List */}
        <View style={styles.benefitsList}>
          {BENEFITS.map((item) => (
            <View key={item.title} style={styles.benefitRow}>
              <View style={styles.benefitIconBox}>
                <MaterialCommunityIcons
                  name={item.icon}
                  size={22}
                  color="#2563EB"
                />
              </View>
              <View style={styles.benefitTextCol}>
                <Text style={styles.benefitTitle}>{item.title}</Text>
                <Text style={styles.benefitDesc}>{item.description}</Text>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>

      {/* Bottom Actions */}
      <View style={styles.footer}>
        <TouchableOpacity
          style={styles.primaryButton}
          onPress={handleEnableNotifications}
          disabled={isSubmitting}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Enable notifications"
        >
          {isSubmitting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.primaryButtonText}>Enable Notifications</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.secondaryButton}
          onPress={handleSkip}
          disabled={isSubmitting}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Not now, skip notifications"
        >
          <Text style={styles.secondaryButtonText}>Not Now</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 24,
  },
  scrollContent: {
    flexGrow: 1,
    paddingTop: 24,
    paddingBottom: 24,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 36,
  },
  brandBadge: {
    width: 40,
    height: 40,
    borderRadius: 11,
    backgroundColor: "#FFFFFF",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  brandLogo: {
    width: 26,
    height: 26,
    borderRadius: 6,
  },
  brandName: {
    fontSize: 20,
    fontWeight: "800",
    color: "#0F172A",
    letterSpacing: -0.4,
  },
  heroIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 18,
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#DBEAFE",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 24,
  },
  title: {
    fontSize: 30,
    fontWeight: "800",
    color: "#0F172A",
    letterSpacing: -0.6,
    marginBottom: 10,
  },
  subtitle: {
    fontSize: 16,
    color: "#64748B",
    lineHeight: 23,
    marginBottom: 32,
  },
  benefitsList: {
    gap: 20,
  },
  benefitRow: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  benefitIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 14,
  },
  benefitTextCol: {
    flex: 1,
  },
  benefitTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#0F172A",
    marginBottom: 3,
  },
  benefitDesc: {
    fontSize: 14,
    color: "#64748B",
    lineHeight: 20,
  },
  footer: {
    paddingTop: 12,
    gap: 10,
  },
  primaryButton: {
    backgroundColor: "#2563EB",
    minHeight: 54,
    borderRadius: 14,
    justifyContent: "center",
    alignItems: "center",
    shadowColor: "#2563EB",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 4,
  },
  primaryButtonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "700",
  },
  secondaryButton: {
    minHeight: 48,
    borderRadius: 14,
    justifyContent: "center",
    alignItems: "center",
  },
  secondaryButtonText: {
    color: "#64748B",
    fontSize: 15,
    fontWeight: "600",
  },
});
