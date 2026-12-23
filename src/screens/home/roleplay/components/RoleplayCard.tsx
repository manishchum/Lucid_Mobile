import React from "react";
import { View, Text, StyleSheet, Pressable } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { Scenario } from "../../../../api/roleplay";
import { rp, DIFFICULTY_META, normalizeDifficulty } from "../theme";

interface RoleplayCardProps {
  scenario: Scenario;
  remainingAttempts?: number;
  totalAttempts?: number;
  onPressStart: (scenario: Scenario) => void;
}

export default function RoleplayCard({
  scenario,
  remainingAttempts,
  totalAttempts,
  onPressStart,
}: RoleplayCardProps) {
  const difficulty = normalizeDifficulty(scenario.difficulty);
  const diff = DIFFICULTY_META[difficulty];
  const minutes = scenario.maxDuration || 15;

  const hasAttempts = remainingAttempts !== undefined;
  const isOutOfAttempts = hasAttempts && remainingAttempts! <= 0;
  const attemptsText = hasAttempts
    ? isOutOfAttempts
      ? "No retries left"
      : `${remainingAttempts} ${remainingAttempts === 1 ? "retry" : "retries"} left`
    : null;
  const progress =
    hasAttempts && totalAttempts && totalAttempts > 0
      ? Math.max(0, Math.min(1, remainingAttempts! / totalAttempts))
      : null;

  const a11yLabel = [
    scenario.title,
    `${difficulty} difficulty`,
    `${minutes} minutes`,
    attemptsText,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <View style={styles.card}>
      <Text style={styles.title} accessibilityRole="header">
        {scenario.title}
      </Text>

      <View style={styles.metaRow}>
        <View style={[styles.chip, { backgroundColor: diff.tint }]}>
          <MaterialCommunityIcons
            name={diff.icon as any}
            size={16}
            color={diff.color}
            importantForAccessibility="no"
            accessibilityElementsHidden
          />
          <Text style={[styles.chipText, { color: diff.color }]}>
            {difficulty}
          </Text>
        </View>

        <View style={styles.metaItem}>
          <MaterialCommunityIcons
            name="clock-outline"
            size={16}
            color={rp.color.textMuted}
            importantForAccessibility="no"
            accessibilityElementsHidden
          />
          <Text style={styles.metaText}>{minutes} min</Text>
        </View>

        {attemptsText ? (
          <View style={styles.metaItem}>
            <MaterialCommunityIcons
              name={isOutOfAttempts ? "alert-circle-outline" : "refresh"}
              size={16}
              color={isOutOfAttempts ? rp.color.danger : rp.color.textMuted}
              importantForAccessibility="no"
              accessibilityElementsHidden
            />
            <Text
              style={[
                styles.metaText,
                isOutOfAttempts && { color: rp.color.danger, fontWeight: "600" },
              ]}>
              {attemptsText}
            </Text>
          </View>
        ) : null}
      </View>

      {progress !== null ? (
        <View style={styles.track} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View
            style={[
              styles.fill,
              {
                width: `${progress * 100}%`,
                backgroundColor: isOutOfAttempts ? rp.color.danger : rp.color.primary,
              },
            ]}
          />
        </View>
      ) : null}

      <Pressable
        style={({ pressed }) => [
          styles.button,
          isOutOfAttempts && styles.buttonDisabled,
          pressed && !isOutOfAttempts && styles.buttonPressed,
        ]}
        disabled={isOutOfAttempts}
        onPress={() => onPressStart(scenario)}
        accessibilityRole="button"
        accessibilityLabel={
          isOutOfAttempts ? `${scenario.title}, no attempts remaining` : `Start practice: ${a11yLabel}`
        }
        accessibilityState={{ disabled: isOutOfAttempts }}>
        <Text style={[styles.buttonText, isOutOfAttempts && styles.buttonTextDisabled]}>
          {isOutOfAttempts ? "No Attempts Remaining" : "Start Practice"}
        </Text>
        {!isOutOfAttempts && (
          <MaterialCommunityIcons
            name="arrow-right"
            size={18}
            color={rp.color.onPrimary}
            importantForAccessibility="no"
            accessibilityElementsHidden
          />
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: rp.color.surface,
    borderRadius: rp.radius.lg,
    padding: rp.space.lg,
    marginBottom: rp.space.lg,
    borderWidth: 1,
    borderColor: rp.color.divider,
  },
  title: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: "600",
    color: rp.color.text,
    marginBottom: rp.space.md,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    columnGap: rp.space.md,
    rowGap: rp.space.sm,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: rp.radius.pill,
  },
  chipText: { fontSize: 13, fontWeight: "600" },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaText: { fontSize: 13, color: rp.color.textMuted, fontWeight: "500" },
  track: {
    height: 4,
    borderRadius: 2,
    backgroundColor: rp.color.divider,
    marginTop: rp.space.md,
    overflow: "hidden",
  },
  fill: { height: "100%", borderRadius: 2 },
  button: {
    marginTop: rp.space.lg,
    minHeight: rp.hit,
    borderRadius: rp.radius.md,
    backgroundColor: rp.color.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: rp.space.lg,
  },
  buttonPressed: { opacity: 0.85 },
  buttonDisabled: { backgroundColor: rp.color.disabledBg },
  buttonText: { color: rp.color.onPrimary, fontSize: 15, fontWeight: "600" },
  buttonTextDisabled: { color: rp.color.disabledText },
});
