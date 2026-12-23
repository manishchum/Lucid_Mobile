import React from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

interface Props {
  visible: boolean;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>["name"];
  title: string;
  body: string;
  primaryLabel: string;
  onPrimary: () => void;
  secondaryLabel: string;
  onSecondary: () => void;
  /** Work is in progress: show a spinner instead of the buttons and block dismissal. */
  busy?: boolean;
  busyTitle?: string;
  busyBody?: string;
}

const DANGER = "#F87171";

/**
 * Dark bottom sheet used for the call's confirmations (end call, report failed).
 * Matches the call screen's dark glass, thumb-reachable buttons, clear primary action,
 * and tap-outside / back to dismiss (unless busy).
 */
export default function ConfirmSheet({
  visible,
  icon,
  title,
  body,
  primaryLabel,
  onPrimary,
  secondaryLabel,
  onSecondary,
  busy = false,
  busyTitle = "Scoring your conversation",
  busyBody = "This usually takes a few seconds.",
}: Props) {
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={() => {
        if (!busy) onSecondary();
      }}
    >
      <Pressable
        style={styles.backdrop}
        onPress={() => {
          if (!busy) onSecondary();
        }}
        accessibilityLabel="Dismiss"
        accessibilityRole="button"
      >
        {/* Inner Pressable swallows taps so touching the sheet does not dismiss it. */}
        <Pressable
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}
          onPress={() => {}}
          accessible={false}
        >
          <View style={styles.grabber} />

          {busy ? (
            <View style={styles.busyWrap} accessibilityLiveRegion="polite">
              <ActivityIndicator size="large" color="#A5B4FC" />
              <Text style={styles.title}>{busyTitle}</Text>
              <Text style={styles.body}>{busyBody}</Text>
            </View>
          ) : (
            <>
              <View style={styles.iconCircle}>
                <MaterialCommunityIcons name={icon} size={26} color={DANGER} />
              </View>
              <Text style={styles.title} accessibilityRole="header">
                {title}
              </Text>
              <Text style={styles.body}>{body}</Text>

              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={onPrimary}
                activeOpacity={0.85}
                accessibilityRole="button"
              >
                <Text style={styles.primaryText}>{primaryLabel}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={onSecondary}
                activeOpacity={0.7}
                accessibilityRole="button"
              >
                <Text style={styles.secondaryText}>{secondaryLabel}</Text>
              </TouchableOpacity>
            </>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(2, 6, 23, 0.6)",
  },
  sheet: {
    alignItems: "center",
    paddingHorizontal: 24,
    paddingTop: 10,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: "#111827",
    borderTopWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
  },
  grabber: {
    width: 40,
    height: 5,
    borderRadius: 3,
    backgroundColor: "rgba(255, 255, 255, 0.25)",
    marginBottom: 20,
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "rgba(248, 113, 113, 0.14)",
    marginBottom: 14,
  },
  title: {
    marginTop: 4,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: "700",
    color: "#FFFFFF",
    textAlign: "center",
  },
  body: {
    marginTop: 8,
    marginBottom: 24,
    fontSize: 15,
    lineHeight: 22,
    color: "#CBD5E1",
    textAlign: "center",
  },
  busyWrap: {
    alignItems: "center",
    gap: 6,
    paddingVertical: 12,
  },
  primaryBtn: {
    alignSelf: "stretch",
    minHeight: 52,
    borderRadius: 16,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#DC2626",
  },
  primaryText: { fontSize: 16, fontWeight: "700", color: "#FFFFFF" },
  secondaryBtn: {
    alignSelf: "stretch",
    minHeight: 48,
    marginTop: 8,
    borderRadius: 16,
    justifyContent: "center",
    alignItems: "center",
  },
  secondaryText: { fontSize: 15, fontWeight: "600", color: "#E2E8F0" },
});
