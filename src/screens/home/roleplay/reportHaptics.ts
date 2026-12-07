import { safeHaptics } from "../../../utils/haptics";

/** Haptic taps for the report screens, built on the app's existing Vibration-based helper. */
export const tapLight = () => safeHaptics.selection();
export const tapMedium = () => safeHaptics.lightImpact();
export const tapSelect = () => safeHaptics.selection();
