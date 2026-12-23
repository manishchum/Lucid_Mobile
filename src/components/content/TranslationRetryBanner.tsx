import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";

interface TranslationRetryBannerProps {
  visible: boolean;
  isTranslating?: boolean;
  onRetry: () => void;
}

export default function TranslationRetryBanner({
  visible,
  isTranslating = false,
  onRetry,
}: TranslationRetryBannerProps) {
  if (!visible) return null;

  return (
    <View style={styles.container}>
      <View style={styles.left}>
        <MaterialCommunityIcons
          name="alert-circle-outline"
          size={18}
          color="#B45309"
          style={styles.icon}
        />
        <Text style={styles.message}>
          Translation couldn&apos;t complete. Some text may appear in English.
        </Text>
      </View>
      <TouchableOpacity
        style={[styles.retryBtn, isTranslating && styles.retryBtnDisabled]}
        onPress={onRetry}
        disabled={isTranslating}
        activeOpacity={0.75}
      >
        <MaterialCommunityIcons name="refresh" size={14} color="#FFFFFF" />
        <Text style={styles.retryText}>Retry</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginHorizontal: 16,
    marginBottom: 12,
    gap: 10,
  },
  left: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
  },
  icon: {
    marginRight: 8,
  },
  message: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    color: "#92400E",
    fontWeight: "500",
  },
  retryBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#D97706",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    gap: 4,
  },
  retryBtnDisabled: {
    opacity: 0.6,
  },
  retryText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontWeight: "600",
  },
});
