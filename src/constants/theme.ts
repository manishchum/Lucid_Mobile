export const COLORS = {
  primaryBlue: "#2563EB",
  gradientMidBlue: "#6094FF",
  backgroundBase: "#F8F9FF",
  pureWhite: "#FFFFFF",
  surfaceLight: "#EFF4FF",
  surfaceDim: "#E2E8F5",
  border: "#E5EAF3",
  textPrimary: "#0F172A",
  textSecondary: "#64748B",
  brandPurple: "#7C3AED",
  brandLightBlue: "#93B4FF",
} as const;

export const FONTS = {
  regular: "DMSans_400Regular",
  medium: "DMSans_500Medium",
  semiBold: "DMSans_600SemiBold",
  bold: "DMSans_700Bold",
} as const;

export const RADII = {
  standard: 8,
  pill: 9999,
} as const;

export { PRIVACY_POLICY_URL } from "../utils/legalLinks";
export const HAS_SEEN_WELCOME_KEY = "@lucidx:has_seen_welcome";
export const HAS_LOGGED_IN_KEY = "@lucidx:has_logged_in";
