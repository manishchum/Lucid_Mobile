import { Alert, Platform, Share } from "react-native";
import { createShareLink } from "../api/content-library/Request";
import { CreateShareLinkPayload } from "../api/content-library/Dto";

/**
 * Creates (or reuses) a never-expiring share link and opens the native share sheet
 * (which also offers "Copy"). The link needs login and only opens for people allowed
 * by company + function, so it is safe to send to anyone.
 */
export async function shareContentLink(
  payload: CreateShareLinkPayload,
  companyId?: string | null,
): Promise<void> {
  try {
    const res = await createShareLink(payload, companyId);
    const url = res.data?.url;
    if (!url) throw new Error("No link returned");
    // iOS shows `url` natively (passing both pastes the link twice in Messages);
    // Android only reads `message`.
    await Share.share(Platform.OS === "ios" ? { url } : { message: url });
  } catch (err: any) {
    if (err?.message === "User did not share") return;
    Alert.alert("Couldn't create share link", "Please try again.");
  }
}

/**
 * Creates (or reuses) the share link and copies it to the clipboard.
 * Returns true when copied. Falls back to the native share sheet (which has "Copy")
 * if the clipboard module isn't available in this build.
 */
export async function copyContentLink(
  payload: CreateShareLinkPayload,
  companyId?: string | null,
): Promise<boolean> {
  try {
    const res = await createShareLink(payload, companyId);
    const url = res.data?.url;
    if (!url) throw new Error("No link returned");
    let Clipboard: any = null;
    try {
      Clipboard = require("expo-clipboard");
    } catch {
      Clipboard = null;
    }
    if (Clipboard?.setStringAsync) {
      await Clipboard.setStringAsync(url);
      return true;
    }
    await Share.share(Platform.OS === "ios" ? { url } : { message: url });
    return false;
  } catch (err: any) {
    if (err?.message === "User did not share") return false;
    Alert.alert("Couldn't create share link", "Please try again.");
    return false;
  }
}
