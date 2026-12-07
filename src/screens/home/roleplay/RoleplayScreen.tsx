import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
	View,
	Text,
	StyleSheet,
	FlatList,
	TouchableOpacity,
	ActivityIndicator,
	RefreshControl,
	StatusBar,
	Modal,
	Pressable,
	BackHandler,
	TextInput,
	ScrollView,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";

import { Scenario, getUserRoleplayData } from "../../../api/roleplay";
import RoleplayCard from "./components/RoleplayCard";
import { STACK_ROUTES, APP_ROUTES } from "../../../navigations/Routes";
import { useAuth } from "../../../contex/AuthContext";
import { useFeatureGating, FEATURES } from "../../../hooks/useFeatureGating";
import { eventBus } from "../../../utils/EventBus";
import { logger } from "../../../utils/UnifiedLogger";
import { useRealtimeSubscription } from "../../../hooks/useRealtimeSubscription";
import { rp } from "./theme";

type DifficultyFilter = "All" | "Easy" | "Medium" | "Hard";
type DifficultySortOption = "default" | "easy_first" | "hard_first";

const DIFFICULTY_FILTERS: {
	id: DifficultyFilter;
	label: string;
	dotColor?: string;
	activeBg: string;
	activeBorder: string;
	activeText: string;
}[] = [
	{
		id: "All",
		label: "All",
		activeBg: rp.color.primary,
		activeBorder: rp.color.primary,
		activeText: rp.color.onPrimary,
	},
	{
		id: "Easy",
		label: "Easy",
		dotColor: rp.color.success,
		activeBg: rp.color.successTint,
		activeBorder: rp.color.success,
		activeText: rp.color.success,
	},
	{
		id: "Medium",
		label: "Medium",
		dotColor: rp.color.warning,
		activeBg: rp.color.warningTint,
		activeBorder: rp.color.warning,
		activeText: rp.color.warning,
	},
	{
		id: "Hard",
		label: "Hard",
		dotColor: rp.color.danger,
		activeBg: rp.color.dangerTint,
		activeBorder: rp.color.danger,
		activeText: rp.color.danger,
	},
];

const DIFFICULTY_SORT_OPTIONS: {
	id: DifficultySortOption;
	label: string;
	shortLabel: string;
	icon: string;
}[] = [
	{
		id: "default",
		label: "Default Order",
		shortLabel: "Sort",
		icon: "sort-variant",
	},
	{
		id: "easy_first",
		label: "Easy → Hard",
		shortLabel: "Easy → Hard",
		icon: "sort-ascending",
	},
	{
		id: "hard_first",
		label: "Hard → Easy",
		shortLabel: "Hard → Easy",
		icon: "sort-descending",
	},
];

const getNormalizedDifficulty = (
	difficulty?: string,
): "Easy" | "Medium" | "Hard" => {
	const lower = (difficulty || "").trim().toLowerCase();
	if (lower === "easy") return "Easy";
	if (lower === "hard") return "Hard";
	return "Medium";
};

const getDifficultyRank = (difficulty?: string): number => {
	const normalized = getNormalizedDifficulty(difficulty);
	if (normalized === "Easy") return 1;
	if (normalized === "Hard") return 3;
	return 2;
};

