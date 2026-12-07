import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  StatusBar,
  Modal,
  Pressable,
  Switch,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { Scenario } from "../../../api/roleplay";
import { STACK_ROUTES, APP_ROUTES } from "../../../navigations/Routes";
import { useFeatureGating, FEATURES } from "../../../hooks/useFeatureGating";
import { rp, DIFFICULTY_META, normalizeDifficulty } from "./theme";

export interface RoleplayConfig {
  difficulty: string;
  tone: string;
  voiceGender: "female" | "male";
  cameraEnabled: boolean;
  micEnabled: boolean;
  engine: "gemini" | "openai";
}


const TIPS: { icon: string; title: string; body: string }[] = [
  {
    icon: "wifi-check",
    title: "Strong connection",
    body: "Use Wi-Fi or a strong 4G/5G signal so the conversation stays smooth.",
  },
  {
    icon: "volume-off",
    title: "Quiet space",
    body: "Background chatter can disrupt transcription and your evaluation.",
  },
  {
    icon: "microphone-outline",
    title: "Speak naturally",
    body: "Use your normal volume and pace. A headset improves audio capture.",
  },
];

export default function RoleplayConfigScreen({
  route,
  navigation,
}: {
  route: any;
  navigation: any;
}) {
  const scenario: Scenario = route.params?.scenario;
  const difficulty = normalizeDifficulty(scenario?.difficulty);
  const diff = DIFFICULTY_META[difficulty];

  const { hasFeature, addonsKnown, getRoleplayEngine } = useFeatureGating();
  const activeEngine = getRoleplayEngine();

  useEffect(() => {
    if (addonsKnown && !hasFeature(FEATURES.ROLE_PLAY)) {
      navigation.navigate(APP_ROUTES.HOME);
    }
  }, [addonsKnown, hasFeature, navigation]);

  const [isInfoModalVisible, setIsInfoModalVisible] = useState(false);
  const [hasConsented, setHasConsented] = useState(false);
  const [config, setConfig] = useState<RoleplayConfig>({
    difficulty: scenario?.difficulty || "Medium",
    tone: scenario?.tone || "Neutral",
    voiceGender: "female",
    cameraEnabled: true,
    micEnabled: true,
    engine: activeEngine,
  });

  useEffect(() => {
    setConfig((prev) => ({ ...prev, engine: activeEngine }));
  }, [activeEngine]);

  // Consent is never remembered: it starts unchecked every time this screen opens.
  const toggleConsent = useCallback((next: boolean) => setHasConsented(next), []);

  const handleStart = () => {
    if (!hasConsented) return;
    navigation.replace(STACK_ROUTES.ROLEPLAY_SESSION as never, {
      scenario,
      config: { ...config, engine: activeEngine },
    });
  };

  const brief = scenario?.learnerBrief || scenario?.description;

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor={rp.color.bg} />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          activeOpacity={0.7}
          style={styles.headerBtn}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <MaterialCommunityIcons name="arrow-left" size={24} color={rp.color.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} accessibilityRole="header">
          Get Ready
        </Text>
        <TouchableOpacity
          onPress={() => setIsInfoModalVisible(true)}
          activeOpacity={0.7}
          style={styles.headerBtn}
          accessibilityRole="button"
          accessibilityLabel="Tips for a good session"
        >
          <MaterialCommunityIcons name="information-outline" size={24} color={rp.color.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Scenario summary */}
        <View style={styles.card}>
          <Text style={styles.scenarioTitle} accessibilityRole="header">
            {scenario?.title}
          </Text>

          <View style={[styles.diffChip, { backgroundColor: diff.tint }]}>
            <MaterialCommunityIcons
              name={diff.icon as any}
              size={16}
              color={diff.color}
              importantForAccessibility="no"
              accessibilityElementsHidden
            />
            <Text style={[styles.diffChipText, { color: diff.color }]}>{difficulty}</Text>
          </View>

          <View style={styles.roleRow}>
            <MaterialCommunityIcons
              name="account-outline"
              size={20}
              color={rp.color.textMuted}
              importantForAccessibility="no"
              accessibilityElementsHidden
            />
            <Text style={styles.roleText}>
              <Text style={styles.rolePrefix}>You play: </Text>
              {scenario?.userRole || "Learner"}
            </Text>
          </View>
          <View style={styles.roleRow}>
            <MaterialCommunityIcons
              name="robot-outline"
              size={20}
              color={rp.color.textMuted}
              importantForAccessibility="no"
              accessibilityElementsHidden
            />
            <Text style={styles.roleText}>
              <Text style={styles.rolePrefix}>AI plays: </Text>
              {scenario?.role || "Evaluator"}
            </Text>
          </View>
        </View>

        {/* Instructions */}
        {brief ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle} accessibilityRole="header">
              Your brief
            </Text>
            <View style={styles.card}>
              <Text style={styles.bodyText}>{brief}</Text>
            </View>
          </View>
        ) : null}

        {/* Setup */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">
            Setup
          </Text>

          <View style={styles.card}>
            <Text style={styles.fieldLabel}>AI voice</Text>
            <View style={styles.segment} accessibilityRole="radiogroup">
              {(["female", "male"] as const).map((g) => {
                const isActive = config.voiceGender === g;
                const label = g === "female" ? "Female voice" : "Male voice";
                return (
                  <TouchableOpacity
                    key={g}
                    style={[styles.segmentBtn, isActive && styles.segmentBtnActive]}
                    onPress={() => setConfig((prev) => ({ ...prev, voiceGender: g }))}
                    activeOpacity={0.8}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: isActive }}
                    accessibilityLabel={label}
                  >
                    {isActive ? (
                      <MaterialCommunityIcons name="check" size={16} color={rp.color.onPrimary} />
                    ) : null}
                    <Text style={[styles.segmentText, isActive && styles.segmentTextActive]}>
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.divider} />

            <View style={styles.switchRow}>
              <View style={styles.switchText}>
                <Text style={styles.fieldLabel}>Show my camera</Text>
                <Text style={styles.helperText}>
                  Only you see this. Video is not recorded or sent.
                </Text>
              </View>
              <Switch
                value={config.cameraEnabled}
                onValueChange={(v) => setConfig((prev) => ({ ...prev, cameraEnabled: v }))}
                trackColor={{ false: rp.color.border, true: rp.color.primary }}
                thumbColor="#FFFFFF"
                accessibilityLabel="Show my camera"
              />
            </View>
          </View>
        </View>

        {/* AI disclosure + consent */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">
            How your voice is used
          </Text>
          <View style={styles.card}>
            <Text style={styles.bodyText}>
              Your microphone audio and the conversation transcript are sent to an AI service to
              play the other person and to score your practice. The AI can make mistakes, so treat
              the feedback as guidance.
            </Text>
            <View style={styles.divider} />
            <Pressable
              style={styles.consentRow}
              onPress={() => toggleConsent(!hasConsented)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: hasConsented }}
              accessibilityLabel="Required: I understand and agree to my voice being processed by AI for this practice session"
            >
              <MaterialCommunityIcons
                name={hasConsented ? "checkbox-marked" : "checkbox-blank-outline"}
                size={26}
                color={hasConsented ? rp.color.primary : rp.color.textSubtle}
              />
              <Text style={styles.consentText}>
                I understand and agree to my voice being processed by AI for practice sessions.
                <Text style={styles.requiredStar}> *</Text>
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>

      {/* Start */}
      <View style={styles.footer}>
        <TouchableOpacity
          style={[styles.startBtn, !hasConsented && styles.startBtnDisabled]}
          onPress={handleStart}
          activeOpacity={0.85}
          disabled={!hasConsented}
          accessibilityRole="button"
          accessibilityState={{ disabled: !hasConsented }}
          accessibilityHint={hasConsented ? undefined : "Agree to AI voice processing above to continue"}
        >
          <MaterialCommunityIcons
            name="microphone"
            size={20}
            color={hasConsented ? rp.color.onPrimary : rp.color.disabledText}
          />
          <Text style={[styles.startBtnText, !hasConsented && styles.startBtnTextDisabled]}>
            Start Practice
          </Text>
        </TouchableOpacity>
        {!hasConsented ? (
          <Text style={styles.footerHint}>
            <Text style={styles.requiredStar}>*</Text> Scroll up and tick the box to continue
          </Text>
        ) : null}
      </View>

      {/* Tips sheet */}
      <Modal
        visible={isInfoModalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setIsInfoModalVisible(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setIsInfoModalVisible(false)}>
          <Pressable style={styles.modalSheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle} accessibilityRole="header">
                Tips for a good session
              </Text>
              <TouchableOpacity
                onPress={() => setIsInfoModalVisible(false)}
                style={styles.modalCloseBtn}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Close tips"
              >
                <MaterialCommunityIcons name="close" size={20} color={rp.color.textMuted} />
              </TouchableOpacity>
            </View>

            <View style={styles.tipsList}>
              {TIPS.map((t) => (
                <View key={t.title} style={styles.tipItem}>
                  <View style={styles.tipIcon}>
                    <MaterialCommunityIcons
                      name={t.icon as any}
                      size={20}
                      color={rp.color.primary}
                      importantForAccessibility="no"
                      accessibilityElementsHidden
                    />
                  </View>
                  <View style={styles.tipContent}>
                    <Text style={styles.tipHeading}>{t.title}</Text>
                    <Text style={styles.tipBody}>{t.body}</Text>
                  </View>
                </View>
              ))}
            </View>

            <TouchableOpacity
              style={styles.modalActionBtn}
              onPress={() => setIsInfoModalVisible(false)}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <Text style={styles.modalActionBtnText}>Got It</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: rp.color.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: rp.color.divider,
  },
  headerBtn: {
    width: rp.hit,
    height: rp.hit,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: { fontSize: 17, fontWeight: "600", color: rp.color.text },
  scroll: { flex: 1 },
  scrollContent: { padding: rp.space.lg, paddingBottom: rp.space.xxl },

  card: {
    backgroundColor: rp.color.surface,
    borderRadius: rp.radius.lg,
    padding: rp.space.lg,
    borderWidth: 1,
    borderColor: rp.color.divider,
  },
  section: { marginTop: rp.space.xl },
  sectionTitle: {
    fontSize: 20,
    fontWeight: "700",
    color: rp.color.text,
    marginBottom: rp.space.md,
  },

  scenarioTitle: {
    fontSize: 20,
    lineHeight: 27,
    fontWeight: "700",
    color: rp.color.text,
    marginBottom: rp.space.md,
  },
  diffChip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: rp.radius.pill,
    marginBottom: rp.space.md,
  },
  diffChipText: { fontSize: 13, fontWeight: "600" },
  roleRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: rp.space.sm,
    marginTop: rp.space.sm,
  },
  roleText: { flex: 1, fontSize: 15, lineHeight: 22, color: rp.color.text, fontWeight: "600" },
  rolePrefix: { color: rp.color.textMuted, fontWeight: "500" },

  bodyText: { fontSize: 15, lineHeight: 23, color: rp.color.text },
  helperText: { fontSize: 13, lineHeight: 18, color: rp.color.textMuted, marginTop: 2 },
  fieldLabel: { fontSize: 15, fontWeight: "600", color: rp.color.text },
  divider: { height: 1, backgroundColor: rp.color.divider, marginVertical: rp.space.lg },

  segment: {
    flexDirection: "row",
    backgroundColor: rp.color.surfaceAlt,
    borderRadius: rp.radius.md,
    padding: 3,
    marginTop: rp.space.md,
  },
  segmentBtn: {
    flex: 1,
    minHeight: rp.hit,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    borderRadius: rp.radius.md - 2,
  },
  segmentBtnActive: { backgroundColor: rp.color.primary },
  segmentText: { fontSize: 15, fontWeight: "600", color: rp.color.textMuted },
  segmentTextActive: { color: rp.color.onPrimary },

  switchRow: { flexDirection: "row", alignItems: "center", gap: rp.space.md },
  switchText: { flex: 1 },

  consentRow: { flexDirection: "row", alignItems: "flex-start", gap: rp.space.md, minHeight: rp.hit },
  requiredStar: { color: rp.color.danger, fontWeight: "700" },
  consentText: { flex: 1, fontSize: 15, lineHeight: 22, color: rp.color.text, paddingTop: 2 },

  footer: {
    padding: rp.space.lg,
    paddingBottom: rp.space.xl,
    backgroundColor: rp.color.surface,
    borderTopWidth: 1,
    borderTopColor: rp.color.divider,
  },
  startBtn: {
    minHeight: 52,
    borderRadius: rp.radius.lg,
    backgroundColor: rp.color.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  startBtnDisabled: { backgroundColor: rp.color.disabledBg },
  startBtnText: { fontSize: 17, fontWeight: "600", color: rp.color.onPrimary },
  startBtnTextDisabled: { color: rp.color.disabledText },
  footerHint: {
    textAlign: "center",
    fontSize: 13,
    color: rp.color.textMuted,
    marginTop: rp.space.sm,
  },

  // Tips sheet
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    backgroundColor: rp.color.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: rp.space.xl,
    paddingTop: rp.space.lg,
    paddingBottom: rp.space.xxl,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: rp.space.lg,
  },
  modalTitle: { flex: 1, fontSize: 20, fontWeight: "700", color: rp.color.text },
  modalCloseBtn: {
    width: rp.hit,
    height: rp.hit,
    borderRadius: rp.hit / 2,
    backgroundColor: rp.color.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
  },
  tipsList: { gap: rp.space.md, marginBottom: rp.space.xl },
  tipItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: rp.space.md,
    backgroundColor: rp.color.bg,
    borderRadius: rp.radius.md,
    padding: rp.space.md,
    borderWidth: 1,
    borderColor: rp.color.divider,
  },
  tipIcon: {
    width: 40,
    height: 40,
    borderRadius: rp.radius.md,
    backgroundColor: rp.color.primaryTint,
    alignItems: "center",
    justifyContent: "center",
  },
  tipContent: { flex: 1 },
  tipHeading: { fontSize: 15, fontWeight: "600", color: rp.color.text, marginBottom: 2 },
  tipBody: { fontSize: 14, lineHeight: 20, color: rp.color.textMuted },
  modalActionBtn: {
    minHeight: 50,
    borderRadius: rp.radius.md,
    backgroundColor: rp.color.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  modalActionBtnText: { color: rp.color.onPrimary, fontSize: 16, fontWeight: "600" },
});
