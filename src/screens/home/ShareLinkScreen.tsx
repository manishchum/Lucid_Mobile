import React, { useEffect, useState, useCallback } from "react";
import {
	View,
	Text,
	StyleSheet,
	FlatList,
	TouchableOpacity,
	ActivityIndicator,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, useRoute } from "@react-navigation/native";
import { useAuth } from "../../contex/AuthContext";
import { resolveShareLink } from "../../api/content-library/Request";
import { ContentItem, ResolvedShareLink } from "../../api/content-library/Dto";
import { STACK_ROUTES } from "../../navigations/Routes";

type BlockedCode = "not_found" | "cross_company" | "no_function_access" | "error";

const TITLES: Record<BlockedCode, string> = {
	not_found: "Link not found",
	cross_company: "You don't have access",
	no_function_access: "You don't have access",
	error: "Couldn't open link",
};

const MESSAGES: Record<BlockedCode, string> = {
	not_found: "This link was not found.",
	cross_company:
		"This link belongs to another organization and can't be opened with your account.",
	no_function_access:
		"Your function doesn't have access to this content. Contact your manager if you need it.",
	error: "Something went wrong while opening this link. Please try again.",
};

export default function ShareLinkScreen() {
	const insets = useSafeAreaInsets();
	const navigation = useNavigation<any>();
	const route = useRoute<any>();
	const { cachedUser } = useAuth();
	const companyId = cachedUser?.companyId ?? null;
	const token: string | undefined = route.params?.token;

	const [loading, setLoading] = useState(true);
	const [data, setData] = useState<ResolvedShareLink | null>(null);
	const [blocked, setBlocked] = useState<{ code: BlockedCode; message: string } | null>(null);

	const load = useCallback(async () => {
		if (!token) {
			setBlocked({ code: "not_found", message: MESSAGES.not_found });
			setLoading(false);
			return;
		}
		setLoading(true);
		try {
			const res = await resolveShareLink(token, companyId);
			setData(res.data);
			setBlocked(null);
		} catch (err: any) {
			const detail = err?.data?.detail;
			const apiCode = detail && typeof detail === "object" ? detail.code : undefined;
			const code: BlockedCode =
				apiCode && apiCode in MESSAGES
					? apiCode
					: err?.status === 404
					? "not_found"
					: "error";
			setBlocked({
				code,
				message:
					(detail && typeof detail === "object" && detail.message) || MESSAGES[code],
			});
			setData(null);
		} finally {
			setLoading(false);
		}
	}, [token, companyId]);

	useEffect(() => {
		load();
	}, [load]);

	const goBack = () =>
		navigation.canGoBack() ? navigation.goBack() : navigation.navigate("AppTabs");

	return (
		<View style={[styles.container, { paddingTop: insets.top }]}>
			<View style={styles.header}>
				<TouchableOpacity style={styles.headerBtn} onPress={goBack}>
					<MaterialCommunityIcons name="arrow-left" size={22} color="#0f172a" />
				</TouchableOpacity>
				<View style={{ flex: 1 }}>
					<Text style={styles.headerTitle} numberOfLines={1}>
						{data?.title ?? "Shared content"}
					</Text>
					{data && (
						<Text style={styles.headerSubtitle}>
							{data.link_type === "folder"
								? "Shared folder"
								: data.link_type === "bundle"
								? "Shared files"
								: "Shared file"}
							{" · "}
							{data.items.length} {data.items.length === 1 ? "file" : "files"}
						</Text>
					)}
				</View>
			</View>

			{loading ? (
				<View style={styles.center}>
					<ActivityIndicator size="large" color="#3b82f6" />
				</View>
			) : blocked ? (
				<View style={styles.center}>
					<View style={styles.blockedIcon}>
						<MaterialCommunityIcons
							name={
								blocked.code === "not_found" || blocked.code === "error"
									? "link-off"
									: "shield-lock-outline"
							}
							size={28}
							color="#64748b"
						/>
					</View>
					<Text style={styles.blockedTitle}>{TITLES[blocked.code]}</Text>
					<Text style={styles.blockedText}>{blocked.message}</Text>
					{blocked.code === "error" ? (
						<TouchableOpacity style={styles.primaryBtn} onPress={load}>
							<Text style={styles.primaryBtnText}>Try again</Text>
						</TouchableOpacity>
					) : (
						<TouchableOpacity style={styles.primaryBtn} onPress={goBack}>
							<Text style={styles.primaryBtnText}>Go back</Text>
						</TouchableOpacity>
					)}
				</View>
			) : (
				<FlatList
					data={data?.items ?? []}
					keyExtractor={(item: ContentItem) => item.id}
					contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}
					ListHeaderComponent={
						data && data.hidden_count > 0 ? (
							<View style={styles.notice}>
								<Text style={styles.noticeText}>
									{data.hidden_count}{" "}
									{data.hidden_count === 1 ? "file isn't" : "files aren't"} available to
									your function and {data.hidden_count === 1 ? "is" : "are"} not shown.
								</Text>
							</View>
						) : undefined
					}
					ListEmptyComponent={
						<Text style={styles.empty}>This folder has no files yet.</Text>
					}
					renderItem={({ item }: { item: ContentItem }) => (
						<TouchableOpacity
							style={styles.row}
							activeOpacity={0.7}
							onPress={() =>
								navigation.navigate(STACK_ROUTES.CONTENT_VIEWER, { item })
							}>
							<MaterialCommunityIcons
								name="file-document-outline"
								size={22}
								color="#3b82f6"
							/>
							<Text style={styles.rowTitle} numberOfLines={2}>
								{item.title}
							</Text>
							<MaterialCommunityIcons name="chevron-right" size={22} color="#cbd5e1" />
						</TouchableOpacity>
					)}
				/>
			)}
		</View>
	);
}

const styles = StyleSheet.create({
	container: { flex: 1, backgroundColor: "#F8FAFC" },
	header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 12 },
	headerBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: "#fff", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#e2e8f0" },
	headerTitle: { fontSize: 17, fontWeight: "700", color: "#0f172a" },
	headerSubtitle: { fontSize: 12, color: "#64748b", marginTop: 1 },
	center: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32 },
	blockedIcon: { width: 56, height: 56, borderRadius: 18, backgroundColor: "#f1f5f9", alignItems: "center", justifyContent: "center", marginBottom: 14 },
	blockedTitle: { fontSize: 17, fontWeight: "700", color: "#0f172a", marginBottom: 6 },
	blockedText: { fontSize: 14, color: "#64748b", textAlign: "center", marginBottom: 20 },
	primaryBtn: { backgroundColor: "#2563eb", paddingHorizontal: 22, paddingVertical: 11, borderRadius: 12 },
	primaryBtnText: { color: "#fff", fontWeight: "700", fontSize: 14 },
	notice: { backgroundColor: "#fffbeb", borderColor: "#fde68a", borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 12 },
	noticeText: { color: "#92400e", fontSize: 12 },
	row: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#fff", borderRadius: 14, borderWidth: 1, borderColor: "#e2e8f0", padding: 14, marginBottom: 10 },
	rowTitle: { flex: 1, fontSize: 14, fontWeight: "600", color: "#0f172a" },
	empty: { textAlign: "center", color: "#94a3b8", marginTop: 40 },
});