export default function RoleplayScreen({ navigation }: { navigation: any }) {
	const { cachedUser } = useAuth();
	const userEmail = cachedUser?.email || "";
	const { hasFeature, addonsKnown } = useFeatureGating();
	const showRoleplay = hasFeature(FEATURES.ROLE_PLAY);

	// When the module is off we render an inline "Feature Disabled" view below
	// (no launch-time alert, per HIG Alerts › Best practices).

	// One status instead of two booleans: loading -> ready <-> refreshing, or error.
	const [status, setStatus] = useState<"loading" | "ready" | "refreshing" | "error">("loading");
	const isLoading = status === "loading";
	const isRefreshing = status === "refreshing";
	// Newest request wins: realtime events and refreshes can overlap and resolve out of order.
	const loadSeqRef = useRef(0);
	const [isInfoModalVisible, setIsInfoModalVisible] = useState(false);

	const [scenarios, setScenarios] = useState<Scenario[]>([]);
	const [limits, setLimits] = useState<{
		roleplayLimit: number;
		retryLimit: number;
	}>({
		roleplayLimit: 5,
		retryLimit: 3,
	});
	const [remainingAttempts, setRemainingAttempts] = useState<
		Record<string, number>
	>({});
	const [searchQuery, setSearchQuery] = useState("");
	const [difficultyFilter, setDifficultyFilter] =
		useState<DifficultyFilter>("All");
	const [sortBy, setSortBy] = useState<DifficultySortOption>("default");
	const [sortMenuOpen, setSortMenuOpen] = useState(false);

	const activeSortOption =
		DIFFICULTY_SORT_OPTIONS.find((opt) => opt.id === sortBy) ||
		DIFFICULTY_SORT_OPTIONS[0];

	const hasActiveFilters =
		searchQuery.trim().length > 0 ||
		difficultyFilter !== "All" ||
		sortBy !== "default";

	const handleResetFilters = useCallback(() => {
		setSearchQuery("");
		setDifficultyFilter("All");
		setSortBy("default");
	}, []);

	const searchMatchedScenarios = useMemo(() => {
		const q = searchQuery.trim().toLowerCase();
		if (!q) return scenarios;
		return scenarios.filter(
			(s) =>
				s.title?.toLowerCase().includes(q) ||
				s.difficulty?.toLowerCase().includes(q) ||
				s.role?.toLowerCase().includes(q) ||
				s.description?.toLowerCase().includes(q) ||
				s.learnerBrief?.toLowerCase().includes(q),
		);
	}, [scenarios, searchQuery]);

	const difficultyCounts = useMemo(() => {
		const counts: Record<DifficultyFilter, number> = {
			All: searchMatchedScenarios.length,
			Easy: 0,
			Medium: 0,
			Hard: 0,
		};
		for (const s of searchMatchedScenarios) {
			const diff = getNormalizedDifficulty(s.difficulty);
			counts[diff] += 1;
		}
		return counts;
	}, [searchMatchedScenarios]);

	const filteredScenarios = useMemo(() => {
		const filtered =
			difficultyFilter === "All"
				? searchMatchedScenarios
				: searchMatchedScenarios.filter(
						(s) =>
							getNormalizedDifficulty(s.difficulty) ===
							difficultyFilter,
					);

		if (sortBy === "default") return filtered;

		return [...filtered].sort((a, b) => {
			const rankA = getDifficultyRank(a.difficulty);
			const rankB = getDifficultyRank(b.difficulty);
			return sortBy === "easy_first" ? rankA - rankB : rankB - rankA;
		});
	}, [searchMatchedScenarios, difficultyFilter, sortBy]);

	const loadData = useCallback(async () => {
		if (!userEmail) {
			// Nothing to load yet; never leave a pull-to-refresh spinner stuck.
			setStatus((prev) => (prev === "refreshing" ? "ready" : prev));
			return;
		}
		const seq = ++loadSeqRef.current;
		try {
			const data = await getUserRoleplayData(userEmail);
			if (seq !== loadSeqRef.current) return; // a newer request superseded this one
			if (data) {
				setScenarios(data.scenarios || []);
				if (data.limits) setLimits(data.limits);
				if (data.remainingAttempts) setRemainingAttempts(data.remainingAttempts);
				setStatus("ready");
			} else {
				setStatus("error");
			}
		} catch (e) {
			if (seq !== loadSeqRef.current) return;
			logger.error("[RoleplayScreen] Error loading data:", e);
			setStatus("error");
		}
	}, [userEmail]);

	useEffect(() => {
		loadData();
		const unsub = eventBus.on("refresh_roleplay", loadData);
		return () => {
			unsub();
		};
	}, [loadData]);

	// Real-time Supabase subscription for scenario assignments and scenarios
	useRealtimeSubscription({
		table: "scenario_assignments",
		onPayload: () => {
			loadData();
		},
	});

	useRealtimeSubscription({
		table: "scenarios",
		onPayload: () => {
			loadData();
		},
	});

	const handleBack = useCallback(() => {
		if (navigation.canGoBack()) {
			navigation.goBack();
		} else {
			navigation.navigate(APP_ROUTES.HOME as never);
		}
	}, [navigation]);

	useEffect(() => {
		const onBackPress = () => {
			handleBack();
			return true;
		};

		const backSub = BackHandler.addEventListener("hardwareBackPress", onBackPress);
		return () => backSub.remove();
	}, [handleBack]);

	const onRefresh = () => {
		setStatus("refreshing");
		loadData();
	};

	const handleStartRoleplay = (scenario: Scenario) => {
		navigation.navigate(STACK_ROUTES.ROLEPLAY_CONFIG as never, {
			scenario,
		});
	};

	if (addonsKnown && !showRoleplay) {
		return (
			<SafeAreaView
				style={[
					styles.safeArea,
					{
						justifyContent: "center",
						alignItems: "center",
						padding: 24,
					},
				]}>
				<StatusBar barStyle="dark-content" backgroundColor="#F8FAFC" />
				<MaterialCommunityIcons
					name="lock-outline"
					size={54}
					color="#94A3B8"
				/>
				<Text
					style={{
						fontSize: 18,
						fontWeight: "700",
						color: "#1E293B",
						marginTop: 16,
					}}>
					Feature Disabled
				</Text>
				<Text
					style={{
						fontSize: 14,
						color: "#64748B",
						textAlign: "center",
						marginTop: 8,
						maxWidth: 280,
					}}>
					Roleplay is not enabled for your organization's subscription
					plan.
				</Text>
				<TouchableOpacity
					onPress={() => navigation.navigate(APP_ROUTES.HOME)}
					style={{
						marginTop: 24,
						backgroundColor: "#6366F1",
						paddingHorizontal: 24,
						paddingVertical: 12,
						borderRadius: 10,
					}}
					activeOpacity={0.8}>
					<Text
						style={{
							color: "#FFFFFF",
							fontWeight: "600",
							fontSize: 15,
						}}>
						Back to Home
					</Text>
				</TouchableOpacity>
			</SafeAreaView>
		);
	}

	return (
		<SafeAreaView style={styles.safeArea}>
			<StatusBar barStyle="dark-content" backgroundColor="#F8FAFC" />

			{/* Navigation Header */}
			<View style={styles.header}>
				<TouchableOpacity
					onPress={handleBack}
					activeOpacity={0.7}
					style={styles.headerBtn}
					accessibilityRole="button"
					accessibilityLabel="Back">
					<MaterialCommunityIcons
						name="arrow-left"
						size={24}
						color={rp.color.text}
					/>
				</TouchableOpacity>
				<Text style={styles.headerTitle} accessibilityRole="header">
					Roleplay Practice
				</Text>
				<TouchableOpacity
					onPress={() => setIsInfoModalVisible(true)}
					activeOpacity={0.7}
					style={styles.headerBtn}
					accessibilityRole="button"
					accessibilityLabel="Roleplay guidelines">
					<MaterialCommunityIcons
						name="information-outline"
						size={24}
						color={rp.color.primary}
					/>
				</TouchableOpacity>
			</View>

			{/* Scenarios Count Info */}
			{/* {!isLoading && scenarios.length > 0 && (
				<View style={styles.infoBanner}>
					<View style={styles.infoBannerLeft}>
						<MaterialCommunityIcons
							name="account-voice"
							size={18}
							color={rp.color.primary}
							importantForAccessibility="no"
							accessibilityElementsHidden
						/>
						<Text style={styles.infoBannerText} accessibilityLiveRegion="polite">
							{searchQuery.trim().length > 0 ||
							difficultyFilter !== "All"
								? `Showing ${filteredScenarios.length} of ${scenarios.length} scenario${scenarios.length !== 1 ? "s" : ""}`
								: `${scenarios.length} scenario${scenarios.length !== 1 ? "s" : ""} assigned to you`}
						</Text>
					</View>
					{hasActiveFilters && (
						<TouchableOpacity
							onPress={handleResetFilters}
							activeOpacity={0.7}
							style={styles.resetBtn}
							accessibilityRole="button"
							accessibilityLabel="Reset search and filters">
							<Text style={styles.resetText}>Reset</Text>
						</TouchableOpacity>
					)}
				</View>
			)} */}

			{/* Search, Sort & Difficulty Filter Controls */}
			{!isLoading && scenarios.length > 0 && (
				<View style={styles.controlsContainer}>
					<View style={styles.toolbarRow}>
						<View style={styles.searchBox}>
							<MaterialCommunityIcons
								name="magnify"
								size={18}
								color={rp.color.textSubtle}
								importantForAccessibility="no"
								accessibilityElementsHidden
							/>
							<TextInput
								style={styles.searchInput}
								placeholder="Search scenarios"
								placeholderTextColor={rp.color.textSubtle}
								value={searchQuery}
								onChangeText={setSearchQuery}
								returnKeyType="search"
								autoCorrect={false}
								accessibilityLabel="Search scenarios"
							/>
							{searchQuery.length > 0 && (
								<TouchableOpacity
									onPress={() => setSearchQuery("")}
									style={styles.clearBtn}
									accessibilityRole="button"
									accessibilityLabel="Clear search">
									<MaterialCommunityIcons
										name="close-circle"
										size={20}
										color={rp.color.textSubtle}
									/>
								</TouchableOpacity>
							)}
						</View>

						<TouchableOpacity
							style={[
								styles.sortButton,
								sortBy !== "default" && styles.sortButtonActive,
							]}
							onPress={() => setSortMenuOpen(true)}
							activeOpacity={0.8}
							accessibilityRole="button"
							accessibilityLabel={`Sort by difficulty, currently ${activeSortOption.label}`}>
							<MaterialCommunityIcons
								name={activeSortOption.icon as any}
								size={16}
								color="#4F46E5"
							/>
							<Text style={styles.sortButtonText}>
								{activeSortOption.shortLabel}
							</Text>
							<MaterialCommunityIcons
								name="chevron-down"
								size={16}
								color="#4F46E5"
							/>
						</TouchableOpacity>
					</View>

					<ScrollView
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={styles.filterChipsRow}>
						{DIFFICULTY_FILTERS.map((filter) => {
							const isSelected = difficultyFilter === filter.id;
							const count = difficultyCounts[filter.id];
							return (
								<TouchableOpacity
									key={filter.id}
									style={[
										styles.filterChip,
										isSelected && {
											backgroundColor: filter.activeBg,
											borderColor: filter.activeBorder,
										},
									]}
									onPress={() =>
										setDifficultyFilter(filter.id)
									}
									activeOpacity={0.75}
									accessibilityRole="button"
									accessibilityState={{ selected: isSelected }}
									accessibilityLabel={`${filter.label}, ${count} scenario${count === 1 ? "" : "s"}`}>
									{isSelected ? (
										<MaterialCommunityIcons
											name="check"
											size={14}
											color={filter.activeText}
										/>
									) : (
										filter.dotColor && (
											<View
												style={[
													styles.filterDot,
													{
														backgroundColor:
															filter.dotColor,
													},
												]}
											/>
										)
									)}
									<Text
										style={[
											styles.filterChipText,
											isSelected && {
												color: filter.activeText,
												fontWeight: "700",
											},
										]}>
										{filter.label}
									</Text>
									<View
										style={[
											styles.filterCountBadge,
											isSelected &&
												(filter.id === "All"
													? styles.filterCountBadgeAllActive
													: {
															backgroundColor:
																"rgba(255, 255, 255, 0.7)",
														}),
										]}>
										<Text
											style={[
												styles.filterCountText,
												isSelected && {
													color: filter.activeText,
												},
											]}>
											{count}
										</Text>
									</View>
								</TouchableOpacity>
							);
						})}
					</ScrollView>
				</View>
			)}

			{/* Main Content */}
			{isLoading ? (
				<View style={styles.loadingContainer}>
					<ActivityIndicator size="large" color={rp.color.primary} />
					<Text style={styles.loadingText}>Loading your scenarios</Text>
				</View>
			) : status === "error" && scenarios.length === 0 ? (
				<View style={styles.emptyContainer}>
					<MaterialCommunityIcons name="cloud-off-outline" size={48} color="#94A3B8" />
					<Text style={styles.emptyTitle}>Couldn't load your roleplays</Text>
					<Text style={styles.emptySubtext}>
						Check your connection and try again.
					</Text>
					<TouchableOpacity
						style={styles.clearSearchBtn}
						onPress={() => {
							setStatus("loading");
							loadData();
						}}
						activeOpacity={0.8}
						accessibilityRole="button">
						<Text style={styles.clearSearchBtnText}>Try Again</Text>
					</TouchableOpacity>
				</View>
			) : (
				<FlatList
					data={filteredScenarios}
					keyExtractor={(item) => item.scenario_id}
					keyboardShouldPersistTaps="handled"
					renderItem={({ item }) => (
						<RoleplayCard
							scenario={item}
							remainingAttempts={
								remainingAttempts[item.scenario_id]
							}
							totalAttempts={limits.retryLimit}
							onPressStart={handleStartRoleplay}
						/>
					)}
					contentContainerStyle={styles.listContent}
					refreshControl={
						<RefreshControl
							refreshing={isRefreshing}
							onRefresh={onRefresh}
							colors={[rp.color.primary]}
							tintColor={rp.color.primary}
						/>
					}
					ListEmptyComponent={
						scenarios.length > 0 &&
						(searchQuery.trim().length > 0 ||
							difficultyFilter !== "All") ? (
							<View style={styles.emptyContainer}>
								<MaterialCommunityIcons
									name="filter-off-outline"
									size={48}
									color="#94A3B8"
								/>
								<Text style={styles.emptyTitle}>
									No Matching Scenarios
								</Text>
								<Text style={styles.emptySubtext}>
									{searchQuery.trim().length > 0 &&
									difficultyFilter !== "All"
										? `No ${difficultyFilter} scenarios match "${searchQuery.trim()}".`
										: searchQuery.trim().length > 0
											? `No roleplay scenarios match "${searchQuery.trim()}".`
											: `No ${difficultyFilter} scenarios assigned.`}
								</Text>
								<TouchableOpacity
									style={styles.clearSearchBtn}
									onPress={handleResetFilters}
									activeOpacity={0.8}
									accessibilityRole="button">
									<Text style={styles.clearSearchBtnText}>
										Clear Filters
									</Text>
								</TouchableOpacity>
							</View>
						) : (
							<View style={styles.emptyContainer}>
								<MaterialCommunityIcons
									name="account-voice-off"
									size={48}
									color="#94A3B8"
								/>
								<Text style={styles.emptyTitle}>
									No Roleplays Assigned Yet
								</Text>
								<Text style={styles.emptySubtext}>
									Scenarios assigned by your administrator will
									appear here.
								</Text>
							</View>
						)
					}
				/>
			)}

			{/* ── Difficulty Sort Menu Modal ── */}
			<Modal
				visible={sortMenuOpen}
				transparent
				animationType="fade"
				statusBarTranslucent
				onRequestClose={() => setSortMenuOpen(false)}>
				<Pressable
					style={styles.sortModalOverlay}
					onPress={() => setSortMenuOpen(false)}>
					<View style={styles.sortMenu}>
						<Text style={styles.sortMenuTitle}>
							Sort by Difficulty
						</Text>
						{DIFFICULTY_SORT_OPTIONS.map((opt) => {
							const isSelected = sortBy === opt.id;
							return (
								<TouchableOpacity
									key={opt.id}
									style={[
										styles.sortMenuItem,
										isSelected && styles.sortMenuItemActive,
									]}
									onPress={() => {
										setSortBy(opt.id);
										setSortMenuOpen(false);
									}}
									activeOpacity={0.75}
									accessibilityRole="menuitem"
									accessibilityState={{ selected: isSelected }}
									accessibilityLabel={opt.label}>
									<MaterialCommunityIcons
										name={opt.icon as any}
										size={17}
										color={isSelected ? "#4F46E5" : "#64748B"}
									/>
									<Text
										style={[
											styles.sortMenuItemText,
											isSelected &&
												styles.sortMenuItemTextActive,
										]}>
										{opt.label}
									</Text>
									{isSelected && (
										<MaterialCommunityIcons
											name="check"
											size={17}
											color="#4F46E5"
											style={{ marginLeft: "auto" }}
										/>
									)}
								</TouchableOpacity>
							);
						})}
					</View>
				</Pressable>
			</Modal>

			{/* ── Best Experience Info Modal (Bottom Sheet Style) ── */}
			<Modal
				visible={isInfoModalVisible}
				transparent
				animationType="slide"
				statusBarTranslucent
				onRequestClose={() => setIsInfoModalVisible(false)}>
				<Pressable
					style={styles.modalOverlay}
					onPress={() => setIsInfoModalVisible(false)}>
					<Pressable
						style={styles.modalSheet}
						onPress={(e) => e.stopPropagation()}>
						{/* Modal Header */}
						<View style={styles.modalHeader}>
							<View style={styles.modalTitleRow}>
								<View style={styles.modalIconBadge}>
									<MaterialCommunityIcons
										name="lightbulb-on-outline"
										size={20}
										color="#4F46E5"
									/>
								</View>
								<View>
									<Text style={styles.modalTitle}>
										Roleplay Guidelines
									</Text>
									<Text style={styles.modalSubtitle}>
										For the best session experience
									</Text>
								</View>
							</View>
							<TouchableOpacity
								onPress={() => setIsInfoModalVisible(false)}
								style={styles.modalCloseBtn}
								activeOpacity={0.7}
								accessibilityRole="button"
								accessibilityLabel="Close guidelines">
								<MaterialCommunityIcons
									name="close"
									size={20}
									color="#64748B"
								/>
							</TouchableOpacity>
						</View>

						{/* Guidelines List */}
						<View style={styles.tipsList}>
							{/* Tip 1: High-Speed Internet */}
							<View style={styles.tipItem}>
								<View style={styles.tipIconCircle}>
									<MaterialCommunityIcons
										name="wifi-check"
										size={20}
										color="#4F46E5"
									/>
								</View>
								<View style={styles.tipContent}>
									<Text style={styles.tipHeading}>
										High-Speed Internet Zone
									</Text>
									<Text style={styles.tipBody}>
										Stay in a strong Wi-Fi or 4G/5G zone to
										enable instant real-time speech without
										lag or interruptions.
									</Text>
								</View>
							</View>

							{/* Tip 2: Quiet & Closed Environment */}
							<View style={styles.tipItem}>
								<View style={styles.tipIconCircle}>
									<MaterialCommunityIcons
										name="volume-off"
										size={20}
										color="#4F46E5"
									/>
								</View>
								<View style={styles.tipContent}>
									<Text style={styles.tipHeading}>
										Quiet & Closed Environment
									</Text>
									<Text style={styles.tipBody}>
										Practice in a quiet, enclosed room so
										background chatter does not disrupt
										speech transcription or evaluation.
									</Text>
								</View>
							</View>

							{/* Tip 3: Clear Speaking & Audio */}
							<View style={styles.tipItem}>
								<View style={styles.tipIconCircle}>
									<MaterialCommunityIcons
										name="microphone-outline"
										size={20}
										color="#4F46E5"
									/>
								</View>
								<View style={styles.tipContent}>
									<Text style={styles.tipHeading}>
										Clear Natural Speech
									</Text>
									<Text style={styles.tipBody}>
										Speak clearly at your normal
										conversational volume and pace.
										Earphones or headsets provide optimal
										microphone capture.
									</Text>
								</View>
							</View>
						</View>

						{/* Action Button */}
						<TouchableOpacity
							style={styles.modalActionBtn}
							onPress={() => setIsInfoModalVisible(false)}
							activeOpacity={0.85}
							accessibilityRole="button">
							<Text style={styles.modalActionBtnText}>Got It</Text>
						</TouchableOpacity>
					</Pressable>
				</Pressable>
			</Modal>
		</SafeAreaView>
	);
}

