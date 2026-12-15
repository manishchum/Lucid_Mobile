import React, { useMemo, useState, useCallback, useRef, useEffect } from "react";
import {
	View,
	Text,
	StyleSheet,
	ScrollView,
	TouchableOpacity,
	ActivityIndicator,
	StatusBar,
	LayoutAnimation,
	Platform,
	Alert,
	Linking,
	Animated,
	Easing,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect } from "@react-navigation/native";
import { STACK_ROUTES, APP_ROUTES } from "../../navigations/Routes";
import { useAuth } from "../../contex/AuthContext";
import { useNetworkStatus } from "../../hooks/network/useNetworkStatus";
import NoInternetModal from "../../components/networkModal/NetworkModal";
import { useModuleProgress, useGetTrainingPlan, useGetUserByPhone, useGetDashboardSummary, prefetchProcessedModule } from "../../api/users/Hooks";
import { useFeatureGating, FEATURES } from "../../hooks/useFeatureGating";
import { useActiveSprint } from "../../contex/ActiveSprintContext";
import RefreshSpinner from "../../components/pullToRefresh/RefreshSpinner";
import { eventBus } from "../../utils/EventBus";
import { useRealtimeSubscription } from "../../hooks/useRealtimeSubscription";
import { logger } from "../../utils/UnifiedLogger";

const AnimatedModuleCard = ({
	children,
	index,
	style,
}: {
	children: React.ReactNode;
	index: number;
	style?: any;
}) => {
	const animFade = useRef(new Animated.Value(0)).current;
	const animTranslateY = useRef(new Animated.Value(14)).current;

	useEffect(() => {
		animFade.setValue(0);
		animTranslateY.setValue(14);
		const delay = Math.min(index * 35, 220);
		const timer = setTimeout(() => {
			Animated.parallel([
				Animated.timing(animFade, {
					toValue: 1,
					duration: 260,
					easing: Easing.out(Easing.cubic),
					useNativeDriver: true,
				}),
				Animated.timing(animTranslateY, {
					toValue: 0,
					duration: 260,
					easing: Easing.out(Easing.cubic),
					useNativeDriver: true,
				}),
			]).start();
		}, delay);
		return () => clearTimeout(timer);
	}, [index]);

	return (
		<Animated.View
			style={[
				style,
				{
					opacity: animFade,
					transform: [{ translateY: animTranslateY }],
				},
			]}
		>
			{children}
		</Animated.View>
	);
};

