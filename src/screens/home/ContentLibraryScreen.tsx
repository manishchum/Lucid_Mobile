import React, { useState, useCallback, useEffect } from "react";
import {
	View,
	Text,
	StyleSheet,
	TextInput,
	FlatList,
	TouchableOpacity,
	ActivityIndicator,
	BackHandler,
	Animated,
	ScrollView,
	Alert,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import { useAuth } from "../../contex/AuthContext";

import {
	useContentCategories,
	useContentItems,
} from "../../api/content-library/Hooks";
import { ContentCategory, ContentItem } from "../../api/content-library/Dto";
import { STACK_ROUTES } from "../../navigations/Routes";
import RefreshSpinner from "../../components/pullToRefresh/RefreshSpinner";
import { shareContentLink, copyContentLink } from "../../utils/shareContent";
import ShareSheet, { ShareSheetAction } from "../../components/contentLibrary/ShareSheet";
import FolderCard from "../../components/contentLibrary/FolderCard";

export default function ContentLibraryScreen() {
	const insets = useSafeAreaInsets();
	const navigation = useNavigation<any>();
	const { cachedUser } = useAuth();
	const companyId = cachedUser?.companyId ?? null;

	const [searchQuery, setSearchQuery] = useState("");
	const [selectedCategory, setSelectedCategory] =
		useState<ContentCategory | null>(null);
	const [sortBy, setSortBy] = useState<"Newest" | "A-Z" | "Z-A">("Newest");
	const [showSortDropdown, setShowSortDropdown] = useState(false);
	const [isGridView, setIsGridView] = useState(false);
	const [refreshing, setRefreshing] = useState(false);

	// Multi-select inside a folder (long-press a file) -> one bundle share link.
	const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
	const isSelecting = selectedItemIds.length > 0;
	const toggleItemSelected = (id: string) =>
		setSelectedItemIds((prev) =>
			prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
		);
	const openOrToggleItem = (item: ContentItem) => {
		if (isSelecting) {
			toggleItemSelected(item.id);
		} else {
			navigation.navigate(STACK_ROUTES.CONTENT_VIEWER, { item });
		}
	};
	const shareSelectedItems = async () => {
		const ids = selectedItemIds;
		await shareContentLink({ item_ids: ids }, companyId);
		setSelectedItemIds([]);
	};
	const [sheet, setSheet] = useState<{
		title: string;
		subtitle?: string;
		actions: ShareSheetAction[];
	} | null>(null);
	const [toast, setToast] = useState<string | null>(null);
	const showToast = (msg: string) => {
		setToast(msg);
		setTimeout(() => setToast(null), 1800);
	};
	const linkActions = (
		payload: { item_ids?: string[]; category_id?: string },
		extra: ShareSheetAction[] = [],
	): ShareSheetAction[] => [
		...extra,
		{
			key: "copy",
			label: "Copy link",
			icon: "link-variant",
			onPress: async () => {
				if (await copyContentLink(payload, companyId)) showToast("Link copied");
			},
		},
		{
			key: "share",
			label: "Share via...",
			icon: "share-variant-outline",
			onPress: () => shareContentLink(payload, companyId),
		},
	];
	const promptShareFolder = (category: ContentCategory) =>
		setSheet({
			title: category.name,
			subtitle: "Folder",
			actions: linkActions({ category_id: category.id }),
		});
	const promptItemMenu = (item: ContentItem) =>
		setSheet({
			title: item.title,
			subtitle: fileMeta(item),
			actions: linkActions({ item_ids: [item.id] }, [
				{
					key: "open",
					label: "Open",
					icon: "open-in-new",
					onPress: () => navigation.navigate(STACK_ROUTES.CONTENT_VIEWER, { item }),
				},
			]),
		});

	useFocusEffect(
		React.useCallback(() => {
			const onBackPress = () => {
				if (selectedItemIds.length > 0) {
					setSelectedItemIds([]);
					return true;
				}
				if (selectedCategory !== null) {
					setSelectedCategory(null);
					return true;
				}
				return false;
			};

			const subscription = BackHandler.addEventListener(
				"hardwareBackPress",
				onBackPress,
			);
			return () => subscription.remove();
		}, [selectedCategory, selectedItemIds]),
	);

	const {
		data: categories = [],
		isLoading: loadingCats,
		refetch: refetchCats,
	} = useContentCategories(companyId);
	// Fetch ALL items to count them by category
	const {
		data: allItems = [],
		isLoading: loadingItems,
		refetch: refetchItems,
	} = useContentItems(undefined, companyId);

	// Skeleton Breathing Animation State
	const [skeletonOpacity] = useState(new Animated.Value(0.3));

	useEffect(() => {
		let anim: Animated.CompositeAnimation | null = null;
		if (loadingCats || loadingItems) {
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
				]),
			);
			anim.start();
		}
		return () => {
			if (anim) anim.stop();
		};
	}, [loadingCats, loadingItems, skeletonOpacity]);

	const onRefresh = useCallback(async () => {
		setRefreshing(true);
		try {
			await Promise.all([refetchCats(false), refetchItems(false)]);
		} catch (err) {
			console.error("[ContentLibraryScreen] Refresh error:", err);
		} finally {
			setRefreshing(false);
		}
	}, [refetchCats, refetchItems]);

	useFocusEffect(
		React.useCallback(() => {
			refetchCats(false).catch(() => {});
			refetchItems(false).catch(() => {});
		}, [refetchCats, refetchItems]),
	);

	const getItemsForCategory = (categoryId: string) => {
		return allItems.filter((item) => item.category_id === categoryId);
	};

	const getFileIconProps = (
		fileType?: string,
		fileUrl?: string,
	): { name: any; color: string; bgColor: string } => {
		const ft = (fileType || "").toLowerCase();
		const url = (fileUrl || "").toLowerCase();

		// Images
		if (ft.startsWith("image/") || /\.(jpg|jpeg|png|gif|webp|svg)($|\?)/.test(url)) {
			return { name: "image-outline", color: "#3B82F6", bgColor: "#EFF6FF" };
		}
		// Audio
		if (ft.startsWith("audio/") || /\.(mp3|wav|m4a|aac|flac|ogg)($|\?)/.test(url)) {
			return { name: "headphones", color: "#9333EA", bgColor: "#FAF5FF" };
		}
		// Video
		if (ft.startsWith("video/") || /\.(mp4|mov|avi|mkv|webm)($|\?)/.test(url)) {
			return { name: "play-circle-outline", color: "#F59E0B", bgColor: "#FFFBEB" };
		}

		// PDF Documents
		if (ft.includes("pdf") || url.endsWith(".pdf")) {
			return { name: "file-pdf-box", color: "#EF4444", bgColor: "#FEF2F2" };
		}

		// Excel / CSV / Spreadsheets
		if (
			ft.includes("excel") ||
			ft.includes("spreadsheet") ||
			ft.includes("csv") ||
			/\.(xls|xlsx|csv)($|\?)/.test(url)
		) {
			return { name: "file-excel-box", color: "#16A34A", bgColor: "#F0FDF4" };
		}

		// Word / Text Documents
		if (
			ft.includes("document") ||
			ft.includes("msword") ||
			ft.includes("wordprocessingml") ||
			/\.(doc|docx)($|\?)/.test(url)
		) {
			return { name: "file-word-box", color: "#2563EB", bgColor: "#EFF6FF" };
		}

		// PowerPoint / Presentations
		if (
			ft.includes("presentation") ||
			ft.includes("powerpoint") ||
			/\.(ppt|pptx|key)($|\?)/.test(url)
		) {
			return { name: "file-powerpoint-box", color: "#EA580C", bgColor: "#FFF7ED" };
		}

		// Code / Structured Data (JSON, XML, HTML, JS, TS)
		if (
			ft.includes("json") ||
			ft.includes("xml") ||
			ft.includes("html") ||
			/\.(json|xml|html|css|js|ts|jsx|tsx)($|\?)/.test(url)
		) {
			return { name: "file-code-outline", color: "#0284C7", bgColor: "#F0F9FF" };
		}

		// Plain Text / Notes
		if (ft.startsWith("text/") || /\.(txt|log|md)($|\?)/.test(url)) {
			return { name: "file-document-edit-outline", color: "#475569", bgColor: "#F8FAFC" };
		}

		// Archives / Zips
		if (
			ft.includes("zip") ||
			ft.includes("compressed") ||
			ft.includes("archive") ||
			/\.(zip|rar|7z|tar|gz)($|\?)/.test(url)
		) {
			return { name: "folder-zip-outline", color: "#D97706", bgColor: "#FFFBEB" };
		}

		// Default fallback document
		return { name: "file-document-outline", color: "#64748B", bgColor: "#F8FAFC" };
	};

	const fileTypeLabel = (item: ContentItem) => {
		const url = (item.file_url || "").split("?")[0];
		const ext = url.includes(".") ? url.split(".").pop() : "";
		if (ext && ext.length <= 5) return ext.toUpperCase();
		const sub = (item.file_type || "").split("/").pop() || "File";
		return sub.slice(0, 5).toUpperCase();
	};
	const formatSize = (n?: number) => {
		if (!n) return "";
		if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
		return `${(n / (1024 * 1024)).toFixed(1)} MB`;
	};
	const fileMeta = (item: ContentItem) => {
		const date = item.created_at
			? new Date(item.created_at).toLocaleDateString(undefined, {
					day: "numeric",
					month: "short",
					year: "numeric",
				})
			: "";
		return [fileTypeLabel(item), formatSize(item.file_size), date]
			.filter(Boolean)
			.join(" · ");
	};
	const renderFileRow = (item: ContentItem, folderName?: string) => {
		const iconProps = getFileIconProps(item.file_type, item.file_url);
		const selected = selectedItemIds.includes(item.id);
		return (
			<TouchableOpacity
				key={item.id}
				style={[styles.fileRow, selected && styles.fileRowSelected]}
				activeOpacity={0.7}
				onLongPress={() => toggleItemSelected(item.id)}
				onPress={() => openOrToggleItem(item)}>
				<View style={[styles.fileIcon, { backgroundColor: iconProps.bgColor }]}>
					<MaterialCommunityIcons name={iconProps.name} size={22} color={iconProps.color} />
				</View>
				<View style={{ flex: 1 }}>
					<Text numberOfLines={1} style={styles.fileTitle}>{item.title}</Text>
					<Text numberOfLines={1} style={styles.fileMeta}>
						{folderName ? `${folderName} · ` : ""}{fileMeta(item)}
					</Text>
				</View>
				{isSelecting ? (
					<MaterialCommunityIcons
						name={selected ? "check-circle" : "checkbox-blank-circle-outline"}
						size={22}
						color={selected ? "#2563eb" : "#cbd5e1"}
					/>
				) : (
					<TouchableOpacity
						hitSlop={{ top: 10, bottom: 10, left: 10, right: 6 }}
						onPress={() => promptItemMenu(item)}
						accessibilityLabel={`${item.title} options`}>
						<MaterialCommunityIcons name="dots-vertical" size={22} color="#64748b" />
					</TouchableOpacity>
				)}
			</TouchableOpacity>
		);
	};

	const renderFolderList = () => {
		let filteredCategories = categories.filter((c) =>
			c.name.toLowerCase().includes(searchQuery.toLowerCase()),
		);

		filteredCategories.sort((a, b) => {
			if (sortBy === "A-Z") {
				return (a.name || "")
					.toLowerCase()
					.localeCompare((b.name || "").toLowerCase());
			} else if (sortBy === "Z-A") {
				return (b.name || "")
					.toLowerCase()
					.localeCompare((a.name || "").toLowerCase());
			} else {
				// Newest: sort by created_at descending
				const timeA = a.created_at
					? new Date(a.created_at).getTime()
					: 0;
				const timeB = b.created_at
					? new Date(b.created_at).getTime()
					: 0;
				return timeB - timeA;
			}
		});

		const q = searchQuery.trim().toLowerCase();
		const matchedFiles = q
			? allItems.filter(
					(it) =>
						it.title.toLowerCase().includes(q) ||
						(it.description || "").toLowerCase().includes(q),
				)
			: [];
		const folderNameOf = (id: string) =>
			categories.find((c) => c.id === id)?.name;

		return (
			<>
				<FlatList
					numColumns={2}
					data={filteredCategories}
					keyExtractor={(item: ContentCategory) => item.id}
					showsVerticalScrollIndicator={false}
					columnWrapperStyle={styles.folderRow}
					contentContainerStyle={styles.folderGridContent}
					refreshControl={RefreshSpinner(refreshing, onRefresh)}
					renderItem={({ item }: { item: ContentCategory }) => (
						<FolderCard
							name={item.name}
							fileCount={getItemsForCategory(item.id).length}
							onPress={() => {
								setSearchQuery("");
								setSelectedCategory(item);
							}}
							onMenu={() => promptShareFolder(item)}
						/>
					)}
					ListHeaderComponent={
						q && filteredCategories.length > 0 ? (
							<Text style={styles.sectionLabel}>FOLDERS</Text>
						) : undefined
					}
					ListFooterComponent={
						matchedFiles.length > 0 ? (
							<View>
								<Text style={styles.sectionLabel}>FILES</Text>
								{matchedFiles.map((f) => renderFileRow(f, folderNameOf(f.category_id)))}
							</View>
						) : undefined
					}
					ListEmptyComponent={
						matchedFiles.length > 0 ? undefined : (
							<View style={styles.emptyContainer}>
								<Text style={styles.emptyText}>
									{q ? "No folders or files found" : "No folders found"}
								</Text>
							</View>
						)
					}
				/>
			</>
		);
	};

	const renderItemList = () => {
		if (!selectedCategory) return null;

		let items = getItemsForCategory(selectedCategory.id);
		if (searchQuery) {
			items = items.filter(
				(item) =>
					item.title
						.toLowerCase()
						.includes(searchQuery.toLowerCase()) ||
					(item.description &&
						item.description
							.toLowerCase()
							.includes(searchQuery.toLowerCase())),
			);
		}

		// Apply the global sort to items as well
		items.sort((a, b) => {
			if (sortBy === "A-Z") {
				return (a.title || "")
					.toLowerCase()
					.localeCompare((b.title || "").toLowerCase());
			} else if (sortBy === "Z-A") {
				return (b.title || "")
					.toLowerCase()
					.localeCompare((a.title || "").toLowerCase());
			} else {
				const timeA = a.created_at
					? new Date(a.created_at).getTime()
					: 0;
				const timeB = b.created_at
					? new Date(b.created_at).getTime()
					: 0;
				return timeB - timeA;
			}
		});

		return (
			<>
				<View style={styles.crumbRow}>
					<TouchableOpacity
						style={styles.backButton}
						onPress={() => {
							setSelectedItemIds([]);
							setSelectedCategory(null);
						}}
						accessibilityLabel="Back to library">
						<MaterialCommunityIcons name="arrow-left" size={20} color="#0f172a" />
					</TouchableOpacity>
					<View style={{ flex: 1 }}>
						<View style={styles.crumbs}>
							<TouchableOpacity
								onPress={() => {
									setSelectedItemIds([]);
									setSelectedCategory(null);
								}}>
								<Text style={styles.crumbLink}>Library</Text>
							</TouchableOpacity>
							<MaterialCommunityIcons name="chevron-right" size={16} color="#94a3b8" />
							<Text numberOfLines={1} style={styles.crumbCurrent}>
								{selectedCategory.name}
							</Text>
						</View>
						<Text style={styles.categoryHeaderSubtitle}>
							{items.length} {items.length === 1 ? "FILE" : "FILES"}
						</Text>
					</View>
					<TouchableOpacity
						style={styles.toggleViewBtn}
						onPress={() => promptShareFolder(selectedCategory)}
						accessibilityLabel="Folder options">
						<MaterialCommunityIcons name="dots-vertical" size={20} color="#475569" />
					</TouchableOpacity>
				</View>

				<FlatList
					data={items}
					keyExtractor={(item: ContentItem) => item.id}
					showsVerticalScrollIndicator={false}
					contentContainerStyle={styles.fileListContent}
					refreshControl={RefreshSpinner(refreshing, onRefresh)}
					renderItem={({ item }: { item: ContentItem }) => renderFileRow(item)}
					ListEmptyComponent={
						<View style={styles.emptyContainer}>
							<Text style={styles.emptyText}>No files in this folder</Text>
						</View>
					}
				/>
			</>
		);
	};

	return (
		<View style={styles.container}>
			<View style={styles.searchWrap}>
				<View style={styles.searchContainer}>
					<MaterialCommunityIcons
						name="magnify"
						size={22}
						color="#94a3b8"
						style={styles.searchIcon}
					/>
					<TextInput
						style={styles.searchInput}
						placeholder="Search folders or files"
						value={searchQuery}
						onChangeText={setSearchQuery}
						placeholderTextColor="#94a3b8"
					/>
					{searchQuery.length > 0 && (
						<TouchableOpacity
							hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
							onPress={() => setSearchQuery("")}
							accessibilityLabel="Clear search">
							<MaterialCommunityIcons name="close-circle" size={18} color="#94a3b8" />
						</TouchableOpacity>
					)}
					<View style={styles.searchDivider} />
					<TouchableOpacity
						style={styles.sortInline}
						onPress={() => setShowSortDropdown(!showSortDropdown)}>
						<MaterialCommunityIcons name="sort" size={18} color="#475569" />
						<Text style={styles.sortDropdownText}>{sortBy}</Text>
						<MaterialCommunityIcons
							name={showSortDropdown ? "chevron-up" : "chevron-down"}
							size={16}
							color="#475569"
						/>
					</TouchableOpacity>
				</View>
				{showSortDropdown && (
					<View style={[styles.dropdownMenu, { left: undefined, right: 0 }]}>
						{(["Newest", "A-Z", "Z-A"] as const).map((option) => (
							<TouchableOpacity
								key={option}
								style={styles.dropdownItem}
								onPress={() => {
									setSortBy(option);
									setShowSortDropdown(false);
								}}>
								<Text
									style={[
										styles.dropdownItemText,
										sortBy === option && styles.dropdownItemTextSelected,
									]}>
									{option}
								</Text>
								{sortBy === option && (
									<MaterialCommunityIcons name="check" size={16} color="#3b82f6" />
								)}
							</TouchableOpacity>
						))}
					</View>
				)}
			</View>

			{loadingCats || loadingItems ? (
				<ScrollView
					showsVerticalScrollIndicator={false}
					style={{ flex: 1 }}
					contentContainerStyle={{
						paddingHorizontal: 16,
						paddingTop: 16,
					}}>
					{/* Horizontal scroll chips skeleton */}
					<View style={{ flexDirection: "row", marginBottom: 20 }}>
						{Array.from({ length: 4 }).map((_, idx) => (
							<Animated.View
								key={idx}
								style={[
									styles.skeletonChip,
									{ opacity: skeletonOpacity },
								]}
							/>
						))}
					</View>

					{/* List items / grid items skeleton */}
					<View
						style={{
							flexDirection: "row",
							flexWrap: "wrap",
							justifyContent: "space-between",
						}}>
						{Array.from({ length: 4 }).map((_, idx) => (
							<View key={idx} style={styles.skeletonGridItem}>
								<Animated.View
									style={[
										styles.skeletonImagePlaceholder,
										{ opacity: skeletonOpacity },
									]}
								/>
								<View style={{ padding: 12 }}>
									<Animated.View
										style={[
											styles.skeletonLineLong,
											{
												opacity: skeletonOpacity,
												width: "80%",
												height: 14,
												marginBottom: 8,
											},
										]}
									/>
									<Animated.View
										style={[
											styles.skeletonLineShort,
											{
												opacity: skeletonOpacity,
												width: "50%",
												height: 10,
											},
										]}
									/>
								</View>
							</View>
						))}
					</View>
				</ScrollView>
			) : selectedCategory ? (
				renderItemList()
			) : (
				renderFolderList()
			)}

			<ShareSheet
				visible={!!sheet}
				title={sheet?.title ?? ""}
				subtitle={sheet?.subtitle}
				actions={sheet?.actions ?? []}
				onClose={() => setSheet(null)}
			/>
			{toast ? (
				<View style={[styles.toast, { bottom: insets.bottom + 28 }]} pointerEvents="none">
					<Text style={styles.toastText}>{toast}</Text>
				</View>
			) : null}

			{selectedCategory && isSelecting && (
				<View style={[styles.selectionBar, { bottom: insets.bottom + 16 }]}>
					<Text style={styles.selectionText}>
						{selectedItemIds.length} selected
					</Text>
					<View style={{ flexDirection: "row", gap: 20 }}>
						<TouchableOpacity onPress={() => setSelectedItemIds([])}>
							<Text style={[styles.selectionAction, { color: "#cbd5e1" }]}>
								Cancel
							</Text>
						</TouchableOpacity>
						<TouchableOpacity onPress={shareSelectedItems}>
							<Text style={styles.selectionAction}>
								{selectedItemIds.length > 1 ? "Share link" : "Share"}
							</Text>
						</TouchableOpacity>
					</View>
				</View>
			)}
		</View>
	);
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
		backgroundColor: "#fff",
	},
	searchWrap: {
		marginHorizontal: 16,
		marginTop: 16,
		marginBottom: 16,
		zIndex: 20,
	},
	searchDivider: {
		width: 1,
		height: 24,
		backgroundColor: "#e2e8f0",
		marginHorizontal: 8,
	},
	sortInline: {
		flexDirection: "row",
		alignItems: "center",
		gap: 4,
		paddingVertical: 6,
	},
	searchContainer: {
		flexDirection: "row",
		alignItems: "center",
		backgroundColor: "#ffffff",
		borderRadius: 12,
		borderWidth: 1,
		borderColor: "#e2e8f0",
		paddingHorizontal: 12,
	},
	searchIcon: {
		marginRight: 8,
	},
	searchInput: {
		flex: 1,
		height: 48,
		fontSize: 15,
		color: "#0f172a",
	},
	toolbarContainer: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "center",
		paddingHorizontal: 16,
		marginBottom: 16,
	},
	sortContainer: {
		flexDirection: "row",
		alignItems: "center",
	},
	toggleViewBtn: {
		width: 36,
		height: 36,
		borderRadius: 8,
		backgroundColor: "#ffffff",
		borderWidth: 1,
		borderColor: "#e2e8f0",
		justifyContent: "center",
		alignItems: "center",
	},
	categoryHeaderRow: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "center",
		paddingHorizontal: 16,
		marginBottom: 20,
	},
	categoryHeader: {
		flexDirection: "row",
		alignItems: "center",
		flex: 1,
		marginRight: 12,
	},
	sortLabel: {
		fontSize: 12,
		fontWeight: "600",
		color: "#94a3b8",
		marginRight: 8,
		letterSpacing: 0.5,
	},
	sortDropdown: {
		flexDirection: "row",
		alignItems: "center",
		borderWidth: 1,
		borderColor: "#e2e8f0",
		borderRadius: 8,
		paddingHorizontal: 10,
		paddingVertical: 6,
		backgroundColor: "#ffffff",
		minWidth: 100,
		justifyContent: "space-between",
	},
	sortDropdownText: {
		fontSize: 13,
		color: "#1e293b",
		marginRight: 4,
		fontWeight: "500",
	},
	dropdownMenu: {
		position: "absolute",
		top: "100%",
		left: 0,
		marginTop: 4,
		backgroundColor: "#ffffff",
		borderRadius: 8,
		borderWidth: 1,
		borderColor: "#e2e8f0",
		shadowColor: "#000",
		shadowOffset: { width: 0, height: 4 },
		shadowOpacity: 0.1,
		shadowRadius: 12,
		// elevation: 5,
		minWidth: 120,
		zIndex: 100,
	},
	dropdownItem: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		paddingHorizontal: 12,
		paddingVertical: 10,
		borderBottomWidth: 1,
		borderBottomColor: "#f1f5f9",
	},
	dropdownItemText: {
		fontSize: 13,
		color: "#475569",
	},
	dropdownItemTextSelected: {
		color: "#3b82f6",
		fontWeight: "600",
	},
	backButton: {
		width: 40,
		height: 40,
		borderRadius: 20,
		backgroundColor: "#ffffff",
		borderWidth: 1,
		borderColor: "#e2e8f0",
		justifyContent: "center",
		alignItems: "center",
		marginRight: 12,
	},
	categoryHeaderTitle: {
		fontSize: 18,
		fontWeight: "700",
		color: "#0f172a",
	},
	categoryHeaderSubtitle: {
		fontSize: 12,
		color: "#94a3b8",
		fontWeight: "600",
		marginTop: 2,
		letterSpacing: 0.5,
	},
	listContent: {
		paddingHorizontal: 16,
		paddingBottom: 24,
		gap: 12,
	},
	folderCard: {
		flexDirection: "row",
		alignItems: "center",
		backgroundColor: "#ffffff",
		borderRadius: 16,
		padding: 16,
		borderWidth: 1,
		borderColor: "#e2e8f0",
		shadowColor: "#0f172a",
		shadowOffset: { width: 0, height: 2 },
		shadowOpacity: 0.04,
		shadowRadius: 8,
		// elevation: 2,
	},
	folderIconContainer: {
		width: 48,
		height: 48,
		borderRadius: 12,
		backgroundColor: "#eff6ff",
		justifyContent: "center",
		alignItems: "center",
		marginRight: 16,
	},
	folderTextContainer: {
		flex: 1,
	},
	folderTitle: {
		fontSize: 16,
		fontWeight: "700",
		color: "#0f172a",
		marginBottom: 4,
	},
	folderSubtitle: {
		fontSize: 11,
		fontWeight: "600",
		color: "#94a3b8",
		letterSpacing: 0.5,
	},
	itemSelected: {
		borderWidth: 2,
		borderColor: "#2563eb",
		backgroundColor: "#eff6ff",
	},
	selectionBar: {
		position: "absolute",
		left: 16,
		right: 16,
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		backgroundColor: "#0f172a",
		borderRadius: 16,
		paddingHorizontal: 16,
		paddingVertical: 12,
	},
	selectionText: { color: "#fff", fontWeight: "700", fontSize: 14 },
	selectionAction: { color: "#93c5fd", fontWeight: "700", fontSize: 14 },
	itemCard: {
		flexDirection: "row",
		alignItems: "center",
		backgroundColor: "#ffffff",
		borderRadius: 16,
		padding: 16,
		borderWidth: 1,
		borderColor: "#e2e8f0",
		shadowColor: "#0f172a",
		shadowOffset: { width: 0, height: 2 },
		shadowOpacity: 0.04,
		shadowRadius: 8,
		// elevation: 2,
	},
	itemIconContainer: {
		width: 48,
		height: 48,
		borderRadius: 12,
		justifyContent: "center",
		alignItems: "center",
		marginRight: 16,
	},
	itemTextContainer: {
		flex: 1,
	},
	itemTitle: {
		fontSize: 16,
		fontWeight: "700",
		color: "#0f172a",
		marginBottom: 4,
	},
	itemSubtitle: {
		fontSize: 13,
		color: "#64748b",
	},
	loadingContainer: {
		flex: 1,
		justifyContent: "center",
		alignItems: "center",
	},
	emptyContainer: {
		padding: 40,
		alignItems: "center",
	},
	emptyText: {
		fontSize: 15,
		color: "#94a3b8",
		fontWeight: "500",
	},
	sectionLabel: {
		fontSize: 11,
		fontWeight: "700",
		color: "#94a3b8",
		letterSpacing: 0.8,
		marginBottom: 10,
		marginTop: 4,
	},
	crumbRow: {
		flexDirection: "row",
		alignItems: "center",
		paddingHorizontal: 16,
		marginTop: 16,
		marginBottom: 12,
		gap: 12,
	},
	crumbs: { flexDirection: "row", alignItems: "center" },
	crumbLink: { fontSize: 14, fontWeight: "600", color: "#2563eb" },
	crumbCurrent: { flex: 1, fontSize: 14, fontWeight: "800", color: "#0f172a" },
	fileListContent: { paddingHorizontal: 16, paddingBottom: 100 },
	fileRow: {
		flexDirection: "row",
		alignItems: "center",
		paddingVertical: 12,
		paddingHorizontal: 4,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: "#e2e8f0",
		gap: 12,
	},
	fileRowSelected: { backgroundColor: "#eff6ff", borderRadius: 12 },
	fileIcon: {
		width: 42,
		height: 42,
		borderRadius: 12,
		alignItems: "center",
		justifyContent: "center",
	},
	fileTitle: { fontSize: 15, fontWeight: "700", color: "#0f172a" },
	fileMeta: { fontSize: 12, color: "#94a3b8", marginTop: 2, fontWeight: "500" },
	toast: {
		position: "absolute",
		alignSelf: "center",
		backgroundColor: "#0f172a",
		paddingHorizontal: 18,
		paddingVertical: 10,
		borderRadius: 20,
	},
	toastText: { color: "#fff", fontWeight: "700", fontSize: 13 },
	folderRow: { gap: 14, marginBottom: 14, justifyContent: "flex-start" },
	folderGridContent: { paddingHorizontal: 16, paddingBottom: 32 },
	gridContent: {
		paddingHorizontal: 10,
		paddingBottom: 24,
	},
	folderGridCard: {
		flex: 1,
		backgroundColor: "#ffffff",
		borderRadius: 16,
		padding: 16,
		margin: 6,
		borderWidth: 1,
		borderColor: "#e2e8f0",
		shadowColor: "#0f172a",
		shadowOffset: { width: 0, height: 2 },
		shadowOpacity: 0.04,
		shadowRadius: 8,
		// elevation: 2,
		alignItems: "flex-start",
		minHeight: 120,
		justifyContent: "space-between",
	},
	folderGridTitle: {
		fontSize: 14,
		fontWeight: "700",
		color: "#0f172a",
		marginBottom: 4,
		marginTop: 12,
	},
	folderGridSubtitle: {
		fontSize: 11,
		fontWeight: "600",
		color: "#94a3b8",
		letterSpacing: 0.5,
	},
	itemGridCard: {
		flex: 1,
		backgroundColor: "#ffffff",
		borderRadius: 16,
		padding: 16,
		margin: 6,
		borderWidth: 1,
		borderColor: "#e2e8f0",
		shadowColor: "#0f172a",
		shadowOffset: { width: 0, height: 2 },
		shadowOpacity: 0.04,
		shadowRadius: 8,
		// elevation: 2,
		alignItems: "flex-start",
		minHeight: 120,
		justifyContent: "space-between",
	},
	itemGridTitle: {
		fontSize: 14,
		fontWeight: "700",
		color: "#0f172a",
		marginBottom: 4,
	},
	itemGridSubtitle: {
		fontSize: 11,
		color: "#64748b",
	},
	skeletonLineShort: {
		backgroundColor: "#E2E8F0",
		borderRadius: 6,
	},
	skeletonLineLong: {
		backgroundColor: "#E2E8F0",
		borderRadius: 8,
	},
	skeletonChip: {
		width: 80,
		height: 32,
		borderRadius: 16,
		backgroundColor: "#E2E8F0",
		marginRight: 8,
	},
	skeletonGridItem: {
		width: "48%",
		backgroundColor: "#FFFFFF",
		borderRadius: 16,
		borderWidth: 1,
		borderColor: "#E2E8F0",
		marginBottom: 12,
		overflow: "hidden",
	},
	skeletonImagePlaceholder: {
		height: 100,
		backgroundColor: "#E2E8F0",
	},
});