const styles = StyleSheet.create({
	safeArea: {
		flex: 1,
		backgroundColor: "#F8FAFC",
	},
	header: {
		paddingVertical: 4,
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		paddingHorizontal: 8,
		borderBottomWidth: 1,
		borderBottomColor: rp.color.divider,
	},
	headerTitle: {
		fontSize: 17,
		fontWeight: "600",
		color: rp.color.text,
	},
	infoBanner: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		backgroundColor: "#EEF2FF",
		marginHorizontal: 16,
		marginTop: 12,
		marginBottom: 2,
		paddingHorizontal: 14,
		paddingVertical: 10,
		borderRadius: 12,
		borderWidth: 1,
		borderColor: "#C7D2FE",
	},
	infoBannerLeft: {
		flexDirection: "row",
		alignItems: "center",
		gap: 8,
		flex: 1,
	},
	infoBannerText: {
		fontSize: 15,
		fontWeight: "500",
		color: rp.color.text,
		flexShrink: 1,
	},
	resetText: {
		fontSize: 15,
		fontWeight: "600",
		color: rp.color.primary,
	},
	headerBtn: {
		width: rp.hit,
		height: rp.hit,
		alignItems: "center",
		justifyContent: "center",
	},
	resetBtn: {
		minHeight: rp.hit,
		minWidth: rp.hit,
		alignItems: "center",
		justifyContent: "center",
		paddingLeft: 8,
	},
	clearBtn: {
		width: rp.hit,
		height: rp.hit,
		marginRight: -12,
		alignItems: "center",
		justifyContent: "center",
	},

	// ── Info Modal / Bottom Sheet ───────────────────────────────────────────────
	modalOverlay: {
		flex: 1,
		backgroundColor: "rgba(15, 23, 42, 0.55)",
		justifyContent: "flex-end",
	},
	modalSheet: {
		backgroundColor: "#FFFFFF",
		borderTopLeftRadius: 24,
		borderTopRightRadius: 24,
		paddingHorizontal: 20,
		paddingTop: 12,
		paddingBottom: 32,
		shadowColor: "#000",
		shadowOffset: { width: 0, height: -4 },
		shadowOpacity: 0.15,
		shadowRadius: 16,
		elevation: 20,
	},
	sheetHandle: {
		width: 38,
		height: 4,
		borderRadius: 2,
		backgroundColor: "#CBD5E1",
		alignSelf: "center",
		marginBottom: 16,
	},
	modalHeader: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		marginBottom: 20,
	},
	modalTitleRow: {
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
		flex: 1,
	},
	modalIconBadge: {
		width: 40,
		height: 40,
		borderRadius: 12,
		backgroundColor: "#EEF2FF",
		justifyContent: "center",
		alignItems: "center",
	},
	modalTitle: {
		fontSize: 17,
		fontWeight: "700",
		color: "#0F172A",
	},
	modalSubtitle: {
		fontSize: 14,
		color: rp.color.textMuted,
		marginTop: 2,
	},
	modalCloseBtn: {
		width: rp.hit,
		height: rp.hit,
		borderRadius: rp.hit / 2,
		backgroundColor: "#F1F5F9",
		justifyContent: "center",
		alignItems: "center",
	},
	tipsList: {
		gap: 14,
		marginBottom: 24,
	},
	tipItem: {
		flexDirection: "row",
		alignItems: "flex-start",
		backgroundColor: "#F8FAFC",
		borderRadius: 14,
		padding: 14,
		borderWidth: 1,
		borderColor: "#E2E8F0",
		gap: 12,
	},
	tipIconCircle: {
		width: 38,
		height: 38,
		borderRadius: 10,
		backgroundColor: "#EEF2FF",
		justifyContent: "center",
		alignItems: "center",
		marginTop: 2,
	},
	tipContent: {
		flex: 1,
	},
	tipHeading: {
		fontSize: 14,
		fontWeight: "700",
		color: "#1E1B4B",
		marginBottom: 3,
	},
	tipBody: {
		fontSize: 14,
		color: rp.color.textMuted,
		lineHeight: 20,
	},
	modalActionBtn: {
		backgroundColor: rp.color.primary,
		borderRadius: 14,
		minHeight: 50,
		paddingVertical: 14,
		alignItems: "center",
		justifyContent: "center",
		shadowColor: "#4F46E5",
		shadowOffset: { width: 0, height: 4 },
		shadowOpacity: 0.25,
		shadowRadius: 8,
		elevation: 4,
	},
	modalActionBtnText: {
		color: "#FFFFFF",
		fontSize: 15,
		fontWeight: "700",
	},
	loadingContainer: {
		flex: 1,
		justifyContent: "center",
		alignItems: "center",
	},
	loadingText: {
		marginTop: 12,
		fontSize: 14,
		color: "#64748B",
	},
	listContent: {
		paddingHorizontal: 16,
		paddingTop: 12,
		paddingBottom: 24,
	},
	emptyContainer: {
		alignItems: "center",
		justifyContent: "center",
		marginTop: 60,
		paddingHorizontal: 20,
	},
	emptyTitle: {
		fontSize: 16,
		fontWeight: "700",
		color: "#0F172A",
		marginTop: 12,
	},
	emptySubtext: {
		fontSize: 15,
		color: rp.color.textMuted,
		textAlign: "center",
		marginTop: 6,
		lineHeight: 21,
	},
	clearSearchBtn: {
		minHeight: rp.hit,
		justifyContent: "center",
		marginTop: 16,
		backgroundColor: "#EEF2FF",
		borderRadius: 10,
		paddingHorizontal: 16,
		paddingVertical: 9,
		borderWidth: 1,
		borderColor: "#C7D2FE",
	},
	clearSearchBtnText: {
		fontSize: 13,
		fontWeight: "600",
		color: "#4F46E5",
	},

	// ── Toolbar: Search + Difficulty Sort + Filter Chips ─────────────────────────
	controlsContainer: {
		paddingTop: 10,
		paddingBottom: 4,
		gap: 10,
	},
	toolbarRow: {
		flexDirection: "row",
		alignItems: "center",
		gap: 8,
		marginHorizontal: 16,
	},
	searchBox: {
		flex: 1,
		height: 44,
		flexDirection: "row",
		alignItems: "center",
		gap: 8,
		backgroundColor: "#FFFFFF",
		borderRadius: 12,
		paddingHorizontal: 12,
		borderWidth: 1,
		borderColor: "#E2E8F0",
		shadowColor: "#0F172A",
		shadowOffset: { width: 0, height: 1 },
		shadowOpacity: 0.04,
		shadowRadius: 3,
	},
	searchInput: {
		flex: 1,
		fontSize: 14,
		color: "#1E293B",
		fontWeight: "500",
		padding: 0,
	},
	sortButton: {
		height: 44,
		flexDirection: "row",
		alignItems: "center",
		gap: 5,
		backgroundColor: "#FFFFFF",
		borderRadius: 12,
		paddingHorizontal: 12,
		borderWidth: 1,
		borderColor: "#E2E8F0",
		shadowColor: "#0F172A",
		shadowOffset: { width: 0, height: 1 },
		shadowOpacity: 0.04,
		shadowRadius: 3,
	},
	sortButtonActive: {
		backgroundColor: "#EEF2FF",
		borderColor: "#C7D2FE",
	},
	sortButtonText: {
		fontSize: 14,
		fontWeight: "600",
		color: rp.color.primary,
	},
	filterChipsRow: {
		paddingHorizontal: 16,
		gap: 8,
		alignItems: "center",
	},
	filterChip: {
		flexDirection: "row",
		alignItems: "center",
		gap: 6,
		minHeight: rp.hit,
		backgroundColor: "#FFFFFF",
		borderRadius: 22,
		paddingHorizontal: 14,
		borderWidth: 1,
		borderColor: rp.color.border,
	},
	filterDot: {
		width: 7,
		height: 7,
		borderRadius: 4,
	},
	filterChipText: {
		fontSize: 14,
		fontWeight: "600",
		color: rp.color.textMuted,
	},
	filterCountBadge: {
		backgroundColor: "#F1F5F9",
		borderRadius: 10,
		paddingHorizontal: 6,
		paddingVertical: 1,
		minWidth: 20,
		alignItems: "center",
	},
	filterCountBadgeAllActive: {
		backgroundColor: "rgba(255, 255, 255, 0.22)",
	},
	filterCountText: {
		fontSize: 12,
		fontWeight: "700",
		color: rp.color.textMuted,
	},

	// ── Sort Dropdown Menu ───────────────────────────────────────────────────────
	sortModalOverlay: {
		flex: 1,
		backgroundColor: "rgba(15, 23, 42, 0.25)",
		justifyContent: "flex-start",
		alignItems: "flex-end",
		paddingTop: 170,
		paddingRight: 16,
	},
	sortMenu: {
		backgroundColor: "#FFFFFF",
		borderRadius: 16,
		paddingVertical: 10,
		paddingHorizontal: 6,
		minWidth: 225,
		shadowColor: "#0F172A",
		shadowOpacity: 0.15,
		shadowRadius: 16,
		shadowOffset: { width: 0, height: 8 },
		elevation: 8,
	},
	sortMenuTitle: {
		fontSize: 12,
		fontWeight: "700",
		color: rp.color.textSubtle,
		textTransform: "uppercase",
		letterSpacing: 0.4,
		paddingHorizontal: 12,
		paddingVertical: 6,
	},
	sortMenuItem: {
		flexDirection: "row",
		alignItems: "center",
		gap: 10,
		paddingHorizontal: 12,
		paddingVertical: 11,
		borderRadius: 10,
	},
	sortMenuItemActive: {
		backgroundColor: "#EEF2FF",
	},
	sortMenuItemText: {
		fontSize: 15,
		fontWeight: "600",
		color: rp.color.textMuted,
	},
	sortMenuItemTextActive: {
		color: "#4F46E5",
		fontWeight: "700",
	},
});
