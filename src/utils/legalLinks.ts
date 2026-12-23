import { Alert, Linking } from "react-native";

/**
 * Update this constant with your organization's live Privacy Policy URL.
 */
export const PRIVACY_POLICY_URL = "https://lucid.workfloww.ai/privacy-policy";

export async function openPrivacyPolicy(
  url: string = PRIVACY_POLICY_URL,
): Promise<void> {
  try {
    const canOpen = await Linking.canOpenURL(url);
    if (!canOpen) {
      Alert.alert(
        "Unable to Open Link",
        `Please visit our Privacy Policy at:\n${url}`,
      );
      return;
    }
    await Linking.openURL(url);
  } catch (err) {
    console.error("[legalLinks] Failed to open privacy policy:", err);
    Alert.alert(
      "Unable to Open Link",
      `Please visit our Privacy Policy at:\n${url}`,
    );
  }
}