export default function SprintScreen({
	navigation,
	route,
}: {
	navigation: any;
	route?: any;
}) {
	const insets = useSafeAreaInsets();
	const { cachedUser, phoneNumber } = useAuth();
	const { hasFeature } = useFeatureGating();
	const showStudio = hasFeature(FEATURES.LUCID_STUDIO);
	const { activeSprint, setActiveSprint, setActiveModule } = useActiveSprint();

	const paramSprintId = route?.params?.sprintId || route?.params?.moduleId || route?.params?.id;
	const paramAssignmentTitle = route?.params?.assignmentTitle;

	const { user: fetchedUser } = useGetUserByPhone(
		cachedUser?.userId ? null : cachedUser?.phone ?? phoneNumber ?? null,
	);
	const userId = cachedUser?.userId ?? fetchedUser?.user_id ?? null;
	const companyId = cachedUser?.companyId ?? fetchedUser?.company_id ?? null;

	const { resolvedPlanCards, isLoading: isDashboardLoading } = useGetDashboardSummary(
		userId,
		companyId,
	);

	// Auto-mount active sprint if null or if specific sprintId passed via navigation
	React.useEffect(() => {
		if (!resolvedPlanCards) return;
		if (resolvedPlanCards.length === 0) {
			if (activeSprint) {
				setActiveSprint(null);
				setActiveModule(null);
			}
			return;
		}

		let targetCard = null;
		if (paramSprintId || paramAssignmentTitle) {
			targetCard = resolvedPlanCards.find(
				(c) =>
					c.planKey === paramSprintId ||
					c.moduleId === paramSprintId ||
					(paramAssignmentTitle && c.title.toLowerCase().includes(paramAssignmentTitle.toLowerCase())) ||
					(paramAssignmentTitle && paramAssignmentTitle.toLowerCase().includes(c.title.toLowerCase()))
			);
		}

		if (targetCard) {
			if (!activeSprint || activeSprint.planId !== targetCard.planKey || activeSprint.moduleId !== targetCard.moduleId) {
				setActiveSprint({
					moduleId: targetCard.moduleId,
					planId: targetCard.planKey,
					planTitle: targetCard.title,
					modules: targetCard.modules,
					tips: targetCard.tips,
					processedModuleIds: targetCard.processedModuleIds ?? [],
				});
				setActiveModule(null);
			}
		}
	}, [resolvedPlanCards, paramSprintId, paramAssignmentTitle, activeSprint, setActiveSprint, setActiveModule]);

	// ── Active Sprint Context params ──────────────────────────────────
	const moduleId: string = activeSprint?.moduleId ?? "";
	const planTitle: string = activeSprint?.planTitle ?? "Performance Sprint";
	const tips: string = activeSprint?.tips ?? "";
	const rawModules: any[] = activeSprint?.modules ?? [];
	const processedModuleIds: string[] =
		activeSprint?.processedModuleIds ?? [];

	const [tipsExpanded, setTipsExpanded] = useState(false);
	const [showNoInternet, setShowNoInternet] = useState(false);
	const [refreshing, setRefreshing] = useState(false);

	const screenFade = useRef(new Animated.Value(0)).current;
	const screenTranslateY = useRef(new Animated.Value(10)).current;

	useEffect(() => {
		screenFade.setValue(0);
		screenTranslateY.setValue(10);
		Animated.parallel([
			Animated.timing(screenFade, {
				toValue: 1,
				duration: 240,
				easing: Easing.out(Easing.cubic),
				useNativeDriver: true,
			}),
			Animated.timing(screenTranslateY, {
				toValue: 0,
				duration: 240,
				easing: Easing.out(Easing.cubic),
				useNativeDriver: true,
			}),
		]).start();
	}, [moduleId, activeSprint?.planId]);

	const isOnline = useNetworkStatus();

  const { plan: trainingPlan, refetch: refetchTrainingPlan, isLoading: isPlanLoading } = useGetTrainingPlan(
    cachedUser?.userId ?? null,
    moduleId || null,
  );
  const additionalReadings: Array<{ url: string; title: string }> =
    useMemo(() => {
      const raw = trainingPlan?.additional_readings;

      const toEntry = (item: unknown, idx: number) => {
        if (item && typeof item === "object") {
          const obj = item as { url?: string; title?: string };
          return {
            url: obj.url ?? "",
            title: obj.title ?? `Reading ${idx + 1}`,
          };
        }
        const url = String(item ?? "").trim();
        return { url, title: `Reading ${idx + 1}` };
      };

      if (Array.isArray(raw)) {
        return raw.map(toEntry).filter((r) => r.url.length > 0);
      }

      if (typeof raw === "string" && raw.trim().length > 0) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            return parsed.map(toEntry).filter((r) => r.url.length > 0);
          }
        } catch {}
        return raw
          .split(/[\n,]+/)
          .map((s) => s.trim())
          .filter(Boolean)
          .map((url, idx) => ({ url, title: `Reading ${idx + 1}` }));
      }

      return [];
    }, [trainingPlan]);

	const isTrainingPlanMatching = useMemo(() => {
		if (!trainingPlan || !moduleId) return false;
		const planModuleId =
			trainingPlan?.module_id ??
			trainingPlan?.plan?.module_id ??
			"";
		return !planModuleId || planModuleId === moduleId;
	}, [trainingPlan, moduleId]);

	const trainingPlanModulesByTitle = useMemo(() => {
		const map = new Map<string, string>();
		if (!isTrainingPlanMatching) return map;
		const planModules: Array<{
			title?: string;
			order?: number;
			processed_module_id?: string;
		}> = trainingPlan?.plan?.modules ?? [];
		planModules.forEach((m) => {
			const key = (m?.title ?? "").trim().toLowerCase();
			if (key && m?.processed_module_id) {
				map.set(key, m.processed_module_id);
			}
		});
		return map;
	}, [trainingPlan, isTrainingPlanMatching]);

	const trainingPlanModulesByOrder = useMemo(() => {
		const map = new Map<number, string>();
		if (!isTrainingPlanMatching) return map;
		const planModules: Array<{
			order?: number;
			processed_module_id?: string;
		}> = trainingPlan?.plan?.modules ?? [];
		planModules.forEach((m) => {
			if (typeof m?.order === "number" && m?.processed_module_id) {
				map.set(m.order, m.processed_module_id);
			}
		});
		return map;
	}, [trainingPlan, isTrainingPlanMatching]);

	const resolveProcessedModuleId = (
		index: number,
		mod: { title?: string; order?: number; processed_module_id?: string; processedModuleId?: string },
	): string => {
		// 1. Direct property on mod object if available
		const directId = mod?.processed_module_id ?? mod?.processedModuleId;
		if (directId) return directId;

		// 2. Title match if matching trainingPlan is available
		const titleKey = (mod?.title ?? "").trim().toLowerCase();
		const byTitle = titleKey
			? trainingPlanModulesByTitle.get(titleKey)
			: "";
		if (byTitle) return byTitle;

		// 3. Order match if matching trainingPlan is available
		if (typeof mod?.order === "number") {
			const byOrder = trainingPlanModulesByOrder.get(mod.order);
			if (byOrder) return byOrder;
		}

		// 4. Last fallback: Direct positional match from activeSprint's processedModuleIds
		if (processedModuleIds[index]) {
			return processedModuleIds[index];
		}

		return "";
	};

	const handleOpenReading = async (url: string) => {
		if (!url) return;
		try {
			const canOpen = await Linking.canOpenURL(url);
			if (canOpen) {
				// Opens in the system default browser.
				await Linking.openURL(url);
			} else {
				Alert.alert("Error", "Cannot open this link.");
			}
		} catch (error) {
			console.error("[SprintScreen] Failed to open reading link:", error);
			Alert.alert(
				"Error",
				"Something went wrong while opening this link.",
			);
		}
	};

	const modules = useMemo(
		() =>
			rawModules as Array<{
				order: number;
				title: string;
				recommended_time: number;
				threshold_value?: number;
			}>,
		[rawModules],
	);

	const totalModules = modules.length;

	// Sprint progress: live count of how many of THIS sprint's modules have a
	// module-progress record
	const { progress: moduleProgressEntries, refetch: refetchModuleProgress, refreshSilent, isLoading: isProgressLoading } =
		useModuleProgress(cachedUser?.userId ?? null);

	useFocusEffect(
		useCallback(() => {
			refreshSilent();
		}, [refreshSilent]),
	);

	// Background prefetch all modules of active sprint in small batches (2 at a time)
	// for instant opening/switching in StudioScreen without flooding the network.
	React.useEffect(() => {
		if (!userId || processedModuleIds.length === 0) return;
		let cancelled = false;
		const ids = processedModuleIds.filter(Boolean);

		(async () => {
			for (let i = 0; i < ids.length; i += 2) {
				if (cancelled) break;
				const batch = ids.slice(i, i + 2);
				await Promise.all(batch.map((pId) => prefetchProcessedModule(pId, userId)));
			}
		})();

		return () => {
			cancelled = true;
		};
	}, [processedModuleIds, userId]);

	React.useEffect(() => {
		const handleRefresh = () => {
			refetchModuleProgress();
			refetchTrainingPlan();
		};
		const unsub1 = eventBus.on("refresh_dashboard", handleRefresh);
		const unsub2 = eventBus.on("TASK_UPDATED", handleRefresh);
		const unsub3 = eventBus.on("PROGRESS_NEEDS_RECALCULATION", handleRefresh);
		return () => {
			unsub1();
			unsub2();
			unsub3();
		};
	}, [refetchModuleProgress, refetchTrainingPlan]);

	useRealtimeSubscription({
		table: "module_progress",
		onPayload: () => {
			refetchModuleProgress();
			refetchTrainingPlan();
		},
	});

	useRealtimeSubscription({
		table: "employee_assessments",
		onPayload: () => {
			refetchModuleProgress();
			refetchTrainingPlan();
		},
	});

	useRealtimeSubscription({
		table: "learning_plan",
		onPayload: () => {
			refetchTrainingPlan();
			refetchModuleProgress();
			eventBus.emit("refresh_dashboard");
		},
	});


	const onRefresh = useCallback(async () => {
		setRefreshing(true);
		try {
			await Promise.all([
				refetchTrainingPlan(),
				refetchModuleProgress(),
			]);
		} catch (err) {
			console.error("[SprintScreen] Refresh error:", err);
		} finally {
			setRefreshing(false);
		}
	}, [refetchTrainingPlan, refetchModuleProgress]);

	const activeProcessedIdSet = useMemo(
		() => new Set(processedModuleIds.filter(Boolean)),
		[processedModuleIds],
	);

	const { completedProcessedModuleIds, quizPassedProcessedModuleIds } =
		useMemo(() => {
			const completed = new Set<string>();
			const quizPassed = new Set<string>();
			moduleProgressEntries.forEach((entry) => {
				if (!entry.processed_module_id) return;
				const isModuleInActiveSprint = activeProcessedIdSet.has(
					entry.processed_module_id,
				);
				const entryOriginalModuleId =
					entry.processed_modules?.original_module_id;
				if (
					!isModuleInActiveSprint &&
					entryOriginalModuleId &&
					entryOriginalModuleId !== moduleId
				) {
					logger.debug(
						`[SprintScreen] Filtered foreign progress record: ` +
							`processed_module_id="${entry.processed_module_id}" ` +
							`title="${entry.processed_modules?.title}"`,
					);
					return;
				}
				completed.add(entry.processed_module_id);
				if (entry.quiz_score !== null) {
					quizPassed.add(entry.processed_module_id);
				}
			});
			return {
				completedProcessedModuleIds: completed,
				quizPassedProcessedModuleIds: quizPassed,
			};
		}, [moduleProgressEntries, moduleId, activeProcessedIdSet]);

	// Which of this sprint's module slots are done, by index
	const moduleDoneFlags = useMemo(
		() =>
			modules.map((mod, i) => {
				const pid = resolveProcessedModuleId(i, mod);
				const done = !!pid && quizPassedProcessedModuleIds.has(pid);
				if (done) {
					console.log(
						`[SprintScreen] Module[${i}] "${modules[i]?.title}" → ` +
							`processedModuleId="${pid}" → quiz completed → marked DONE`,
					);
				}
				return done;
			}),
		[
			modules,
			processedModuleIds,
			quizPassedProcessedModuleIds,
			trainingPlanModulesByTitle,
			trainingPlanModulesByOrder,
		],
	);
	const completedModulesCount = moduleDoneFlags.filter(Boolean).length;

	const handleToggleTips = () => {
		LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
		setTipsExpanded((v) => !v);
	};

	/**
	 * handleViewContent — canonical title/order match first, positional
	 * fallback last (see resolveProcessedModuleId above).
	 */
	const handleViewContent = (
		index: number,
		modTitle: string,
		mod?: { order?: number },
	) => {
		if (isOnline === false) {
			setShowNoInternet(true);
			return;
		}

		if (!showStudio) {
			Alert.alert(
				"Not available",
				"Studio content isn't included in your plan yet.",
			);
			return;
		}

		const processedModuleId = resolveProcessedModuleId(index, {
			title: modTitle,
			order: mod?.order,
		});

		if (!processedModuleId) {
			console.warn(
				` No processedModuleId at index ${index} for "${modTitle}"`,
			);
			Alert.alert(
				"Not available",
				"Module content could not be found. Please try again later.",
			);
			return;
		}

		console.log(
			`[SprintScreen] ✅ View Content: Module[${index}] "${modTitle}" → processedModuleId="${processedModuleId}"`,
		);

		setActiveModule({
			processedModuleId,
			moduleTitle: modTitle,
			sprintTitle: planTitle,
		});
		navigation.navigate("AppTabs", {
			screen: STACK_ROUTES.STUDIO,
			params: {
				processedModuleId,
				moduleTitle: modTitle,
				sprintTitle: planTitle,
			},
		});
	};

	/**
	 * handleModuleQuiz — same
	 */
	const handleModuleQuiz = (
		index: number,
		modTitle: string,
		mod?: { order?: number },
	) => {
		if (isOnline === false) {
			setShowNoInternet(true);
			return;
		}

		const processedModuleId = resolveProcessedModuleId(index, {
			title: modTitle,
			order: mod?.order,
		});

		if (!processedModuleId) {
			console.warn(
				`[SprintScreen] ⚠️ No processedModuleId at index ${index} for quiz "${modTitle}"`,
			);
			Alert.alert(
				"Not available",
				"Quiz could not be loaded for this module. Please try again later.",
			);
			return;
		}

		console.log(
			`[SprintScreen] ✅ Module Quiz: Module[${index}] "${modTitle}" → processedModuleId="${processedModuleId}"`,
		);

		const targetMod = modules?.[index];
		const thresholdValue = targetMod?.threshold_value ?? (mod as any)?.threshold_value;

		navigation.navigate(STACK_ROUTES.MODULE_QUIZ, {
			processedModuleId,
			moduleId,
			moduleTitle: modTitle,
			passingThreshold: thresholdValue,
		});
	};

	// Skeleton Breathing Animation State
	const [skeletonOpacity] = useState(new Animated.Value(0.3));

	React.useEffect(() => {
		let anim: Animated.CompositeAnimation | null = null;
		if (isPlanLoading || isProgressLoading) {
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
	}, [isPlanLoading, isProgressLoading, skeletonOpacity]);

	// ── 1. Empty state: Tab opened directly without selecting a sprint ──────────
	const hasSprintData = Boolean(activeSprint && (activeSprint.modules?.length ?? 0) > 0);
	const hasRequestedSprint = Boolean(activeSprint || paramSprintId || paramAssignmentTitle);

	if (!hasRequestedSprint || (!hasSprintData && resolvedPlanCards && resolvedPlanCards.length === 0)) {
		return (
			<View style={[styles.centered, { paddingTop: 20 }]}>
				<View style={styles.emptyIconWrap}>
					<MaterialCommunityIcons
						name="lightning-bolt-outline"
						size={44}
						color="#A5B4FC"
					/>
				</View>
				<Text style={styles.emptyTitle}>Sprint Empty</Text>
				<Text style={styles.emptySubtitle}>
					Go to the Home tab and tap <Text style={styles.emptyHighlight}>Start Sprint</Text> on a learning plan to begin.
				</Text>
				<TouchableOpacity
					style={styles.emptyBtn}
					onPress={() => navigation.navigate(APP_ROUTES.HOME)}
					activeOpacity={0.8}
				>
					<Text style={styles.emptyBtnText}>Go to Home</Text>
				</TouchableOpacity>
			</View>
		);
	}

	// ── 2. Loading state: Only show skeleton if we have NO sprint data in memory and are still fetching ──
	if (!hasSprintData && (isDashboardLoading || (!!moduleId && isPlanLoading && !trainingPlan))) {
		return (
			<View style={styles.container}>
				<StatusBar barStyle="dark-content" />
				<ScrollView
					showsVerticalScrollIndicator={false}
					contentContainerStyle={{ paddingBottom: insets.bottom + 20 }}
				>
					{/* Header placeholder */}
					<View style={[styles.header, { paddingBottom: 0 }]}>
						<View style={styles.backBtnRow}>
							<MaterialCommunityIcons name="chevron-left" size={24} color="#CBD5E1" />
							<Animated.View style={[styles.skeletonLineShort, { opacity: skeletonOpacity, width: 80, height: 14 }]} />
						</View>
					</View>

					{/* Hero Card placeholder */}
					<View style={[styles.sprintCard, { backgroundColor: "#FFFFFF" }]}>
						<Animated.View style={[styles.skeletonLineLong, { opacity: skeletonOpacity, width: "80%", height: 24, marginBottom: 8 }]} />
						<Animated.View style={[styles.skeletonLineLong, { opacity: skeletonOpacity, width: "40%", height: 14 }]} />
					</View>

					{/* Modules Title placeholder */}
					<View style={{ paddingHorizontal: 20, marginTop: 24 }}>
						<Animated.View style={[styles.skeletonLineLong, { opacity: skeletonOpacity, width: 120, height: 18, marginBottom: 16 }]} />
						
						{/* Module Cards placeholder */}
						{Array.from({ length: 3 }).map((_, idx) => (
							<View key={idx} style={styles.skeletonModuleCard}>
								<View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
									<Animated.View style={[styles.skeletonLineShort, { opacity: skeletonOpacity, width: 60, height: 16 }]} />
									<Animated.View style={[styles.skeletonCircleSmall, { opacity: skeletonOpacity }]} />
								</View>
								<Animated.View style={[styles.skeletonLineLong, { opacity: skeletonOpacity, width: "90%", height: 18, marginBottom: 8 }]} />
								<Animated.View style={[styles.skeletonLineShort, { opacity: skeletonOpacity, width: "40%", height: 12, marginBottom: 12 }]} />
								<Animated.View style={[styles.skeletonButton, { opacity: skeletonOpacity, height: 40 }]} />
							</View>
						))}
					</View>
				</ScrollView>
			</View>
		);
	}

	return (
		<View style={styles.container}>
			<StatusBar barStyle="dark-content" />
			<ScrollView
				showsVerticalScrollIndicator={false}
				contentContainerStyle={{ paddingBottom: insets.bottom + 20 }}
				refreshControl={
					RefreshSpinner(refreshing, onRefresh)
				}>
				<Animated.View style={{ flex: 1, opacity: screenFade, transform: [{ translateY: screenTranslateY }] }}>
				{/* ── Header ──────────────────────────────────────────────────────── */}
				<View style={[styles.header, { paddingBottom: 0 }]}>
					<TouchableOpacity
						style={styles.backBtnRow}
						onPress={() => navigation.navigate(APP_ROUTES.HOME)}
						activeOpacity={0.7}
					>
						<MaterialCommunityIcons name="chevron-left" size={24} color="#6366F1" />
						<Text style={styles.backBtnText}>Back to Home</Text>
					</TouchableOpacity>
				</View>

				{/* ── Hero Card ───────────────────────────────────────────────────── */}
				<View style={styles.sprintCard}>
					<View style={styles.cardHeader}>
						{/* <View style={styles.iconCircle}>
							<MaterialCommunityIcons
								name="lightning-bolt"
								size={24}
								color="white"
							/>
						</View> */}
						<View style={{ flex: 1 }}>
							<Text style={styles.headerTitle} numberOfLines={2}>
						{planTitle}
					</Text>
							{/* <Text style={styles.cardMeta}>
								{totalModules} Module
								{totalModules !== 1 ? "s" : ""}
								{` · ${completedModulesCount} / ${totalModules} Completed`}
							</Text> */}
						</View>
					</View>

					<View style={styles.progressRow}>
						{modules.map((_: any, i: number) => (
							<View
								key={i}
								style={[
									styles.progressSegment,
									{ flex: 1 },
									moduleDoneFlags[i] &&
										styles.progressSegmentFilled,
								]}
							/>
						))}
					</View>

					<Text style={styles.progressFraction}>
						{`${completedModulesCount} of ${totalModules} modules complete`}
					</Text>

					{/* {tips ? (
						<TouchableOpacity
							onPress={handleToggleTips}
							activeOpacity={0.85}
							style={styles.tipsContainer}>
							<View style={styles.tipsRow}>
								<Text style={styles.tipsIcon}>💡</Text>
								<Text
									style={styles.tipsText}
									numberOfLines={
										tipsExpanded ? undefined : 2
									}>
									{tips}
								</Text>
								<MaterialCommunityIcons
									name={
										tipsExpanded
											? "chevron-up"
											: "chevron-down"
									}
									size={16}
									color="rgba(255,255,255,0.7)"
									style={{ marginLeft: 6, flexShrink: 0 }}
								/>
							</View>
							{!tipsExpanded && (
								<Text style={styles.tapToExpand}>
									Tap to read more
								</Text>
							)}
						</TouchableOpacity>
					) : null} */}
				</View>

				{/* ── Additional Readings ─────────────────────────────────────────── */}
				{additionalReadings.length > 0 && (
					<View style={styles.moduleSection}>
						<View style={styles.readingsHeaderRow}>
							<View style={styles.readingsIconCircle}>
								<MaterialCommunityIcons
									name="book-open-page-variant-outline"
									size={18}
									color="#4F46E5"
								/>
							</View>
							<View style={{ flex: 1 }}>
								<Text style={styles.sectionTitle}>
									Additional Readings
								</Text>
								<Text style={styles.readingsSubtitle}>
									Extra resources curated for this sprint.
								</Text>
							</View>
						</View>

						{additionalReadings.map((reading, idx) => (
							<View
								key={`reading-${idx}`}
								style={styles.readingCard}>
								<View style={{ flex: 1 }}>
									<Text
										style={styles.readingTitle}
										numberOfLines={2}>
										{reading.title}
									</Text>
									<Text
										style={styles.readingUrl}
										numberOfLines={1}>
										{reading.url}
									</Text>
								</View>
								<TouchableOpacity
									style={styles.readingOpenButton}
									onPress={() =>
										handleOpenReading(reading.url)
									}>
									<Text style={styles.readingOpenButtonText}>
										Open
									</Text>
									<MaterialCommunityIcons
										name="open-in-new"
										size={14}
										color="white"
									/>
								</TouchableOpacity>
							</View>
						))}
					</View>
				)}

				{/* ── Module List ─────────────────────────────────────────────────── */}
				<View style={styles.moduleSection}>
					<Text style={styles.sectionTitle}>Your Modules</Text>

					{modules.length === 0 ? (
						<View style={styles.emptyState}>
							<MaterialCommunityIcons
								name="book-open-outline"
								size={40}
								color="#CBD5E1"
							/>
							<Text style={styles.emptyText}>
								No modules assigned yet
							</Text>
						</View>
					) : (
						modules.map((mod, index) => {
							const isDone = moduleDoneFlags[index];
							const pid = resolveProcessedModuleId(index, mod);
							const hasProcessedId = !!pid;
							const isQuizPassed =
								!!pid && quizPassedProcessedModuleIds.has(pid);

							return (
								<AnimatedModuleCard
									key={`${moduleId}-module-${index}`}
									index={index}
									style={[
										styles.moduleCard,
										isDone && styles.moduleCardDone,
									]}>
									{/* Module info row */}
									<View style={styles.cardRow}>
										<View
											style={[
												styles.statusDot,
												isDone && styles.statusDotDone,
											]}>
											<Text
												style={[
													styles.statusDotNumber,
													isDone &&
														styles.statusDotNumberDone,
												]}>
												{index + 1}
											</Text>
										</View>
										<View style={styles.moduleInfo}>
											{/* <Text style={styles.moduleLabel}>
												MODULE {index + 1} OF{" "}
												{totalModules}
											</Text> */}
											<Text style={styles.moduleTitle}>
												{mod.title}
											</Text>
										</View>
									</View>

									{/* Button row: View Content + Module Quiz */}
									<View style={styles.buttonRow}>
										{/* View Content */}
										<TouchableOpacity
											style={[
												styles.viewButton,
												!hasProcessedId &&
													styles.viewButtonDisabled,
											]}
											disabled={!hasProcessedId}
											onPressIn={() => {
												if (!userId) return;
												const pid = resolveProcessedModuleId(index, {
													title: mod.title,
													order: mod.order,
												});
												if (pid) prefetchProcessedModule(pid, userId);
											}}
											onPress={() =>
												handleViewContent(
													index,
													mod.title,
													mod,
												)
											}>
											<Text style={styles.viewButtonText}>
												View Content
											</Text>
										</TouchableOpacity>

										{/* Module Quiz — disabled + relabelled once quiz is passed */}
										<TouchableOpacity
											style={[
												styles.quizButton,
												(!hasProcessedId ||
													isQuizPassed) &&
													styles.quizButtonDisabled,
												isQuizPassed &&
													styles.quizButtonPassed,
											]}
											disabled={
												!hasProcessedId || isQuizPassed
											}
											onPress={() =>
												handleModuleQuiz(
													index,
													mod.title,
													mod,
												)
											}>
											{isQuizPassed && (
												<MaterialCommunityIcons
													name="check-circle-outline"
													size={14}
													color="#FFFFFF"
													style={{ marginRight: 5 }}
												/>
											)}
											<Text
												style={[
													styles.quizButtonText,
													isQuizPassed &&
														styles.quizButtonTextPassed,
												]}>
												{isQuizPassed
													? "Quiz Attempted"
													: "Module Quiz"}
											</Text>
										</TouchableOpacity>
									</View>
								</AnimatedModuleCard>
							);
						})
					)}
				</View>
				</Animated.View>
			</ScrollView>

			<NoInternetModal
				visible={showNoInternet}
				onDismiss={() => setShowNoInternet(false)}
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	container: { flex: 1, backgroundColor: "#FFF" },
	centered: {
		flex: 1,
		justifyContent: "center",
		alignItems: "center",
		paddingHorizontal: 36,
		backgroundColor: "#FFF",
	},
	emptyIconWrap: {
    width: 88,
    height: 88,
    borderRadius: 24,
    backgroundColor: "#EEF2FF",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 24,
  },
	emptyTitle: {
		fontSize: 26,
		fontWeight: "800",
		color: "#1E293B",
		marginBottom: 12,
	},
	emptySubtitle: {
		fontSize: 15,
		color: "#64748B",
		textAlign: "center",
		lineHeight: 24,
	},
	emptyHighlight: { color: "#4F46E5", fontWeight: "700" },

	header: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 4 },
	backBtnRow: {
		flexDirection: "row",
		alignItems: "center",
		marginBottom: 8,
	},
	backBtnText: {
		fontSize: 14,
		fontWeight: "600",
		color: "#6366F1",
		marginLeft: 2,
	},
	headerTitle: { fontSize: 24, fontWeight: "800", color: "#fff"},
	headerSub: { fontSize: 14, color: "#6B7280", marginTop: 2 },

	sprintCard: {
		marginHorizontal: 20,
		marginTop: 16,
		padding: 20,
		backgroundColor: "#4F46E5",
		borderRadius: 20,
		marginBottom: 24,
		gap: 14,
	},
	cardHeader: { flexDirection: "row", alignItems: "center", gap: 14 },
	iconCircle: {
		width: 44,
		height: 44,
		borderRadius: 22,
		backgroundColor: "rgba(255,255,255,0.2)",
		alignItems: "center",
		justifyContent: "center",
	},
	cardTitle: { color: "white", fontSize: 17, fontWeight: "700" },
	cardMeta: { color: "rgba(255,255,255,0.75)", fontSize: 13, marginTop: 3 },

	progressRow: { flexDirection: "row", gap: 4, height: 6 },
	progressSegment: {
		height: 6,
		borderRadius: 3,
		backgroundColor: "rgba(255,255,255,0.25)",
	},
	progressSegmentFilled: { backgroundColor: "#10B981" },
	progressFraction: {
		color: "rgba(255,255,255,0.65)",
		fontSize: 12,
		fontWeight: "600",
		marginTop: -6,
	},

	tipsContainer: {
		backgroundColor: "rgba(255,255,255,0.12)",
		borderRadius: 10,
		padding: 12,
	},
	tipsRow: { flexDirection: "row", alignItems: "flex-start" },
	tipsIcon: { fontSize: 14, marginRight: 6, marginTop: 1 },
	tipsText: {
		flex: 1,
		color: "rgba(255,255,255,0.92)",
		fontSize: 13,
		lineHeight: 19,
	},
	tapToExpand: {
		marginTop: 6,
		fontSize: 11,
		color: "rgba(255,255,255,0.55)",
		fontWeight: "600",
		textAlign: "right",
	},

	moduleSection: { paddingHorizontal: 20 },
	sectionTitle: {
		fontSize: 20,
		fontWeight: "700",
		color: "#111827",
		marginBottom: 16,
	},

	emptyState: { alignItems: "center", paddingVertical: 40, gap: 10 },
	emptyText: { fontSize: 14, color: "#94A3B8" },

	// ── Additional Readings ────────────────────────────────────────────────
	readingsHeaderRow: {
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
		marginBottom: 16,
	},
	readingsIconCircle: {
		width: 36,
		height: 36,
		borderRadius: 18,
		backgroundColor: "#EEF2FF",
		alignItems: "center",
		justifyContent: "center",
	},
	readingsSubtitle: {
		fontSize: 12,
		color: "#6B7280",
		marginTop: 2,
	},
	readingCard: {
		flexDirection: "row",
		alignItems: "center",
		backgroundColor: "white",
		borderRadius: 14,
		padding: 14,
		marginBottom: 10,
		borderWidth: 1,
		borderColor: "#E5E7EB",
		gap: 12,
	},
	readingTitle: {
		fontSize: 14,
		fontWeight: "700",
		color: "#1F2937",
		marginBottom: 3,
	},
	readingUrl: {
		fontSize: 11,
		color: "#94A3B8",
	},
	readingOpenButton: {
		flexDirection: "row",
		alignItems: "center",
		gap: 6,
		paddingVertical: 8,
		paddingHorizontal: 14,
		borderRadius: 8,
		backgroundColor: "#4F46E5",
	},
	readingOpenButtonText: {
		color: "white",
		fontSize: 12,
		fontWeight: "700",
	},

	moduleCard: {
		backgroundColor: "white",
		borderRadius: 16,
		padding: 18,
		marginBottom: 12,
		borderWidth: 1,
		borderColor: "#E5E7EB",
		shadowColor: "#000",
		shadowOpacity: 0.03,
		shadowRadius: 10,
		shadowOffset: { width: 0, height: 4 },
	},
	moduleCardDone: { borderColor: "#D1FAE5", backgroundColor: "#FAFFFE" },

	cardRow: {
		flexDirection: "row",
		gap: 14,
		marginBottom: 14,
		alignItems: "flex-start",
	},
	statusDot: {
		width: 26,
		height: 26,
		borderRadius: 13,
		backgroundColor: "#F1F5F9",
		alignItems: "center",
		justifyContent: "center",
		flexShrink: 0,
		marginTop: 2,
	},
	statusDotDone: { backgroundColor: "#10B981" },
	statusDotNumber: {
		fontSize: 11,
		fontWeight: "800",
		color: "#64748B",
	},
	statusDotNumberDone: {
		color: "#FFFFFF",
	},

	moduleInfo: { flex: 1 },
	moduleLabel: {
		fontSize: 10,
		fontWeight: "700",
		color: "#A5B4FC",
		letterSpacing: 1,
		marginBottom: 4,
	},
	moduleTitle: {
		fontSize: 15,
		fontWeight: "700",
		color: "#1F2937",
		lineHeight: 22,
	},

	// ── Button Row ─────────────────────────────────────────────────────────────
	buttonRow: {
		flexDirection: "row",
		gap: 10,
	},

	// View Content — outlined style
	viewButton: {
		flex: 1,
		flexDirection: "row",
		justifyContent: "center",
		alignItems: "center",
		paddingVertical: 13,
		borderRadius: 10,
		borderWidth: 1.5,
		borderColor: "#4F46E5",
		backgroundColor: "white",
		minHeight: 46,
	},
	viewButtonDisabled: { borderColor: "#E2E8F0", backgroundColor: "#F8FAFC" },
	viewButtonText: { fontSize: 13, fontWeight: "700", color: "#4F46E5" },

	// Module Quiz — filled solid style
	quizButton: {
		flex: 1,
		flexDirection: "row",
		justifyContent: "center",
		alignItems: "center",
		paddingVertical: 13,
		borderRadius: 10,
		backgroundColor: "#4F46E5",
		minHeight: 46,
	},
	quizButtonDisabled: { backgroundColor: "#C7D2FE" },
	quizButtonPassed: {
		backgroundColor: "#10B981",
		// borderWidth: 1,
		// borderColor: "#065F46",
		// opacity: 0.75,
	},
	quizButtonText: { fontSize: 13, fontWeight: "700", color: "white" },
	quizButtonTextPassed: { color: "#fff", fontWeight: "600" },
	backBtn: {
		marginBottom: 12,
		alignSelf: "flex-start",
		padding: 4,
	},
	emptyBtn: {
		backgroundColor: "#6366F1",
		paddingVertical: 12,
		paddingHorizontal: 24,
		borderRadius: 12,
		marginTop: 16,
	},
	emptyBtnText: {
		color: "#ffffff",
		fontSize: 15,
		fontWeight: "700",
	},
	skeletonLineShort: {
		backgroundColor: "#E2E8F0",
		borderRadius: 6,
	},
	skeletonLineLong: {
		backgroundColor: "#E2E8F0",
		borderRadius: 8,
	},
	skeletonCircleSmall: {
		width: 20,
		height: 20,
		borderRadius: 10,
		backgroundColor: "#E2E8F0",
	},
	skeletonModuleCard: {
		backgroundColor: "#FFFFFF",
		borderRadius: 16,
		borderWidth: 1,
		borderColor: "#E2E8F0",
		padding: 16,
		marginBottom: 12,
	},
	skeletonButton: {
		borderRadius: 10,
		backgroundColor: "#E2E8F0",
		marginTop: 8,
	},
});
