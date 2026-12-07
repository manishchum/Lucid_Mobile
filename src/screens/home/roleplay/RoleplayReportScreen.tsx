import React, { useEffect, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  BackHandler,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { CommonActions, StackActions } from "@react-navigation/native";
import { RoleplayAssessment, RoleplaySession } from "../../../api/roleplay";
import { STACK_ROUTES, APP_ROUTES } from "../../../navigations/Routes";
import { useFeatureGating, FEATURES } from "../../../hooks/useFeatureGating";
import { eventBus } from "../../../utils/EventBus";
import { BulletLinesText } from "../../../components/reports/BulletLinesText";
import { rp } from "./theme";
import ScoreRing, { PASS_MARK } from "./components/ScoreRing";
import RoleplayFullReport from "./components/RoleplayFullReport";

/**
 * Quick post-call summary: score, short summary and two exits.
 * The full report (breakdown, recommendations, transcript) lives on the Reports screen.
 */
/**
 * Two views share this route:
 *  - quick summary right after a call (`quick: true`), see QuickReport
 *  - the full assessment when opened from the Reports screen (default)
 */
export default function RoleplayReportScreen(props: { route: any; navigation: any }) {
  return props.route.params?.quick ? <QuickReport {...props} /> : <RoleplayFullReport {...props} />;
}

function QuickReport({ route, navigation }: { route: any; navigation: any }) {
  const session: RoleplaySession | undefined = route.params?.session;
  const assessment: RoleplayAssessment | undefined =
    route.params?.assessment || session?.roleplay_assessments?.[0];
  const sessionId: string | undefined = route.params?.sessionId || session?.id;

  const { hasFeature, addonsKnown } = useFeatureGating();
  useEffect(() => {
    if (addonsKnown && !hasFeature(FEATURES.ROLE_PLAY)) {
      navigation.navigate(APP_ROUTES.HOME);
    }
  }, [addonsKnown, hasFeature, navigation]);

  const score = Math.round(assessment?.overall_score ?? 0);
  const passed = score >= PASS_MARK;
  const summary = assessment?.summary || "No summary available for this session.";

  const handleBackToScenarios = useCallback(() => {
    eventBus.emit("refresh_roleplay");
    const routes = navigation.getState?.()?.routes || [];
    const hasRoleplay = routes.some((r: any) => r.name === STACK_ROUTES.ROLEPLAY);

    if (hasRoleplay) {
      navigation.dispatch(StackActions.popTo(STACK_ROUTES.ROLEPLAY));
    } else if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.navigate(STACK_ROUTES.ROLEPLAY as never);
    }
  }, [navigation]);

  // Open this exact session in the Reports screen. Home is a tab inside the first stack route,
  // so reset to [that first route, Reports]: Back then behaves exactly as if the user had
  // opened Reports normally (it returns to Home).
  const handleViewReport = useCallback(() => {
    eventBus.emit("refresh_roleplay");
    const rootRouteName = navigation.getState?.()?.routes?.[0]?.name;
    const params = { tab: "roleplay", roleplaySessionId: sessionId };
    if (!rootRouteName) {
      navigation.navigate(APP_ROUTES.REPORTS as never, params as never);
      return;
    }
    navigation.dispatch(
      CommonActions.reset({
        index: 1,
        routes: [{ name: rootRouteName }, { name: APP_ROUTES.REPORTS, params }],
      })
    );
  }, [navigation, sessionId]);

  // Hardware back must not reveal the finished session or config screens.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      handleBackToScenarios();
      return true;
    });
    return () => sub.remove();
  }, [handleBackToScenarios]);

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
      <StatusBar barStyle="dark-content" backgroundColor={rp.color.bg} />

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        <Text style={styles.eyebrow}>Session complete</Text>
        <Text style={styles.title} accessibilityRole="header" numberOfLines={3}>
          {session?.scenario_title || "Roleplay"}
        </Text>

        <View style={styles.card}>
          <ScoreRing score={score} />

          <View
            style={[
              styles.badge,
              {
                backgroundColor: passed ? rp.color.successTint : rp.color.dangerTint,
              },
            ]}
          >
            <MaterialCommunityIcons
              name={passed ? "check-circle" : "alert-circle"}
              size={16}
              color={passed ? rp.color.success : rp.color.danger}
            />
            <Text style={[styles.badgeText, { color: passed ? rp.color.success : rp.color.danger }]}>
              {passed ? "Passed" : "Needs more practice"}
            </Text>
          </View>

          <View style={styles.divider} />

          <Text style={styles.sectionLabel} accessibilityRole="header">
            Summary
          </Text>
          {/* The card centers its children; without stretch the bullet text collapses to zero width. */}
          <View style={styles.summaryBody}>
            <BulletLinesText
              text={summary}
              textColor={rp.color.textMuted}
              bulletColor={rp.color.primary}
              textStyle={styles.summaryText}
            />
          </View>
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={handleViewReport}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="View full report"
        >
          <MaterialCommunityIcons name="file-chart-outline" size={20} color={rp.color.onPrimary} />
          <Text style={styles.primaryBtnText}>View Full Report</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.secondaryBtn}
          onPress={handleBackToScenarios}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Back to scenarios"
        >
          <Text style={styles.secondaryBtnText}>Back to Scenarios</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: rp.color.bg },
  content: {
    flexGrow: 1,
    paddingHorizontal: rp.space.xl,
    paddingTop: rp.space.xxl,
    paddingBottom: rp.space.lg,
  },
  eyebrow: {
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: rp.color.primary,
    textAlign: "center",
  },
  title: {
    marginTop: rp.space.xs,
    marginBottom: rp.space.xl,
    fontSize: 22,
    lineHeight: 28,
    fontWeight: "700",
    color: rp.color.text,
    textAlign: "center",
  },
  card: {
    alignItems: "center",
    padding: rp.space.xl,
    borderRadius: 24,
    backgroundColor: rp.color.surface,
    borderWidth: 1,
    borderColor: rp.color.divider,
  },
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
  divider: {
    alignSelf: "stretch",
    height: StyleSheet.hairlineWidth,
    backgroundColor: rp.color.border,
    marginVertical: rp.space.xl,
  },
  sectionLabel: {
    alignSelf: "flex-start",
    marginBottom: rp.space.sm,
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.4,
    textTransform: "uppercase",
    color: rp.color.textSubtle,
  },
  summaryBody: { alignSelf: "stretch" },
  summaryText: { fontSize: 15, lineHeight: 23 },

  footer: {
    paddingHorizontal: rp.space.xl,
    paddingTop: rp.space.md,
    paddingBottom: rp.space.md,
    gap: rp.space.sm,
    backgroundColor: rp.color.bg,
  },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: rp.space.sm,
    minHeight: 52,
    borderRadius: rp.radius.lg,
    backgroundColor: rp.color.primary,
  },
  primaryBtnText: { fontSize: 16, fontWeight: "700", color: rp.color.onPrimary },
  secondaryBtn: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
    borderRadius: rp.radius.lg,
  },
  secondaryBtnText: { fontSize: 15, fontWeight: "600", color: rp.color.primary },
});
