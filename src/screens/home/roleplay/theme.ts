// Shared design tokens for the Roleplay flow (light appearance).
// Every text/background pair below is >= 4.5:1; icons and borders that carry
// meaning are >= 3:1.

export const rp = {
  color: {
    bg: "#F8FAFC",
    surface: "#FFFFFF",
    surfaceAlt: "#F1F5F9",
    border: "#CBD5E1",
    divider: "#E2E8F0",

    text: "#0F172A",
    textMuted: "#475569", // 7.6:1 on white
    textSubtle: "#64748B", // 4.8:1 on white (use for >= 12 pt only)

    primary: "#4F46E5", // 6.3:1 with white text
    primaryTint: "#EEF2FF",
    primaryTintBorder: "#C7D2FE",
    onPrimary: "#FFFFFF",

    success: "#047857",
    successTint: "#ECFDF5",
    warning: "#B45309",
    warningTint: "#FFFBEB",
    danger: "#B91C1C",
    dangerTint: "#FEF2F2",

    disabledBg: "#E2E8F0",
    disabledText: "#64748B",
  },
  space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 },
  radius: { sm: 8, md: 12, lg: 16, pill: 999 },
  // Minimum tap target (HIG 44 pt).
  hit: 44,
} as const;

export type Difficulty = "Easy" | "Medium" | "Hard";

// Difficulty is always shown with an icon + word, never colour alone.
export const DIFFICULTY_META: Record<
  Difficulty,
  { icon: string; color: string; tint: string }
> = {
  Easy: { icon: "signal-cellular-1", color: rp.color.success, tint: rp.color.successTint },
  Medium: { icon: "signal-cellular-2", color: rp.color.warning, tint: rp.color.warningTint },
  Hard: { icon: "signal-cellular-3", color: rp.color.danger, tint: rp.color.dangerTint },
};

export const normalizeDifficulty = (d?: string): Difficulty => {
  const l = (d || "").trim().toLowerCase();
  if (l === "easy") return "Easy";
  if (l === "hard") return "Hard";
  return "Medium";
};
