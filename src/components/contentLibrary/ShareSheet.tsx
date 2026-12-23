import React from "react";
import {
	Modal,
	View,
	Text,
	StyleSheet,
	TouchableOpacity,
	Pressable,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export interface ShareSheetAction {
	key: string;
	label: string;
	icon: string;
	onPress: () => void;
}

interface Props {
	visible: boolean;
	title: string;
	subtitle?: string;
	actions: ShareSheetAction[];
	onClose: () => void;
}

export default function ShareSheet({
	visible,
	title,
	subtitle,
	actions,
	onClose,
}: Props) {
	const insets = useSafeAreaInsets();
	return (
		<Modal
			visible={visible}
			transparent
			animationType="fade"
			onRequestClose={onClose}
			statusBarTranslucent>
			<Pressable style={styles.backdrop} onPress={onClose}>
				<Pressable
					style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}
					onPress={() => {}}>
					<View style={styles.grabber} />
					<Text numberOfLines={1} style={styles.title}>
						{title}
					</Text>
					{subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
					<View style={{ marginTop: 8 }}>
						{actions.map((a) => (
							<TouchableOpacity
								key={a.key}
								style={styles.action}
								activeOpacity={0.6}
								onPress={() => {
									onClose();
									a.onPress();
								}}>
								<View style={styles.actionIcon}>
									<MaterialCommunityIcons
										name={a.icon as any}
										size={20}
										color="#2563eb"
									/>
								</View>
								<Text style={styles.actionLabel}>{a.label}</Text>
							</TouchableOpacity>
						))}
					</View>
				</Pressable>
			</Pressable>
		</Modal>
	);
}

const styles = StyleSheet.create({
	backdrop: {
		flex: 1,
		backgroundColor: "rgba(15,23,42,0.45)",
		justifyContent: "flex-end",
	},
	sheet: {
		backgroundColor: "#fff",
		borderTopLeftRadius: 24,
		borderTopRightRadius: 24,
		paddingHorizontal: 20,
		paddingTop: 10,
	},
	grabber: {
		alignSelf: "center",
		width: 40,
		height: 4,
		borderRadius: 2,
		backgroundColor: "#e2e8f0",
		marginBottom: 14,
	},
	title: { fontSize: 17, fontWeight: "800", color: "#0f172a" },
	subtitle: { fontSize: 12, color: "#94a3b8", fontWeight: "600", marginTop: 2 },
	action: {
		flexDirection: "row",
		alignItems: "center",
		paddingVertical: 12,
	},
	actionIcon: {
		width: 40,
		height: 40,
		borderRadius: 12,
		backgroundColor: "#eff6ff",
		alignItems: "center",
		justifyContent: "center",
		marginRight: 14,
	},
	actionLabel: { fontSize: 15, fontWeight: "600", color: "#0f172a" },
});
