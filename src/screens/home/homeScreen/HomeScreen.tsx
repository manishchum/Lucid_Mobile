import React from "react";
import { friendlyError } from "../../../utils/friendlyError";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  StatusBar,
  KeyboardAvoidingView,
  Platform,
  Animated,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useFocusEffect } from "@react-navigation/native";
import Svg, { Circle } from "react-native-svg";
import { useAuth } from "../../../contex/AuthContext";
import { useNotifications } from "../../../contex/NotificationContext";
import { useActiveSprint } from "../../../contex/ActiveSprintContext";
import { useGetUserByPhone, useGetDashboardSummary } from "../../../api/users";
import { eventBus } from "../../../utils/EventBus";
import { useRealtimeSubscription } from "../../../hooks/useRealtimeSubscription";
import createStyles from "./style";
import { useScreenProtection } from "../../../hooks/security/useScreenProtection";
import ScreenRecordingGuard from "../../../components/security/ScreenRecordingGuard";
import AssignedSection from "../components/AssignedSection";
import RefreshSpinner from "../../../components/pullToRefresh/RefreshSpinner";
import { homePerfMeter } from "../../../utils/homePerformanceMeter";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const ProgressRing = ({
  percentage,
  refreshKey = 0,
}: {
  percentage: number;
  refreshKey?: number;
}) => {
  const size = 72;
  const strokeWidth = 7;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  const validPercentage = Math.min(Math.max(percentage || 0, 0), 100);
  const animatedVal = React.useRef(new Animated.Value(0)).current;
  const [displayPercentage, setDisplayPercentage] = React.useState(0);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      animatedVal.setValue(0);
      Animated.timing(animatedVal, {
        toValue: validPercentage,
        duration: 850,
        useNativeDriver: false,
      }).start();
    }, 120);

    const listenerId = animatedVal.addListener(({ value }) => {
      setDisplayPercentage(Math.round(value));
    });

    return () => {
      clearTimeout(timer);
      animatedVal.removeListener(listenerId);
    };
  }, [validPercentage, refreshKey, animatedVal]);

  const strokeDashoffset = animatedVal.interpolate({
    inputRange: [0, 100],
    outputRange: [circumference, 0],
    extrapolate: "clamp",
  });

  return (
    <View
      style={{
        width: size,
        height: size,
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <Svg width={size} height={size}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="#F1F5F9"
          strokeWidth={strokeWidth}
          fill="none"
        />
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="#10B981"
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          fill="none"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <View
        style={{
          position: "absolute",
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        <Text style={{ fontSize: 13, fontWeight: "800", color: "#0F172A" }}>
          {displayPercentage}%
        </Text>
      </View>
    </View>
  );
};

const AnimatedStatVal = ({
  value,
  refreshKey = 0,
}: {
  value: number;
  refreshKey?: number;
}) => {
  const animatedVal = React.useRef(new Animated.Value(0)).current;
  const [displayVal, setDisplayVal] = React.useState(0);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      animatedVal.setValue(0);
      Animated.timing(animatedVal, {
        toValue: value || 0,
        duration: 750,
        useNativeDriver: false,
      }).start();
    }, 120);

    const listenerId = animatedVal.addListener(({ value: v }) => {
      setDisplayVal(Math.round(v));
    });

    return () => {
      clearTimeout(timer);
      animatedVal.removeListener(listenerId);
    };
  }, [value, refreshKey, animatedVal]);

  return <Text style={styles.statVal}>{displayVal}</Text>;
};

const getGreeting = (): string => {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning,";
  if (hour < 17) return "Good afternoon,";
  return "Good evening,";
}

const styles = createStyles();

