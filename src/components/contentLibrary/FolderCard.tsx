import React from "react";
import {
	View,
	Text,
	StyleSheet,
	TouchableOpacity,
	useWindowDimensions,
} from "react-native";
import Svg, { Defs, LinearGradient, Stop, Path, Rect } from "react-native-svg";
import { MaterialCommunityIcons } from "@expo/vector-icons";

// Matches the web content library: a glossy blue folder with a paper sheet peeking out.
const VB_W = 250;
const VB_H = 215;

interface Props {
	name: string;
	fileCount: number;
	onPress: () => void;
	onMenu: () => void;
}

export default function FolderCard({
	name,
	fileCount,
	onPress,
	onMenu,
}: Props) {
	const { width: screenW } = useWindowDimensions();
	// Fixed 2-column width so a lone folder keeps the same size as in a full row.
	const cardW = Math.floor((screenW - 32 - 14) / 2);
	return (
		<TouchableOpacity
			style={[styles.wrap, { width: cardW }]}
			activeOpacity={0.85}
			onPress={onPress}
			onLongPress={onMenu}
			accessibilityRole="button"
			accessibilityLabel={`${name} folder, ${fileCount} files`}>
			<Svg
				width="100%"
				height="100%"
				viewBox={`0 0 ${VB_W} ${VB_H}`}
				style={StyleSheet.absoluteFill}>
				<Defs>
					<LinearGradient id="fcBack" x1="0" y1="0" x2="0" y2="1">
						<Stop offset="0" stopColor="#4CC3FA" />
						<Stop offset="1" stopColor="#2BA8F0" />
					</LinearGradient>
					<LinearGradient id="fcFront" x1="0" y1="0" x2="0" y2="1">
						<Stop offset="0" stopColor="#3DB8F8" />
						<Stop offset="1" stopColor="#0A62E6" />
					</LinearGradient>
				</Defs>
				{/* Back panel with tab */}
				<Path
					d="M0 22 Q0 0 22 0 H84 Q95 0 103 8 L112 16 Q118 22 130 22 H228 Q250 22 250 44 V193 Q250 215 228 215 H22 Q0 215 0 193 Z"
					fill="url(#fcBack)"
				/>
				{/* Paper */}
				<Rect x={12} y={26} width={226} height={30} rx={10} fill="#FFFFFF" />
				{/* Front panel */}
				<Rect
					x={0.75}
					y={42}
					width={248.5}
					height={172.25}
					rx={20}
					fill="url(#fcFront)"
					stroke="rgba(255,255,255,0.45)"
					strokeWidth={1.5}
				/>
			</Svg>

			<View style={styles.labelWrap} pointerEvents="box-none">
				<View style={styles.titleRow}>
					<Text numberOfLines={2} style={styles.title}>
						{name}
					</Text>
				</View>
				<View style={styles.metaRow}>
					<Text style={styles.meta}>
						{fileCount} {fileCount === 1 ? "file" : "files"}
					</Text>
					<TouchableOpacity
						hitSlop={{ top: 10, bottom: 10, left: 12, right: 8 }}
						onPress={onMenu}
						accessibilityLabel={`${name} options`}>
						<MaterialCommunityIcons
							name="dots-vertical"
							size={18}
							color="#fff"
						/>
					</TouchableOpacity>
				</View>
			</View>
		</TouchableOpacity>
	);
}

const styles = StyleSheet.create({
	wrap: {
		aspectRatio: VB_W / VB_H,
		shadowColor: "#0A62E6",
		shadowOffset: { width: 0, height: 6 },
		shadowOpacity: 0.18,
		shadowRadius: 10,
	},
	labelWrap: {
		position: "absolute",
		left: 14,
		right: 8,
		bottom: 12,
	},
	titleRow: {
		flexDirection: "row",
		alignItems: "flex-end",
		paddingRight: 4,
	},
	title: {
		flex: 1,
		color: "#fff",
		fontSize: 15,
		lineHeight: 19,
		fontWeight: "800",
	},
	metaRow: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		marginTop: 2,
	},
	meta: {
		color: "rgba(255,255,255,0.92)",
		fontSize: 11,
		fontWeight: "600",
	},
});
