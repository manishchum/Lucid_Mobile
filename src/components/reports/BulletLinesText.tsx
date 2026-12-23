import React from "react";
import { View, Text, StyleSheet, TextStyle, StyleProp } from "react-native";

interface BulletLinesTextProps {
  text?: string | null;
  textColor?: string;
  bulletColor?: string;
  textStyle?: StyleProp<TextStyle>;
  gap?: number;
}

/**
 * Renders newline-separated LLM bullet lines ('• ', '- ', '* ') with clean
 * hanging-indent alignment and **bold** inline support, without altering LLM text.
 */
export const BulletLinesText: React.FC<BulletLinesTextProps> = ({
  text,
  textColor = "#475569",
  bulletColor,
  textStyle,
  gap = 6,
}) => {
  if (!text || typeof text !== "string") return null;

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return null;

  const resolvedBulletColor = bulletColor || textColor;

  const renderTextWithBold = (txt: string) => {
    const parts = txt.split(/\*\*([\s\S]*?)\*\*/);
    return parts.map((part, idx) => {
      const isBold = idx % 2 === 1;
      return (
        <Text
          key={idx}
          style={[
            {
              fontWeight: isBold ? "700" : "500",
              color: isBold ? "#0F172A" : textColor,
            },
            textStyle,
            isBold ? { fontWeight: "700", color: "#0F172A" } : null,
          ]}
        >
          {part}
        </Text>
      );
    });
  };

  return (
    <View style={{ gap }}>
      {lines.map((line, idx) => {
        const isBullet =
          line.startsWith("•") || line.startsWith("-") || line.startsWith("*");
        const cleanLine = isBullet ? line.replace(/^[-•*]\s*/, "") : line;

        if (isBullet) {
          return (
            <View key={idx} style={styles.bulletRow}>
              <Text style={[styles.bulletDot, { color: resolvedBulletColor }]}>
                •
              </Text>
              <Text style={[styles.bulletText, { color: textColor }, textStyle]}>
                {renderTextWithBold(cleanLine)}
              </Text>
            </View>
          );
        }

        return (
          <Text key={idx} style={[styles.plainText, { color: textColor }, textStyle]}>
            {renderTextWithBold(cleanLine)}
          </Text>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  bulletRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingLeft: 2,
  },
  bulletDot: {
    fontSize: 14,
    fontWeight: "900",
    marginRight: 8,
    lineHeight: 19,
  },
  bulletText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
  },
  plainText: {
    fontSize: 13,
    lineHeight: 19,
  },
});
