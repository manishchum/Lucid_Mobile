import React, { useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, StatusBar, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { RoleplayAssessment, RoleplaySession } from "../../../../api/roleplay";
import { APP_ROUTES } from "../../../../navigations/Routes";
import { useFeatureGating, FEATURES } from "../../../../hooks/useFeatureGating";
import { BulletLinesText } from "../../../../components/reports/BulletLinesText";
import { tapLight } from "../reportHaptics";
import { rp, DIFFICULTY_META, normalizeDifficulty } from "../theme";
import { PASS_MARK, formatDate, formatDuration, parseParams, scoreTone } from "../reportTheme";
import ScoreRing from "./ScoreRing";
import RadarChart from "./report/RadarChart";
import { Accordion, AnimatedBar, Chevron, CountUp, PressableScale, Reveal } from "./report/motion";

const YOU_COLOR = "#7C3AED";
const AI_COLOR = "#94A3B8";

const toRecommendations = (raw: any): string[] =>
  (Array.isArray(raw) ? raw : [])
    .map((r) => (typeof r === "string" ? r : r?.text || r?.recommendation || ""))
    .filter((r) => !!String(r).trim());

/** Same thresholds and wording as the web report. */
const paceInfo = (wpm?: number) => {
  if (wpm === undefined || wpm === null || (wpm >= 110 && wpm <= 165)) {
    return {
      label: "Optimal Cadence",
      color: rp.color.success,
      bg: rp.color.successTint,
      advice: "Great speaking pace! Your cadence allows clear pronunciation and active listener comprehension.",
    };
  }
  if (wpm < 110) {
    return {
      label: "Deliberate / Measured",
      color: rp.color.warning,
      bg: rp.color.warningTint,
      advice: "A slightly more energetic pace can help keep the dialogue engaging and proactive.",
    };
  }
  return {
    label: "Rapid Pace",
    color: rp.color.danger,
    bg: rp.color.dangerTint,
    advice: "Consider slowing down slightly on key objection points to ensure maximum clarity.",
  };
};

function SectionTitle({
  icon,
  title,
  color = rp.color.primary,
}: {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>["name"];
  title: string;
  color?: string;
}) {
  return (
    <View style={styles.sectionTitleRow}>
      <View style={[styles.sectionIcon, { backgroundColor: color + "1A" }]}>
        <MaterialCommunityIcons name={icon} size={18} color={color} />
      </View>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {title}
      </Text>
    </View>
  );
}

/** Full assessment: header, summary, conversational dynamics, skill radar, breakdown, tips, transcript. */
export default function RoleplayFullReport({ route, navigation }: { route: any; navigation: any }) {
  const session: RoleplaySession | undefined = route.params?.session;
  const assessment: RoleplayAssessment | undefined =
    route.params?.assessment || session?.roleplay_assessments?.[0];

  const { hasFeature, addonsKnown } = useFeatureGating();
  useEffect(() => {
    if (addonsKnown && !hasFeature(FEATURES.ROLE_PLAY)) navigation.navigate(APP_ROUTES.HOME);
  }, [addonsKnown, hasFeature, navigation]);

  const { width } = useWindowDimensions();
  const [showTranscript, setShowTranscript] = useState(false);
  const [openSkill, setOpenSkill] = useState<number | null>(null); // only one skill open at a time

  const score = Math.round(assessment?.overall_score ?? 0);
  const tone = scoreTone(score);
  const passed = score >= PASS_MARK;
  const params = useMemo(() => parseParams(assessment?.parameters), [assessment]);
  const recommendations = toRecommendations(assessment?.recommendations);
  const transcript = (session?.conversation_transcript || []).filter((m) => m?.text?.trim());
  const metrics = assessment?.metrics || null;
  const duration = formatDuration(session?.duration_seconds ?? metrics?.duration_seconds);
  const difficulty = normalizeDifficulty(session?.scenario_difficulty);
  const diffMeta = DIFFICULTY_META[difficulty];
  const pace = paceInfo(metrics?.words_per_minute);
  const youPct = Math.min(100, Math.max(0, metrics?.user_talk_percent ?? 0));
  const aiPct = Math.min(100, Math.max(0, metrics?.ai_talk_percent ?? 0));

  const strongest = params.length >= 2 ? params.reduce((a, b) => (b.score > a.score ? b : a)) : null;
  const weakest = params.length >= 2 ? params.reduce((a, b) => (b.score < a.score ? b : a)) : null;
  const showInsights = !!strongest && !!weakest && strongest.score !== weakest.score;

  const radarSize = Math.min(width - rp.space.lg * 2 - rp.space.lg * 2, 380);

  const goBack = () => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate(APP_ROUTES.HOME));

  let section = 0;

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <StatusBar barStyle="dark-content" backgroundColor={rp.color.bg} />
      {/* A wash of the score's colour behind the header */}
      <LinearGradient colors={[tone.glow + "33", rp.color.bg]} style={styles.wash} pointerEvents="none" />

      <View style={styles.navBar}>
        <PressableScale
          onPress={goBack}
          haptic={false}
          containerStyle={styles.navBtn}
          style={styles.navBtnInner}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <MaterialCommunityIcons name="arrow-left" size={22} color={rp.color.text} />
        </PressableScale>
        <Text style={styles.navTitle} accessibilityRole="header">
          Detailed report
        </Text>
        <View style={styles.navBtn} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* ── Header: title, date, duration, difficulty, score ────────────── */}
        <Reveal index={section++} style={[styles.card, styles.hero]}>
          <Text style={styles.heroTitle} numberOfLines={3}>
            {session?.scenario_title || "Roleplay"}
          </Text>

          <View style={styles.metaRow}>
            <View style={styles.metaItem}>
              <MaterialCommunityIcons name="calendar-blank-outline" size={15} color={rp.color.textSubtle} />
              <Text style={styles.metaText}>{formatDate(session?.started_at, true)}</Text>
            </View>
            {duration ? (
              <View style={styles.metaItem}>
                <MaterialCommunityIcons name="clock-outline" size={15} color={rp.color.textSubtle} />
                <Text style={styles.metaText}>{duration}</Text>
              </View>
            ) : null}
            <View style={[styles.diffChip, { backgroundColor: diffMeta.tint }]}>
              <MaterialCommunityIcons name={diffMeta.icon as any} size={13} color={diffMeta.color} />
              <Text style={[styles.diffText, { color: diffMeta.color }]}>{difficulty}</Text>
            </View>
          </View>

          <View style={styles.ringWrap}>
            <ScoreRing score={score} size={148} strokeWidth={11} />
          </View>

          <View style={[styles.badge, { backgroundColor: passed ? rp.color.successTint : rp.color.dangerTint }]}>
            <MaterialCommunityIcons
              name={passed ? "check-circle" : "alert-circle"}
              size={16}
              color={passed ? rp.color.success : rp.color.danger}
            />
            <Text style={[styles.badgeText, { color: passed ? rp.color.success : rp.color.danger }]}>
              {passed ? "Passed" : "Needs more practice"}
            </Text>
          </View>
        </Reveal>

        {/* ── Summary ─────────────────────────────────────────────────────── */}
        {assessment?.summary ? (
          <Reveal index={section++} style={styles.card}>
            <SectionTitle icon="text-box-outline" title="Summary" color={tone.color} />
            <BulletLinesText
              text={assessment.summary}
              textColor={rp.color.textMuted}
              bulletColor={tone.color}
              textStyle={styles.bodyText}
            />
          </Reveal>
        ) : null}

        {/* ── Conversational dynamics ─────────────────────────────────────── */}
        {metrics ? (
          <Reveal index={section++} style={styles.card}>
            <SectionTitle icon="pulse" title="Conversational Dynamics" />

            <View style={styles.subCard}>
              <View style={styles.subHead}>
                <View style={styles.subTitleRow}>
                  <MaterialCommunityIcons name="microphone-outline" size={16} color={YOU_COLOR} />
                  <Text style={styles.subTitle}>Talk-to-Listen Ratio</Text>
                </View>
                <Text style={styles.subMeta}>Learner vs AI</Text>
              </View>

              <View accessible accessibilityLabel={`You spoke ${youPct} percent, AI ${aiPct} percent`}>
                <AnimatedBar percent={youPct} color={YOU_COLOR} trackColor={AI_COLOR} height={10} delay={400} />
              </View>

              <View style={styles.legendRow}>
                <View style={styles.legendItem}>
                  <View style={[styles.dot, { backgroundColor: YOU_COLOR }]} />
                  <Text style={styles.legendText}>You ({youPct}%)</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.dot, { backgroundColor: AI_COLOR }]} />
                  <Text style={styles.legendText}>AI Avatar ({aiPct}%)</Text>
                </View>
              </View>

              {typeof metrics.user_word_count === "number" ? (
                <Text style={styles.wordsLine}>
                  Spoke <Text style={styles.strong}>{metrics.user_word_count}</Text> words
                  {typeof metrics.ai_word_count === "number" ? (
                    <>
                      {" "}
                      vs <Text style={styles.strong}>{metrics.ai_word_count}</Text> words by partner
                    </>
                  ) : null}
                  .
                </Text>
              ) : null}
            </View>

            <View style={[styles.subCard, { marginTop: rp.space.md }]}>
              <View style={styles.subHead}>
                <View style={styles.subTitleRow}>
                  <MaterialCommunityIcons name="speedometer" size={16} color={rp.color.primary} />
                  <Text style={styles.subTitle}>Speaking Pace</Text>
                </View>
                {metrics.words_per_minute !== undefined ? (
                  <View style={[styles.paceBadge, { backgroundColor: pace.bg }]}>
                    <Text style={[styles.paceBadgeText, { color: pace.color }]}>{pace.label}</Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.wpmRow}>
                {metrics.words_per_minute !== undefined ? (
                  <CountUp value={metrics.words_per_minute} delay={300} style={styles.wpmValue} />
                ) : (
                  <Text style={styles.wpmValue}>N/A</Text>
                )}
                <Text style={styles.wpmUnit}>words per min (WPM)</Text>
              </View>
              <Text style={styles.paceAdvice}>{pace.advice}</Text>
            </View>
          </Reveal>
        ) : null}

        {/* ── Composition graph (radar) ───────────────────────────────────── */}
        {params.length >= 3 ? (
          <Reveal index={section++} style={styles.card}>
            <SectionTitle icon="radar" title="Skill composition" color={tone.color} />
            <RadarChart
              axes={params.map((p) => ({ label: p.name, value: p.score }))}
              size={radarSize}
              color={tone.color}
              glow={tone.glow}
              center={
                <View style={{ alignItems: "center" }}>
                  <CountUp value={score} delay={250} duration={950} style={[styles.radarScore, { color: tone.color }]} />
                  <Text style={styles.radarSub}>overall</Text>
                </View>
              }
            />
            {showInsights && strongest && weakest ? (
              <View style={styles.insights}>
                <View style={[styles.insight, { backgroundColor: "#ECFDF5" }]}>
                  <MaterialCommunityIcons name="arrow-up-bold-circle-outline" size={18} color="#047857" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.insightLabel}>Strongest</Text>
                    <Text style={styles.insightValue} numberOfLines={2}>
                      {strongest.name} · {Math.round(strongest.score)}%
                    </Text>
                  </View>
                </View>
                <View style={[styles.insight, { backgroundColor: "#FFFBEB" }]}>
                  <MaterialCommunityIcons name="target" size={18} color="#B45309" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.insightLabel}>Focus on</Text>
                    <Text style={styles.insightValue} numberOfLines={2}>
                      {weakest.name} · {Math.round(weakest.score)}%
                    </Text>
                  </View>
                </View>
              </View>
            ) : null}
          </Reveal>
        ) : null}

        {/* ── Score breakdown (one skill open at a time) ──────────────────── */}
        {params.length > 0 ? (
          <Reveal index={section++} style={styles.card}>
            <SectionTitle icon="chart-bar" title="Score breakdown" />
            {params.map((p, i) => {
              const t = scoreTone(p.score);
              const open = openSkill === i;
              return (
                <View key={`${p.name}-${i}`} style={[styles.skill, i > 0 && styles.skillDivider]}>
                  <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={() => {
                      tapLight();
                      setOpenSkill(open ? null : i);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: open }}
                    accessibilityLabel={`${p.name}, ${Math.round(p.score)} percent. ${open ? "Hide" : "Show"} feedback`}
                    style={styles.skillHead}
                  >
                    <View style={{ flex: 1 }}>
                      <View style={styles.skillTop}>
                        <Text style={styles.skillName}>{p.name}</Text>
                        <Text style={[styles.skillScore, { color: t.color }]}>{Math.round(p.score)}%</Text>
                      </View>
                      <AnimatedBar
                        percent={p.score}
                        color={t.color}
                        trackColor={rp.color.surfaceAlt}
                        height={8}
                        delay={300 + i * 90}
                      />
                    </View>
                    <Chevron open={open} color={rp.color.textSubtle} />
                  </TouchableOpacity>

                  <Accordion open={open}>
                    <View style={styles.skillBody}>
                      {p.feedback ? (
                        <BulletLinesText
                          text={p.feedback}
                          textColor={rp.color.textMuted}
                          bulletColor={t.color}
                          textStyle={styles.feedbackText}
                        />
                      ) : (
                        <Text style={styles.noFeedback}>No written feedback for this skill.</Text>
                      )}
                    </View>
                  </Accordion>
                </View>
              );
            })}
          </Reveal>
        ) : null}

        {/* ── What to work on ─────────────────────────────────────────────── */}
        {recommendations.length > 0 ? (
          <Reveal index={section++} style={styles.card}>
            <SectionTitle icon="flag-outline" title="What to work on" color={rp.color.warning} />
            {recommendations.map((r, i) => (
              <View key={i} style={styles.recRow}>
                <View style={styles.recNum}>
                  <Text style={styles.recNumText}>{i + 1}</Text>
                </View>
                <Text style={styles.recText}>{r}</Text>
              </View>
            ))}
          </Reveal>
        ) : null}

        {/* ── Transcript ──────────────────────────────────────────────────── */}
        {transcript.length > 0 ? (
          <Reveal index={section++} style={styles.card}>
            <TouchableOpacity
              style={styles.transcriptToggle}
              onPress={() => {
                tapLight();
                setShowTranscript((v) => !v);
              }}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ expanded: showTranscript }}
              accessibilityLabel={showTranscript ? "Hide transcript" : "Show transcript"}
            >
              <View style={{ flex: 1 }}>
                <SectionTitle icon="message-text-outline" title={`Transcript (${transcript.length})`} />
              </View>
              <Chevron open={showTranscript} color={rp.color.textSubtle} />
            </TouchableOpacity>

            <Accordion open={showTranscript}>
              <View style={{ paddingTop: rp.space.md, gap: rp.space.sm }}>
                {transcript.map((m, i) => {
                  const isUser = m.role === "user";
                  return (
                    <View key={i} style={[styles.bubble, isUser ? styles.bubbleUser : styles.bubbleAi]}>
                      <Text style={[styles.bubbleRole, { color: isUser ? rp.color.primary : rp.color.textSubtle }]}>
                        {isUser ? "You" : "AI Role Play"}
                      </Text>
                      <Text style={styles.bubbleText}>{m.text}</Text>
                    </View>
                  );
                })}
              </View>
            </Accordion>
          </Reveal>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: rp.color.bg },
  wash: { position: "absolute", top: 0, left: 0, right: 0, height: 360 },
  navBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: rp.space.md,
    minHeight: 52,
  },
  navBtn: { width: rp.hit, height: rp.hit },
  navBtnInner: { width: rp.hit, height: rp.hit, justifyContent: "center", alignItems: "center" },
  navTitle: { fontSize: 17, fontWeight: "700", color: rp.color.text },
  content: { padding: rp.space.lg, paddingBottom: rp.space.xxl, gap: rp.space.md },

  card: {
    padding: rp.space.lg,
    borderRadius: 24,
    backgroundColor: rp.color.surface,
    borderWidth: 1,
    borderColor: rp.color.divider,
    shadowColor: "#4F46E5",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.07,
    shadowRadius: 16,
    elevation: 2,
  },
  hero: { alignItems: "center", paddingVertical: rp.space.xl },
  heroTitle: { fontSize: 22, lineHeight: 28, fontWeight: "800", color: rp.color.text, textAlign: "center" },
  metaRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: 12, marginTop: rp.space.md },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaText: { fontSize: 13, color: rp.color.textMuted },
  diffChip: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, minHeight: 24, borderRadius: 12 },
  diffText: { fontSize: 12, fontWeight: "700" },
  ringWrap: { marginTop: rp.space.xl },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: rp.space.lg,
    paddingHorizontal: rp.space.md,
    minHeight: 32,
    borderRadius: rp.radius.pill,
  },
  badgeText: { fontSize: 14, fontWeight: "700" },

  sectionTitleRow: { flexDirection: "row", alignItems: "center", gap: rp.space.sm, marginBottom: rp.space.md },
  sectionIcon: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  sectionTitle: { flexShrink: 1, fontSize: 17, fontWeight: "700", color: rp.color.text },
  bodyText: { fontSize: 15, lineHeight: 23 },

  subCard: { padding: rp.space.md, borderRadius: 16, backgroundColor: rp.color.bg, borderWidth: 1, borderColor: rp.color.divider },
  subHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: rp.space.sm, marginBottom: rp.space.md },
  subTitleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  subTitle: { fontSize: 15, fontWeight: "700", color: rp.color.text },
  subMeta: { fontSize: 13, color: rp.color.textSubtle },
  legendRow: { flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", gap: rp.space.sm, marginTop: rp.space.sm },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 13, color: rp.color.textMuted },
  wordsLine: {
    marginTop: rp.space.md,
    paddingTop: rp.space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: rp.color.border,
    fontSize: 13,
    color: rp.color.textMuted,
  },
  strong: { fontWeight: "700", color: rp.color.text },
  paceBadge: { paddingHorizontal: rp.space.md, minHeight: 26, borderRadius: rp.radius.pill, justifyContent: "center" },
  paceBadgeText: { fontSize: 12, fontWeight: "700" },
  wpmRow: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  wpmValue: { fontSize: 34, lineHeight: 40, fontWeight: "800", color: rp.color.text, fontVariant: ["tabular-nums"] },
  wpmUnit: { fontSize: 14, fontWeight: "500", color: rp.color.textSubtle },
  paceAdvice: { marginTop: rp.space.sm, fontSize: 14, lineHeight: 21, color: rp.color.textMuted },

  radarScore: { fontSize: 36, lineHeight: 40, fontWeight: "800", fontVariant: ["tabular-nums"] },
  radarSub: { fontSize: 12, fontWeight: "600", color: rp.color.textSubtle, marginTop: -2 },
  insights: { flexDirection: "row", gap: rp.space.sm, marginTop: rp.space.md },
  insight: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, padding: rp.space.md, borderRadius: 14 },
  insightLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 0.4, textTransform: "uppercase", color: rp.color.textSubtle },
  insightValue: { fontSize: 13, fontWeight: "700", color: rp.color.text, marginTop: 1 },

  skill: { paddingVertical: rp.space.xs },
  skillDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: rp.color.border, marginTop: rp.space.xs, paddingTop: rp.space.sm },
  skillHead: { flexDirection: "row", alignItems: "center", gap: rp.space.md, minHeight: rp.hit, paddingVertical: rp.space.xs },
  skillTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
  skillName: { flex: 1, fontSize: 15, fontWeight: "600", color: rp.color.text, paddingRight: rp.space.sm },
  skillScore: { fontSize: 15, fontWeight: "700", fontVariant: ["tabular-nums"] },
  skillBody: { paddingTop: rp.space.xs, paddingBottom: rp.space.sm },
  feedbackText: { fontSize: 14, lineHeight: 21 },
  noFeedback: { fontSize: 14, color: rp.color.textSubtle },

  recRow: { flexDirection: "row", alignItems: "flex-start", gap: rp.space.md, marginBottom: rp.space.md },
  recNum: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: rp.color.warningTint },
  recNumText: { fontSize: 12, fontWeight: "800", color: rp.color.warning },
  recText: { flex: 1, fontSize: 15, lineHeight: 22, color: rp.color.textMuted },

  transcriptToggle: { flexDirection: "row", alignItems: "center", minHeight: rp.hit },
  bubble: { padding: rp.space.md, borderRadius: 14 },
  bubbleUser: { backgroundColor: rp.color.primaryTint },
  bubbleAi: { backgroundColor: rp.color.surfaceAlt },
  bubbleRole: { fontSize: 12, fontWeight: "700", letterSpacing: 0.3, marginBottom: 2 },
  bubbleText: { fontSize: 15, lineHeight: 22, color: rp.color.text },
});
