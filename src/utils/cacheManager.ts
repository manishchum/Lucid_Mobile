import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { appStorage } from "./appStorage";
import { logger } from "./UnifiedLogger";
import { offlineQueue } from "./offlineQueue";
import { clearInFlightRequests, JWT_TOKEN_KEY } from "../api/users/Request";
import { clearHooksMemoryCaches } from "../api/users/hooksCache";
import { getMobileDeviceId, setCachedDeviceId } from "./deviceId";
import { HAS_LOGGED_IN_KEY, HAS_SEEN_WELCOME_KEY } from "../constants/theme";

/**
 * Purges and invalidates ALL mobile local caches when a user signs out:
 * 1. Cancels/clears pending in-flight HTTP request deduplication promises
 * 2. Clears in-memory module metadata and auth module caches
 * 3. Purges offline mutation queue to prevent request/token replay
 * 4. Deletes secure auth JWT from SecureStore
 * 5. Clears all MMKV key-value stores, memory fallback maps, and AsyncStorage completely
 */
export async function purgeAllMobileLocalCache(): Promise<void> {
  logger.info("[CacheManager] 🧹 Starting comprehensive local cache purge on sign out...");

  // 1. Invalidate pending in-flight request deduplication promises
  try {
    clearInFlightRequests();
  } catch (err) {
    logger.warn("[CacheManager] Error clearing in-flight requests:", err);
  }

  // 2. Clear in-memory hook caches
  try {
    clearHooksMemoryCaches();
  } catch (err) {
    logger.warn("[CacheManager] Error clearing hook memory caches:", err);
  }

  // 3. Purge offline mutation queue to prevent token replay
  try {
    await offlineQueue.purgeQueue();
  } catch (err) {
    logger.warn("[CacheManager] Error purging offline queue:", err);
  }

  // 4. Purge SecureStore JWT token
  try {
    await SecureStore.deleteItemAsync(JWT_TOKEN_KEY).catch(() => {});
    logger.debug("[CacheManager] SecureStore JWT purged.");
  } catch (err) {
    logger.warn("[CacheManager] Error deleting JWT from SecureStore:", err);
  }

  // 5. Purge persistent storage (MMKV + memory map + AsyncStorage completely)
  // Preserve persistent device UUID and per-user onboarding completion flags across logins.
  let preservedDeviceId: string | null = null;
  let preservedOnboardingUsers: string | null = null;
  let preservedNotifSkippedUsers: string | null = null;
  let preservedHasSeenWelcome: string | null = null;
  let preservedHasLoggedIn: string | null = null;
  try {
    preservedDeviceId = await getMobileDeviceId();
    preservedOnboardingUsers =
      appStorage.getString("@onboarding_completed_users") ??
      (await AsyncStorage.getItem("@onboarding_completed_users"));
    preservedNotifSkippedUsers =
      appStorage.getString("@notifications_skipped_users") ??
      (await AsyncStorage.getItem("@notifications_skipped_users"));
    preservedHasSeenWelcome = await AsyncStorage.getItem(HAS_SEEN_WELCOME_KEY);
    preservedHasLoggedIn = await AsyncStorage.getItem(HAS_LOGGED_IN_KEY);
  } catch {}

  try {
    await appStorage.clearAll();
    logger.info("[CacheManager] ✅ appStorage (MMKV + Memory) and AsyncStorage completely purged.");
  } catch (err) {
    logger.error("[CacheManager] Error purging persistent appStorage:", err);
    // Fallback: try raw AsyncStorage.clear()
    try {
      await AsyncStorage.clear();
    } catch (fallbackErr) {
      logger.error("[CacheManager] Fallback AsyncStorage.clear() also failed:", fallbackErr);
    }
  }

  if (preservedDeviceId) {
    setCachedDeviceId(preservedDeviceId);
  }
  if (preservedOnboardingUsers) {
    appStorage.setString("@onboarding_completed_users", preservedOnboardingUsers);
    AsyncStorage.setItem("@onboarding_completed_users", preservedOnboardingUsers).catch(() => {});
  }
  if (preservedNotifSkippedUsers) {
    appStorage.setString("@notifications_skipped_users", preservedNotifSkippedUsers);
    AsyncStorage.setItem("@notifications_skipped_users", preservedNotifSkippedUsers).catch(() => {});
  }
  if (preservedHasSeenWelcome) {
    AsyncStorage.setItem(HAS_SEEN_WELCOME_KEY, preservedHasSeenWelcome).catch(() => {});
  }
  if (preservedHasLoggedIn) {
    AsyncStorage.setItem(HAS_LOGGED_IN_KEY, preservedHasLoggedIn).catch(() => {});
  }

  logger.info("[CacheManager] 🎉 Complete mobile local cache purge completed successfully.");
}