// ── Main screen ────────────────────────────────────────────────────────────────
export default function HomeScreen({ navigation, route }: { navigation: any; route?: any }) {
  const {
    cachedUser,
    phoneNumber,
    notificationsSkipped,
    clearNotificationsSkipped,
  } = useAuth();
  const { hasNotificationPermission, requestNotificationPermission } =
    useNotifications();
  const [notifBannerDismissed, setNotifBannerDismissed] = React.useState(false);
  const initialTab = route?.params?.initialTab;

  // ── Screen capture protection (blocks screenshots + recording) ──────────────
  const { isRecording } = useScreenProtection({ tag: "HomeScreen" });

  React.useEffect(() => {
    homePerfMeter.markHomeScreenMount();
  }, []);

  const resolvedUserId = cachedUser?.userId ?? null;
  const resolvedPhone = cachedUser?.phone ?? phoneNumber ?? null;

  const { user: fetchedUser, isLoading: userLoading } = useGetUserByPhone(
    resolvedUserId ? null : resolvedPhone,
  );

  const user = cachedUser
    ? {
        user_id: cachedUser.userId,
        name: cachedUser.name,
        email: cachedUser.email,
        phone: cachedUser.phone,
        company_id: cachedUser.companyId,
        function_id: cachedUser.function_id,
        sub_function_id: cachedUser.sub_function_id,
        manager_id: cachedUser.managerId,
        is_active: cachedUser.isActive,
        position: null,
      }
    : fetchedUser;

  const userId = user?.user_id ?? resolvedUserId;
  const companyId = user?.company_id ?? cachedUser?.companyId ?? null;

  const {
    dashboardData,
    resolvedPlanCards,
    stats,
    isLoading: dashboardLoading,
    error: dashboardError,
    refetch,
  } = useGetDashboardSummary(userId ?? null, companyId ?? null);

  // Keep the Sprint screen's snapshot in sync
  const { activeSprint, setActiveSprint } = useActiveSprint();
  React.useEffect(() => {
    if (!activeSprint) return;
    const matchingCard = resolvedPlanCards.find(
      (c) => c.planKey === activeSprint.planId,
    );
    if (!matchingCard) return;

    const titlesChanged = matchingCard.modules.some(
      (m, i) => m.title !== activeSprint.modules[i]?.title,
    );
    if (titlesChanged) {
      setActiveSprint({
        ...activeSprint,
        modules: matchingCard.modules,
        processedModuleIds: matchingCard.processedModuleIds,
      });
    }
  }, [resolvedPlanCards, activeSprint, setActiveSprint]);

  const [refreshing, setRefreshing] = React.useState(false);
  const [refreshKey, setRefreshKey] = React.useState(0);

  // Content Mounting Animation (Smooth 350ms opacity fade & 12px Y-translation slide-up)
  const mountFade = React.useRef(new Animated.Value(0)).current;
  const mountTranslateY = React.useRef(new Animated.Value(12)).current;

  const triggerMountAnimation = React.useCallback(() => {
    mountFade.setValue(0);
    mountTranslateY.setValue(12);
    Animated.parallel([
      Animated.timing(mountFade, {
        toValue: 1,
        duration: 350,
        useNativeDriver: true,
      }),
      Animated.timing(mountTranslateY, {
        toValue: 0,
        duration: 350,
        useNativeDriver: true,
      }),
    ]).start();
  }, [mountFade, mountTranslateY]);

  const onRefresh = React.useCallback(async () => {
    homePerfMeter.markRefreshStart();
    setRefreshing(true);
    try {
      await refetch(true);
      eventBus.emit("refresh_dashboard");
    } catch (err) {
      console.error("[HomeScreen] Refresh error:", err);
    } finally {
      setRefreshing(false);
      setRefreshKey((prev) => prev + 1);
      triggerMountAnimation();

      const totalModules = resolvedPlanCards.reduce(
        (acc, c) => acc + (c.modules?.length ?? 0),
        0
      );
      homePerfMeter.markRefreshComplete({
        user: {
          userId,
          name: user?.name,
          email: user?.email,
          phone: user?.phone,
          companyId,
        },
        content: {
          plansCount: (dashboardData as any)?.plans?.length ?? resolvedPlanCards.length,
          resolvedCardsCount: resolvedPlanCards.length,
          totalModulesCount: totalModules,
          completedModulesCount: stats.completedCount,
          progressPercentage: stats.progressPercentage,
          nudgeMessage: stats.nudgeMessage,
        },
      });
    }
  }, [
    refetch,
    triggerMountAnimation,
    resolvedPlanCards,
    stats.completedCount,
    stats.progressPercentage,
    stats.nudgeMessage,
    userId,
    user?.name,
    user?.email,
    user?.phone,
    companyId,
    dashboardData,
  ]);

  useFocusEffect(
    React.useCallback(() => {
      refetch(false).catch(() => {}); // Silent background update on screen focus
    }, [refetch]),
  );

  React.useEffect(() => {
    const handleRefresh = () => {
      refetch(false).catch(() => {});
    };
    const unsub1 = eventBus.on("refresh_dashboard", handleRefresh);
    const unsub2 = eventBus.on("TASK_UPDATED", handleRefresh);
    const unsub3 = eventBus.on("PROGRESS_NEEDS_RECALCULATION", handleRefresh);
    return () => {
      unsub1();
      unsub2();
      unsub3();
    };
  }, [refetch]);

  // Real-time Supabase WebSocket subscription for employee_assessments
  useRealtimeSubscription({
    table: "employee_assessments",
    onPayload: () => {
      refetch(false).catch(() => {});
    },
  });

  // Real-time Supabase WebSocket subscription for tasks
  useRealtimeSubscription({
    table: "tasks",
    onPayload: () => {
      refetch(false).catch(() => {});
    },
  });

  // Real-time Supabase WebSocket subscription for module progress
  useRealtimeSubscription({
    table: "module_progress",
    onPayload: () => {
      refetch(false).catch(() => {});
    },
  });

  // Real-time Supabase WebSocket subscription for task submissions
  useRealtimeSubscription({
    table: "task_submissions",
    onPayload: () => {
      refetch(false).catch(() => {});
    },
  });

  // Real-time Supabase WebSocket subscription for child/bundle task submissions
  useRealtimeSubscription({
    table: "child_task_submissions",
    onPayload: () => {
      refetch(false).catch(() => {});
    },
  });

  // Real-time Supabase WebSocket subscription for learning plans (sprints assigned/updated)
  useRealtimeSubscription({
    table: "learning_plan",
    onPayload: () => {
      refetch(false).catch(() => {});
    },
  });

  // Real-time Supabase WebSocket subscription for task assignments
  useRealtimeSubscription({
    table: "task_assignments",
    onPayload: () => {
      refetch(false).catch(() => {});
      eventBus.emit("refresh_tasks");
    },
  });

  // Real-time Supabase WebSocket subscription for scenario assignments (roleplay)
  useRealtimeSubscription({
    table: "scenario_assignments",
    onPayload: () => {
      refetch(false).catch(() => {});
      eventBus.emit("refresh_roleplay");
    },
  });


  // Initial loading is true if:
  // 1. User fetching is active without cached user
  // 2. Dashboard network fetch is loading AND we don't have resolved cards yet
  // 3. Dashboard data has not loaded yet (is null) or plan cards are currently resolving
  const isInitialLoading =
    (userLoading && !cachedUser) ||
    (dashboardLoading && resolvedPlanCards.length === 0) ||
    (dashboardData === null && !dashboardError) ||
    (dashboardData !== null &&
      Array.isArray((dashboardData as any)?.plans) &&
      (dashboardData as any).plans.length > 0 &&
      resolvedPlanCards.length === 0 &&
      !dashboardError);

  const isLoading = isInitialLoading;

  React.useEffect(() => {
    if (!isLoading) {
      Animated.parallel([
        Animated.timing(mountFade, {
          toValue: 1,
          duration: 350,
          useNativeDriver: true,
        }),
        Animated.timing(mountTranslateY, {
          toValue: 0,
          duration: 350,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      mountFade.setValue(0);
      mountTranslateY.setValue(12);
    }
  }, [isLoading, mountFade, mountTranslateY]);

  // Log exact performance timing metadata when HomeScreen mounts populated data
  const hasLoggedMountRef = React.useRef(false);
  React.useEffect(() => {
    if (!isLoading && !hasLoggedMountRef.current) {
      hasLoggedMountRef.current = true;
      const totalModules = resolvedPlanCards.reduce(
        (acc, c) => acc + (c.modules?.length ?? 0),
        0
      );
      homePerfMeter.markHomeScreenFullyLoaded({
        user: {
          userId,
          name: user?.name,
          email: user?.email,
          phone: user?.phone,
          companyId,
        },
        content: {
          plansCount: (dashboardData as any)?.plans?.length ?? resolvedPlanCards.length,
          resolvedCardsCount: resolvedPlanCards.length,
          totalModulesCount: totalModules,
          completedModulesCount: stats.completedCount,
          progressPercentage: stats.progressPercentage,
          nudgeMessage: stats.nudgeMessage,
        },
      });
    }
  }, [
    isLoading,
    resolvedPlanCards,
    stats.completedCount,
    stats.progressPercentage,
    stats.nudgeMessage,
    userId,
    user?.name,
    user?.email,
    user?.phone,
    companyId,
    dashboardData,
  ]);

  // Skeleton Breathing Animation State
  const [skeletonOpacity] = React.useState(new Animated.Value(0.3));

  React.useEffect(() => {
    let anim: Animated.CompositeAnimation | null = null;
    if (isLoading) {
      anim = Animated.loop(
        Animated.sequence([
          Animated.timing(skeletonOpacity, {
            toValue: 0.8,
            duration: 850,
            useNativeDriver: true,
          }),
          Animated.timing(skeletonOpacity, {
            toValue: 0.3,
            duration: 850,
            useNativeDriver: true,
          }),
        ])
      );
      anim.start();
    }
    return () => {
      if (anim) anim.stop();
    };
  }, [isLoading, skeletonOpacity]);

  if (isLoading) {
    return (
      <SafeAreaView style={styles.safeArea} edges={["top"]}>
        <StatusBar barStyle="dark-content" />
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
          {/* WELCOME SKELETON */}
          <View style={styles.welcomeContainer}>
            <View style={styles.welcomeHeaderRow}>
              <View style={styles.welcomeTextColumn}>
                <Animated.View style={[styles.skeletonLineShort, { opacity: skeletonOpacity, width: 80, height: 12, marginBottom: 8 }]} />
                <Animated.View style={[styles.skeletonLineLong, { opacity: skeletonOpacity, width: 150, height: 24, marginBottom: 8 }]} />
                <Animated.View style={[styles.skeletonLineLong, { opacity: skeletonOpacity, width: 120, height: 10 }]} />
              </View>
              <Animated.View style={[styles.skeletonProgressCircle, { opacity: skeletonOpacity }]} />
            </View>
          </View>

          {/* STATS BAR SKELETON */}
          <View style={styles.sectionWrapper}>
            <View style={styles.statsBar}>
              {Array.from({ length: 3 }).map((_, idx) => (
                <React.Fragment key={idx}>
                  {idx > 0 && <View style={styles.statDivider} />}
                  <View style={styles.statItem}>
                    <Animated.View style={[styles.skeletonLineShort, { opacity: skeletonOpacity, width: 44, height: 16, marginBottom: 4 }]} />
                    <Animated.View style={[styles.skeletonLineShort, { opacity: skeletonOpacity, width: 50, height: 10 }]} />
                  </View>
                </React.Fragment>
              ))}
            </View>
          </View>

          {/* CONTENT SECTION SKELETON */}
          <View style={[styles.sectionWrapper, { marginTop: 24 }]}>
            {/* Tabs placeholder */}
            <Animated.View style={[styles.skeletonTabsContainer, { opacity: skeletonOpacity }]}>
              <View style={styles.skeletonTab} />
              <View style={styles.skeletonTab} />
            </Animated.View>

            {/* Sprint Card placeholder */}
            <View style={styles.planCard}>
              <View style={styles.planContentRow}>
                <Animated.View style={[styles.skeletonIconCircle, { opacity: skeletonOpacity }]} />
                <View style={{ flex: 1 }}>
                  <Animated.View style={[styles.skeletonLineLong, { opacity: skeletonOpacity, width: "70%", height: 16, marginBottom: 8 }]} />
                  <Animated.View style={[styles.skeletonLineLong, { opacity: skeletonOpacity, width: "40%", height: 12, marginBottom: 8 }]} />
                  <Animated.View style={[styles.skeletonLineLong, { opacity: skeletonOpacity, width: "30%", height: 18 }]} />
                </View>
              </View>
              <Animated.View style={[styles.skeletonButton, { opacity: skeletonOpacity }]} />
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (dashboardError) {
    return (
      <View style={styles.loader}>
        <MaterialCommunityIcons
          name="alert-circle-outline"
          size={48}
          color="#EF4444"
        />
        <Text
          style={{
            marginTop: 12,
            fontSize: 16,
            fontWeight: "600",
            color: "#1E293B",
          }}
        >
          Failed to load dashboard
        </Text>
        <Text
          style={{
            marginTop: 8,
            fontSize: 14,
            color: "#64748B",
            textAlign: "center",
            paddingHorizontal: 20,
          }}
        >
          {friendlyError(dashboardError)}
        </Text>
      </View>
    );
  }

  const { completedCount, totalAssigned, progressPercentage } = stats;

  const greeting = getGreeting();

  return (
    <View style={styles.safeArea}>
      <StatusBar barStyle="dark-content" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <Animated.View
          style={{
            flex: 1,
            opacity: mountFade,
            transform: [{ translateY: mountTranslateY }],
          }}
        >
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 40 }}
            refreshControl={RefreshSpinner(refreshing, onRefresh)}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            automaticallyAdjustKeyboardInsets
          >
          {/* ── CONSOLIDATED HERO ──────────────────────────────────────────── */}
          <View style={styles.welcomeContainer}>
            <View style={styles.welcomeHeaderRow}>
              <View style={styles.welcomeTextColumn}>
                <Text style={styles.welcomeSub}>{greeting}</Text>
                <Text style={styles.welcomeName}>
                  {(user?.name || "Learner").split(" ")[0]}!
                </Text>
                {/* <Text style={styles.welcomeTagline}>
                  Keep learning, keep growing.
                </Text> */}
              </View>
              <View style={styles.ringWrapper}>
                <ProgressRing percentage={progressPercentage} refreshKey={refreshKey} />
              </View>
            </View>
          </View>

          {/* ── NOTIFICATION RE-PROMPT (if previously skipped) ───────────── */}
          {notificationsSkipped &&
          !hasNotificationPermission &&
          !notifBannerDismissed ? (
            <View
              style={{
                marginHorizontal: 16,
                marginTop: 12,
                backgroundColor: "#EFF6FF",
                borderWidth: 1,
                borderColor: "#BFDBFE",
                borderRadius: 14,
                padding: 14,
                flexDirection: "row",
                alignItems: "center",
              }}
            >
              <View
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 10,
                  backgroundColor: "#FFFFFF",
                  justifyContent: "center",
                  alignItems: "center",
                  marginRight: 12,
                }}
              >
                <MaterialCommunityIcons
                  name="bell-ring-outline"
                  size={20}
                  color="#2563EB"
                />
              </View>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: "700",
                    color: "#0F172A",
                    marginBottom: 2,
                  }}
                >
                  Turn on notifications
                </Text>
                <Text
                  style={{
                    fontSize: 12,
                    color: "#475569",
                    lineHeight: 16,
                  }}
                >
                  Get sprint deadlines and coach feedback
                </Text>
              </View>
              <TouchableOpacity
                onPress={async () => {
                  const granted = await requestNotificationPermission();
                  if (granted) {
                    await clearNotificationsSkipped();
                  } else {
                    setNotifBannerDismissed(true);
                  }
                }}
                style={{
                  backgroundColor: "#2563EB",
                  paddingHorizontal: 14,
                  minHeight: 36,
                  borderRadius: 10,
                  justifyContent: "center",
                  alignItems: "center",
                  marginRight: 6,
                }}
                accessibilityRole="button"
                accessibilityLabel="Enable notifications"
              >
                <Text
                  style={{
                    color: "#FFFFFF",
                    fontSize: 13,
                    fontWeight: "700",
                  }}
                >
                  Enable
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setNotifBannerDismissed(true)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={{
                  width: 32,
                  height: 32,
                  justifyContent: "center",
                  alignItems: "center",
                }}
                accessibilityRole="button"
                accessibilityLabel="Dismiss notification prompt"
              >
                <MaterialCommunityIcons
                  name="close"
                  size={18}
                  color="#64748B"
                />
              </TouchableOpacity>
            </View>
          ) : null}

          {/* ── QUICK STATS ─────────────────────────────────────────── */}
          <View style={styles.sectionWrapper}>
            <View style={styles.statsBar}>
              <View style={styles.statItem}>
                <View style={styles.statValueRow}>
                  <MaterialCommunityIcons name="book-open-variant" size={17} color="#4F46E5" />
                  <AnimatedStatVal value={resolvedPlanCards.length} refreshKey={refreshKey} />
                </View>
                <Text style={styles.statLabel}>Sprints</Text>
              </View>

              <View style={styles.statDivider} />

              <View style={styles.statItem}>
                <View style={styles.statValueRow}>
                  <MaterialCommunityIcons name="check-circle-outline" size={17} color="#10B981" />
                  <AnimatedStatVal value={completedCount} refreshKey={refreshKey} />
                </View>
                <Text style={styles.statLabel}>Completed</Text>
              </View>

              <View style={styles.statDivider} />

              <View style={styles.statItem}>
                <View style={styles.statValueRow}>
                  <MaterialCommunityIcons name="clock-outline" size={17} color="#F59E0B" />
                  <AnimatedStatVal
                    value={
                      resolvedPlanCards.filter((p) => p.status === "IN_PROGRESS").length
                    }
                    refreshKey={refreshKey}
                  />
                </View>
                <Text style={styles.statLabel}>In Progress</Text>
              </View>
            </View>
          </View>

          {/* ── ASSIGNED SECTION (sprints + tasks tabbed) ───────────────── */}
          <AssignedSection
            planCards={resolvedPlanCards}
            navigation={navigation}
            userId={userId ?? null}
            companyId={companyId ?? null}
            userName={user?.name ?? null}
            refreshKey={refreshKey}
            initialTab={initialTab}
          />
        </ScrollView>
      </Animated.View>
      </KeyboardAvoidingView>
      {/* iOS screen-recording overlay — invisible on Android */}
      <ScreenRecordingGuard isRecording={isRecording} />
    </View>
  );
}
