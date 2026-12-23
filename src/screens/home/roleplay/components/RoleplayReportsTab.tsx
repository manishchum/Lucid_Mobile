import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { RoleplaySession } from "../../../../api/roleplay";
import { BulletLinesText } from "../../../../components/reports/BulletLinesText";
import { tapMedium, tapSelect } from "../reportHaptics";
import { rp, DIFFICULTY_META, normalizeDifficulty, Difficulty } from "../theme";
import { formatDate, formatDuration, scoreTone } from "../reportTheme";
import { Accordion, Chevron, CountUp, PressableScale, Reveal, SkeletonBlock } from "./report/motion";
import Sparkline from "./report/Sparkline";

type Filter = "All" | Difficulty;
const FILTERS: Filter[] = ["All", "Easy", "Medium", "Hard"];

interface Props {
  sessions: RoleplaySession[];
  loading: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  /** Session to open and scroll to (deep link from the post-call summary). */
  highlightSessionId?: string;
  onOpenReport: (session: RoleplaySession) => void;
  onStart: () => void;
}

const scoreOf = (s: RoleplaySession): number | null => {
  const v = s.roleplay_assessments?.[0]?.overall_score;
  return typeof v === "number" ? v : null;
};

function StatTile({
  icon,
  label,
  value,
  suffix,
  color,
  tint,
  delay,
}: {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>["name"];
  label: string;
  value: number | null;
  suffix?: string;
  color: string;
  tint: string;
  delay: number;
}) {
  return (
    <View style={styles.statTile} accessible accessibilityLabel={`${label}: ${value === null ? "none" : value + (suffix || "")}`}>
      <View style={[styles.statIcon, { backgroundColor: tint }]}>
        <MaterialCommunityIcons name={icon} size={18} color={color} />
      </View>
      {value === null ? (
        <Text style={[styles.statValue, { color: rp.color.textSubtle }]}>—</Text>
      ) : (
        <CountUp value={value} suffix={suffix} delay={delay} style={[styles.statValue, { color }]} />
      )}
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function DifficultyChip({ value }: { value?: string }) {
  const d = normalizeDifficulty(value);
  const meta = DIFFICULTY_META[d];
  return (
    <View style={[styles.diffChip, { backgroundColor: meta.tint }]}>
      <MaterialCommunityIcons name={meta.icon as any} size={13} color={meta.color} />
      <Text style={[styles.diffText, { color: meta.color }]}>{d}</Text>
    </View>
  );
}

function SessionCard({
  session,
  open,
  index,
  onToggle,
  onOpenReport,
  onLayoutY,
}: {
  session: RoleplaySession;
  open: boolean;
  index: number;
  onToggle: () => void;
  onOpenReport: () => void;
  onLayoutY: (y: number) => void;
}) {
  const score = scoreOf(session);
  const tone = scoreTone(score ?? 0);
  const summary = session.roleplay_assessments?.[0]?.summary;
  const duration = formatDuration(session.duration_seconds);

  return (
    <Reveal index={index} style={styles.cardWrap} onLayout={(e) => onLayoutY(e.nativeEvent.layout.y)}>
      <View>
        <PressableScale
          onPress={onToggle}
          style={styles.card}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`${session.scenario_title || "Roleplay session"}, ${formatDate(session.started_at)}, score ${
            score ?? "not available"
          }. ${open ? "Collapse" : "Expand"} summary`}
        >
          <View style={styles.cardHead}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{session.scenario_title || "Roleplay session"}</Text>
              <View style={styles.metaRow}>
                <View style={styles.metaItem}>
                  <MaterialCommunityIcons name="calendar-blank-outline" size={14} color={rp.color.textSubtle} />
                  <Text style={styles.metaText}>{formatDate(session.started_at)}</Text>
                </View>
                {duration ? (
                  <View style={styles.metaItem}>
                    <MaterialCommunityIcons name="clock-outline" size={14} color={rp.color.textSubtle} />
                    <Text style={styles.metaText}>{duration}</Text>
                  </View>
                ) : null}
                <DifficultyChip value={session.scenario_difficulty} />
              </View>
            </View>

            <View style={styles.rightCol}>
              <View style={[styles.scorePill, { backgroundColor: score === null ? rp.color.surfaceAlt : tone.tint }]}>
                <Text style={[styles.scoreNum, { color: score === null ? rp.color.textSubtle : tone.color }]}>
                  {score === null ? "—" : Math.round(score)}
                </Text>
                {score !== null ? <Text style={[styles.scoreOf, { color: tone.color }]}>/100</Text> : null}
              </View>
              <Chevron open={open} color={rp.color.textSubtle} />
            </View>
          </View>

          <Accordion open={open}>
            <View style={styles.expanded}>
              <View style={styles.divider} />
              <Text style={styles.sectionLabel}>Summary</Text>
              {summary ? (
                <BulletLinesText
                  text={summary}
                  textColor={rp.color.textMuted}
                  bulletColor={tone.color}
                  textStyle={styles.summaryText}
                />
              ) : (
                <Text style={styles.noSummary}>No summary available for this session.</Text>
              )}

              <PressableScale
                onPress={() => {
                  tapMedium();
                  onOpenReport();
                }}
                haptic={false}
                style={[styles.viewBtn, { backgroundColor: tone.color }]}
                accessibilityRole="button"
                accessibilityLabel="View detailed report"
              >
                <Text style={styles.viewBtnText}>View detailed report</Text>
                <MaterialCommunityIcons name="arrow-right" size={18} color="#FFFFFF" />
              </PressableScale>
            </View>
          </Accordion>
        </PressableScale>
      </View>
    </Reveal>
  );
}

function LoadingState() {
  return (
    <View style={{ gap: 14 }}>
      <SkeletonBlock style={{ height: 150, borderRadius: 24 }} />
      <SkeletonBlock style={{ height: 36, width: "60%", borderRadius: 18 }} />
      <SkeletonBlock style={{ height: 96, borderRadius: 20 }} />
      <SkeletonBlock style={{ height: 96, borderRadius: 20 }} />
      <SkeletonBlock style={{ height: 96, borderRadius: 20 }} />
    </View>
  );
}

export default function RoleplayReportsTab({
  sessions,
  loading,
  refreshing,
  onRefresh,
  highlightSessionId,
  onOpenReport,
  onStart,
}: Props) {
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const cardY = useRef<Record<string, number>>({});
  const handledDeepLink = useRef(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("All");
  const [trendWidth, setTrendWidth] = useState(0);

  const stats = useMemo(() => {
    const scored = sessions.map(scoreOf).filter((v): v is number => v !== null);
    return {
      total: sessions.length,
      avg: scored.length ? Math.round(scored.reduce((a, b) => a + b, 0) / scored.length) : null,
      best: scored.length ? Math.round(Math.max(...scored)) : null,
    };
  }, [sessions]);

  // Oldest -> newest, last 10 scored sessions.
  const trend = useMemo(() => {
    const chronological = [...sessions].reverse().map(scoreOf).filter((v): v is number => v !== null);
    return chronological.slice(-10);
  }, [sessions]);
  const delta = trend.length >= 2 ? Math.round(trend[trend.length - 1] - trend[trend.length - 2]) : null;

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { All: sessions.length, Easy: 0, Medium: 0, Hard: 0 };
    sessions.forEach((s) => {
      c[normalizeDifficulty(s.scenario_difficulty)]++;
    });
    return c;
  }, [sessions]);

  const visible = useMemo(
    () => (filter === "All" ? sessions : sessions.filter((s) => normalizeDifficulty(s.scenario_difficulty) === filter)),
    [sessions, filter]
  );

  // Open + scroll to the session the user just completed.
  useEffect(() => {
    if (!highlightSessionId || handledDeepLink.current) return;
    if (!sessions.some((s) => s.id === highlightSessionId)) return;
    handledDeepLink.current = true;
    setOpenId(highlightSessionId);
    const t = setTimeout(() => {
      const y = cardY.current[highlightSessionId];
      if (typeof y === "number") scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
    }, 350);
    return () => clearTimeout(t);
  }, [highlightSessionId, sessions]);

  const toggle = useCallback((id: string) => setOpenId((cur) => (cur === id ? null : id)), []);

  const avgTone = scoreTone(stats.avg ?? 0);
  const bestTone = scoreTone(stats.best ?? 0);
  const trendTone = scoreTone(trend.length ? trend[trend.length - 1] : 0);

  return (
    <ScrollView
      ref={scrollRef}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[rp.color.primary]} />}
    >
      {loading ? (
        <LoadingState />
      ) : sessions.length === 0 ? (
        <Reveal style={styles.empty}>
          <View style={styles.emptyIcon}>
            <MaterialCommunityIcons name="account-voice" size={40} color={rp.color.primary} />
          </View>
          <Text style={styles.emptyTitle}>No role-play sessions yet</Text>
          <Text style={styles.emptyText}>Practice a scenario with the AI and your results will show up here.</Text>
          <PressableScale onPress={onStart} style={styles.ctaBtn} accessibilityRole="button">
            <Text style={styles.ctaText}>Start your first role-play</Text>
          </PressableScale>
        </Reveal>
      ) : (
        <>
          {/* ── Stats ───────────────────────────────────────────────────── */}
          <Reveal index={0}>
            <View style={styles.statsCard}>
              <View style={styles.statsRow}>
                <StatTile
                  icon="history"
                  label="Total sessions"
                  value={stats.total}
                  color={rp.color.primary}
                  tint={rp.color.primaryTint}
                  delay={100}
                />
                <View style={styles.statDivider} />
                <StatTile
                  icon="chart-line"
                  label="Average score"
                  value={stats.avg}
                  color={avgTone.color}
                  tint={avgTone.tint}
                  delay={200}
                />
                <View style={styles.statDivider} />
                <StatTile
                  icon="trophy-outline"
                  label="Best score"
                  value={stats.best}
                  color={bestTone.color}
                  tint={bestTone.tint}
                  delay={300}
                />
              </View>

              {trend.length >= 2 ? (
                <View style={styles.trendWrap}>
                  <View style={styles.trendHead}>
                    <Text style={styles.trendLabel}>Recent scores</Text>
                    {delta !== null ? (
                      <View style={[styles.deltaPill, { backgroundColor: delta >= 0 ? "#ECFDF5" : "#FEF2F2" }]}>
                        <MaterialCommunityIcons
                          name={delta >= 0 ? "trending-up" : "trending-down"}
                          size={14}
                          color={delta >= 0 ? "#047857" : "#B91C1C"}
                        />
                        <Text style={[styles.deltaText, { color: delta >= 0 ? "#047857" : "#B91C1C" }]}>
                          {delta >= 0 ? "+" : ""}
                          {delta} pts vs previous
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <View onLayout={(e) => setTrendWidth(Math.round(e.nativeEvent.layout.width))}>
                    {trendWidth > 0 ? <Sparkline values={trend} width={trendWidth} height={56} color={trendTone.color} /> : null}
                  </View>
                </View>
              ) : null}
            </View>
          </Reveal>

          {/* ── Filters ─────────────────────────────────────────────────── */}
          <Reveal index={1}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {FILTERS.filter((f) => f === "All" || counts[f] > 0).map((f) => {
                const active = filter === f;
                return (
                  <TouchableOpacity
                    key={f}
                    onPress={() => {
                      if (!active) tapSelect();
                      setFilter(f);
                      setOpenId(null);
                    }}
                    activeOpacity={0.8}
                    style={[styles.chip, active && styles.chipActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`${f} sessions, ${counts[f]}`}
                    hitSlop={{ top: 4, bottom: 4 }}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {f} <Text style={[styles.chipCount, active && styles.chipTextActive]}>{counts[f]}</Text>
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Reveal>

          <View style={styles.listHead}>
            <Text style={styles.listTitle} accessibilityRole="header">
              Practiced sessions
            </Text>
            {filter !== "All" ? (
              <Text style={styles.listMeta}>
                {visible.length} of {sessions.length}
              </Text>
            ) : null}
          </View>

          {/* ── Session cards ───────────────────────────────────────────── */}
          {visible.map((s, i) => (
            <SessionCard
              key={s.id}
              session={s}
              index={i + 2}
              open={openId === s.id}
              onToggle={() => toggle(s.id)}
              onOpenReport={() => onOpenReport(s)}
              onLayoutY={(y) => {
                cardY.current[s.id] = y;
              }}
            />
          ))}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: rp.space.lg, paddingBottom: 40, gap: rp.space.md },

  statsCard: {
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
  statsRow: { flexDirection: "row", alignItems: "stretch" },
  statTile: { flex: 1, alignItems: "center", gap: 6 },
  statIcon: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  statValue: { fontSize: 28, lineHeight: 34, fontWeight: "800", fontVariant: ["tabular-nums"] },
  statLabel: { fontSize: 12, fontWeight: "600", color: rp.color.textSubtle, textAlign: "center" },
  statDivider: { width: StyleSheet.hairlineWidth, backgroundColor: rp.color.border, marginVertical: 6 },

  trendWrap: {
    marginTop: rp.space.lg,
    paddingTop: rp.space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: rp.color.border,
  },
  trendHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6, flexWrap: "wrap", gap: 6 },
  trendLabel: { fontSize: 12, fontWeight: "700", letterSpacing: 0.4, textTransform: "uppercase", color: rp.color.textSubtle },
  deltaPill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, minHeight: 24, borderRadius: 12 },
  deltaText: { fontSize: 12, fontWeight: "700" },

  chipRow: { gap: rp.space.sm, paddingVertical: 2 },
  chip: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    justifyContent: "center",
    backgroundColor: rp.color.surface,
    borderWidth: 1,
    borderColor: rp.color.border,
  },
  chipActive: { backgroundColor: rp.color.primary, borderColor: rp.color.primary },
  chipText: { fontSize: 14, fontWeight: "600", color: rp.color.textMuted },
  chipCount: { fontWeight: "700", color: rp.color.textSubtle },
  chipTextActive: { color: rp.color.onPrimary },

  listHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginTop: rp.space.xs },
  listTitle: { fontSize: 18, fontWeight: "700", color: rp.color.text },
  listMeta: { fontSize: 13, color: rp.color.textSubtle },

  cardWrap: {},
  card: {
    padding: rp.space.lg,
    borderRadius: 20,
    backgroundColor: rp.color.surface,
    borderWidth: 1,
    borderColor: rp.color.divider,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 1,
  },
  cardHead: { flexDirection: "row", alignItems: "flex-start", gap: rp.space.md },
  cardTitle: { fontSize: 16, lineHeight: 22, fontWeight: "700", color: rp.color.text },
  metaRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, marginTop: 8 },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaText: { fontSize: 13, color: rp.color.textMuted },
  diffChip: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, minHeight: 24, borderRadius: 12 },
  diffText: { fontSize: 12, fontWeight: "700" },
  rightCol: { alignItems: "center", gap: 6 },
  scorePill: { minWidth: 52, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 14, alignItems: "center" },
  scoreNum: { fontSize: 20, lineHeight: 24, fontWeight: "800", fontVariant: ["tabular-nums"] },
  scoreOf: { fontSize: 10, fontWeight: "600", marginTop: -2 },

  expanded: { paddingTop: rp.space.md },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: rp.color.border, marginBottom: rp.space.md },
  sectionLabel: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.4,
    textTransform: "uppercase",
    color: rp.color.textSubtle,
    marginBottom: rp.space.sm,
  },
  summaryText: { fontSize: 14, lineHeight: 21 },
  noSummary: { fontSize: 14, color: rp.color.textSubtle },
  viewBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 48,
    marginTop: rp.space.lg,
    borderRadius: 14,
  },
  viewBtnText: { fontSize: 15, fontWeight: "700", color: "#FFFFFF" },

  empty: { alignItems: "center", paddingVertical: 56, paddingHorizontal: rp.space.xl },
  emptyIcon: {
    width: 84,
    height: 84,
    borderRadius: 42,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: rp.color.primaryTint,
    marginBottom: rp.space.lg,
  },
  emptyTitle: { fontSize: 18, fontWeight: "700", color: rp.color.text, textAlign: "center" },
  emptyText: { marginTop: 6, fontSize: 14, lineHeight: 21, color: rp.color.textMuted, textAlign: "center" },
  ctaBtn: {
    marginTop: rp.space.xl,
    minHeight: 48,
    paddingHorizontal: rp.space.xl,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: rp.color.primary,
  },
  ctaText: { fontSize: 15, fontWeight: "700", color: rp.color.onPrimary },
});
