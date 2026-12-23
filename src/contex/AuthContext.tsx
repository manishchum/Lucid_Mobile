import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
} from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import NetInfo from "@react-native-community/netinfo";
import { AppState, AppStateStatus } from "react-native";
import {
  ApiError,
  AuthMeResponse,
  WS_BASE_URL,
  clearInFlightRequests,
  getAuthMe,
  getFirebaseToken,
  refreshFirebaseToken,
  sendOtpApi,
  verifyOtpApi,
} from "../api/users/Request";
import { onSessionInvalid, SessionInvalidReason } from "../api/sessionEvents";
import {
  CountryItem,
  DEFAULT_COUNTRY,
  getCountryByCode,
  parseE164Phone,
  sanitizeLocalPhoneInput,
  toE164Phone,
} from "../utils/countries";
import { getMobileDeviceId } from "../utils/deviceId";
import { isSystemPromptActive } from "../utils/systemPromptGuard";
import { logger } from "../utils/UnifiedLogger";
import { maskPhone } from "../utils/sanitizer";
import { offlineQueue } from "../utils/offlineQueue";
import { appStorage } from "../utils/appStorage";
import { purgeAllMobileLocalCache } from "../utils/cacheManager";
import { homePerfMeter } from "../utils/homePerformanceMeter";
import {
  getAuth,
  onAuthStateChanged,
  signInWithCustomToken,
  signOut,
} from "@react-native-firebase/auth";

export interface CachedUser {
  userId: string;
  firebaseUid: string; // firebase_uid from users table (optional on /auth/me payload)
  name: string;
  email: string;
  phone: string;
  companyId: string;
  function_id: string | null;
  sub_function_id: string | null;
  managerId: string | null;
  isActive: boolean;
}

export interface VerifyOtpResult {
  success: boolean;
  message?: string;
  remainingAttempts?: number;
  isInvalidated?: boolean;
}

export interface SendOtpResult {
  success: boolean;
  status?: number;
  message?: string;
  retryAfter?: number;
  details?: string;
}

export type ForcedLogoutReason =
  | "user_deactivated"
  | "company_deactivated"
  | "session_terminated"
  | "session_expired"
  | null;

export type SessionStatus = "unknown" | "verified" | "offline_grace";

interface AuthContextType {
  user: any;
  isInitializing: boolean;
  isLoggedIn: boolean;
  phoneNumber: string;
  selectedCountry: CountryItem;
  setSelectedCountry: (country: CountryItem) => void;
  otpStep: boolean;
  setOtpStep: (step: boolean) => void;
  cachedUser: CachedUser | null;
  authMeData: AuthMeResponse | null;
  sessionStatus: SessionStatus;
  forcedLogoutReason: ForcedLogoutReason;
  hasCompletedOnboarding: boolean;
  notificationsSkipped: boolean;
  completeOnboarding: (options?: { notificationsSkipped?: boolean }) => Promise<void>;
  clearNotificationsSkipped: () => Promise<void>;
  clearForcedLogoutReason: () => void;
  setPhoneNumber: (phone: string) => void;
  sendOTP: (
    phoneOverride?: string,
    countryOverride?: CountryItem,
  ) => Promise<SendOtpResult>;
  verifyOTP: (
    otp: string,
    phoneOverride?: string,
    countryOverride?: CountryItem,
  ) => Promise<VerifyOtpResult>;
  revalidateSession: (options?: {
    force?: boolean;
    isColdStart?: boolean;
  }) => Promise<boolean>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);
const CACHED_USER_KEY = "@auth_cached_user";
const PHONE_NUMBER_KEY = "@auth_phone_number";
const COUNTRY_CODE_KEY = "@auth_country_code";
const ONBOARDING_COMPLETED_USERS_KEY = "@onboarding_completed_users";
const NOTIFICATIONS_SKIPPED_USERS_KEY = "@notifications_skipped_users";

function readUserFlagMap(key: string): Record<string, boolean> {
  return appStorage.getObject<Record<string, boolean>>(key) ?? {};
}

async function readUserFlagMapAsync(key: string): Promise<Record<string, boolean>> {
  const syncMap = appStorage.getObject<Record<string, boolean>>(key);
  if (syncMap) return syncMap;
  try {
    const raw = await AsyncStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, boolean>;
      appStorage.setObject(key, parsed);
      return parsed;
    }
  } catch {}
  return {};
}

async function writeUserFlag(key: string, userId: string, value: boolean): Promise<void> {
  const map = await readUserFlagMapAsync(key);
  if (value) {
    map[userId] = true;
  } else {
    delete map[userId];
  }
  appStorage.setObject(key, map);
  await AsyncStorage.setItem(key, JSON.stringify(map)).catch(() => {});
}

function mapEmployeeDataToCachedUser(
  emp: any,
  fallbackFirebaseUid: string = "",
): CachedUser {
  return {
    userId: String(emp.user_id || ""),
    firebaseUid: String(emp.firebase_uid || fallbackFirebaseUid || ""),
    name: String(emp.name || ""),
    email: String(emp.email || ""),
    phone: String(emp.phone || ""),
    companyId: String(emp.company_id || ""),
    function_id: emp.function_id ?? null,
    sub_function_id: emp.sub_function_id ?? null,
    managerId: emp.manager_id ?? null,
    isActive: emp.is_active !== false,
  };
}

function isConnectivityError(err: unknown): boolean {
  if (err instanceof ApiError) {
    return (
      err.code === "NETWORK_ERROR" ||
      err.code === "TIMEOUT" ||
      err.status === 0 ||
      err.status === 408 ||
      err.status >= 500
    );
  }
  return true;
}

function mapApiErrorToForcedReason(
  err: ApiError,
): Exclude<ForcedLogoutReason, null> | null {
  if (err.code === "SESSION_TERMINATED") return "session_terminated";
  if (err.code === "SESSION_EXPIRED") return "session_expired";
  if (err.code === "COMPANY_DEACTIVATED") return "company_deactivated";
  if (err.code === "ACCOUNT_DEACTIVATED" || err.status === 404) {
    return "user_deactivated";
  }

  if (err.status === 401) {
    const msg = err.message.toLowerCase();
    if (msg.includes("session_replaced") || msg.includes("another device")) {
      return "session_terminated";
    }
    return "session_expired";
  }

  if (err.status === 403) {
    const msg = err.message.toLowerCase();
    if (msg.includes("company") || msg.includes("organization")) {
      return "company_deactivated";
    }
    return "user_deactivated";
  }

  return null;
}

function getFriendlyVerifyOtpErrorMessage(error: any): string {
  const code = typeof error?.code === "string" ? error.code : "";
  const rawMsg = typeof error?.message === "string" ? error.message : "";

  if (code.startsWith("auth/") || rawMsg.startsWith("[auth/")) {
    switch (code) {
      case "auth/network-request-failed":
        return "Network error. Please check your internet connection and try again.";
      case "auth/too-many-requests":
        return "Too many sign-in attempts. Please wait a moment and try again.";
      case "auth/user-disabled":
        return "This account has been disabled. Please contact support.";
      case "auth/invalid-custom-token":
      case "auth/custom-token-mismatch":
        return "Unable to complete sign-in. Please request a new OTP and try again.";
      default:
        return "We couldn't sign you in right now. Please try again in a moment.";
    }
  }

  if (error instanceof ApiError && rawMsg) {
    return rawMsg;
  }

  const lower = rawMsg.toLowerCase();
  if (
    lower.includes("network request failed") ||
    lower.includes("failed to fetch") ||
    lower.includes("timed out") ||
    lower.includes("aborted")
  ) {
    return "Network error. Please check your connection and try again.";
  }

  return "Something went wrong while verifying your code. Please try again.";
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const initialCountry = getCountryByCode(
    appStorage.getString(COUNTRY_CODE_KEY),
  );
  const [selectedCountry, setSelectedCountryState] =
    useState<CountryItem>(initialCountry);
  const [user, setUser] = useState<any>(null);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [isInitializing, setIsInitializing] = useState(true);
  const [phoneNumber, setPhoneNumberState] = useState<string>("");
  const [otpStep, setOtpStep] = useState(false);
  const [cachedUser, setCachedUserState] = useState<CachedUser | null>(() =>
    appStorage.getObject<CachedUser>(CACHED_USER_KEY),
  );
  const [authMeData, setAuthMeData] = useState<AuthMeResponse | null>(null);
  const [sessionStatus, setSessionStatus] = useState<SessionStatus>("unknown");
  const [forcedLogoutReason, setForcedLogoutReason] =
    useState<ForcedLogoutReason>(null);
  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState<boolean>(() => {
    const initialUid = cachedUser?.userId;
    if (!initialUid) return false;
    return Boolean(readUserFlagMap(ONBOARDING_COMPLETED_USERS_KEY)[initialUid]);
  });
  const [notificationsSkipped, setNotificationsSkipped] = useState<boolean>(() => {
    const initialUid = cachedUser?.userId;
    if (!initialUid) return false;
    return Boolean(readUserFlagMap(NOTIFICATIONS_SKIPPED_USERS_KEY)[initialUid]);
  });

  const ACCOUNT_STATUS_CHECK_INTERVAL_MS = 15 * 60 * 1000;
  const lastCheckedAtRef = useRef<number>(0);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState as AppStateStatus);
  const selectedCountryRef = useRef<CountryItem>(initialCountry);
  const cachedUserRef = useRef<CachedUser | null>(cachedUser);
  const isLoggedInRef = useRef<boolean>(false);
  const sessionStatusRef = useRef<SessionStatus>("unknown");
  const isSigningInRef = useRef<boolean>(false);
  const isUserInitiatedLogoutRef = useRef<boolean>(false);
  const isHandlingForcedLogoutRef = useRef<boolean>(false);
  const revalidateInFlightRef = useRef<Promise<boolean> | null>(null);
  const forcedLogoutReasonRef = useRef<ForcedLogoutReason>(null);
  const authWsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    selectedCountryRef.current = selectedCountry;
  }, [selectedCountry]);

  useEffect(() => {
    cachedUserRef.current = cachedUser;
  }, [cachedUser]);

  useEffect(() => {
    isLoggedInRef.current = isLoggedIn;
  }, [isLoggedIn]);

  useEffect(() => {
    sessionStatusRef.current = sessionStatus;
  }, [sessionStatus]);

  const setSelectedCountry = useCallback((country: CountryItem) => {
    selectedCountryRef.current = country;
    setSelectedCountryState(country);
    appStorage.setString(COUNTRY_CODE_KEY, country.code);
    AsyncStorage.setItem(COUNTRY_CODE_KEY, country.code).catch(() => {});

    setPhoneNumberState((prev) => {
      return sanitizeLocalPhoneInput(prev, country);
    });
  }, []);

  const setPhoneNumber = useCallback((phone: string) => {
    const clean = sanitizeLocalPhoneInput(phone, selectedCountryRef.current);
    setPhoneNumberState(clean);
  }, []);

  const persistCachedUser = useCallback(
    async (nextUser: CachedUser, countryOverride?: CountryItem) => {
      cachedUserRef.current = nextUser;
      setCachedUserState(nextUser);
      appStorage.setObject(CACHED_USER_KEY, nextUser);

      if (nextUser.userId) {
        const [onboardingMap, skippedMap] = await Promise.all([
          readUserFlagMapAsync(ONBOARDING_COMPLETED_USERS_KEY),
          readUserFlagMapAsync(NOTIFICATIONS_SKIPPED_USERS_KEY),
        ]);
        setHasCompletedOnboarding(Boolean(onboardingMap[nextUser.userId]));
        setNotificationsSkipped(Boolean(skippedMap[nextUser.userId]));
      }

      if (nextUser.phone) {
        const parsed = parseE164Phone(
          nextUser.phone,
          countryOverride ?? selectedCountryRef.current,
        );
        if (parsed.localNumber) {
          setPhoneNumberState(parsed.localNumber);
        }
        if (parsed.country) {
          selectedCountryRef.current = parsed.country;
          setSelectedCountryState(parsed.country);
          appStorage.setString(COUNTRY_CODE_KEY, parsed.country.code);
          AsyncStorage.setItem(COUNTRY_CODE_KEY, parsed.country.code).catch(
            () => {},
          );
        }
      }

      try {
        await AsyncStorage.setItem(CACHED_USER_KEY, JSON.stringify(nextUser));
      } catch (storageError) {
        logger.error(
          "[Auth] Error saving cachedUser to AsyncStorage:",
          storageError,
        );
      }
    },
    [],
  );

  const performLogoutInternal = useCallback(async () => {
    if (authWsRef.current) {
      try {
        authWsRef.current.close();
      } catch {}
      authWsRef.current = null;
    }

    // Flip auth state and clear in-flight requests BEFORE Firebase signOut()
    // so unmounting screens / straggler 401s don't trigger a false "Session Expired" modal.
    cachedUserRef.current = null;
    isLoggedInRef.current = false;
    sessionStatusRef.current = "unknown";
    setCachedUserState(null);
    setAuthMeData(null);
    setSessionStatus("unknown");
    setIsLoggedIn(false);
    setHasCompletedOnboarding(false);
    setNotificationsSkipped(false);
    setPhoneNumberState("");
    setOtpStep(false);
    appStorage.removeItem(PHONE_NUMBER_KEY);
    AsyncStorage.removeItem(PHONE_NUMBER_KEY).catch(() => {});

    clearInFlightRequests();

    try {
      await signOut(getAuth()).catch((err) => {
        logger.warn("[Auth] Firebase signOut warning:", err);
      });
    } catch {}

    await purgeAllMobileLocalCache();
  }, []);

  const logout = useCallback(async () => {
    isUserInitiatedLogoutRef.current = true;
    forcedLogoutReasonRef.current = null;
    setForcedLogoutReason(null);
    try {
      logger.info("[Auth] Logging out from Firebase and purging local caches...");
      await performLogoutInternal();
      logger.info("[Auth] All mobile local caches purged successfully on sign out.");
    } catch (error) {
      logger.error("[Auth] Logout Error:", error);
    }
  }, [performLogoutInternal]);

  const handleForcedInvalidation = useCallback(
    async (reason: Exclude<ForcedLogoutReason, null>) => {
      if (isHandlingForcedLogoutRef.current) return;
      isHandlingForcedLogoutRef.current = true;
      try {
        logger.warn(`[Auth] Forced session invalidation: ${reason}`);
        forcedLogoutReasonRef.current = reason;
        setForcedLogoutReason(reason);
        await performLogoutInternal();
      } finally {
        isHandlingForcedLogoutRef.current = false;
      }
    },
    [performLogoutInternal],
  );

  const clearForcedLogoutReason = useCallback(() => {
    forcedLogoutReasonRef.current = null;
    setForcedLogoutReason(null);
  }, []);

  const completeOnboarding = useCallback(
    async (options?: { notificationsSkipped?: boolean }) => {
      const uid = cachedUserRef.current?.userId;
      setHasCompletedOnboarding(true);
      const skipped = Boolean(options?.notificationsSkipped);
      setNotificationsSkipped(skipped);
      if (uid) {
        await Promise.all([
          writeUserFlag(ONBOARDING_COMPLETED_USERS_KEY, uid, true),
          writeUserFlag(NOTIFICATIONS_SKIPPED_USERS_KEY, uid, skipped),
        ]);
      }
    },
    [],
  );

  const clearNotificationsSkipped = useCallback(async () => {
    const uid = cachedUserRef.current?.userId;
    setNotificationsSkipped(false);
    if (uid) {
      await writeUserFlag(NOTIFICATIONS_SKIPPED_USERS_KEY, uid, false);
    }
  }, []);

  const hydrateFromAuthMe = useCallback(
    async (me: AuthMeResponse, firebaseUid?: string) => {
      setAuthMeData(me);
      if (me.employeeData) {
        const mappedUser = mapEmployeeDataToCachedUser(
          me.employeeData,
          firebaseUid,
        );
        await persistCachedUser(mappedUser);
      }
      const activeComp = me.tenant?.activeCompany;
      if (activeComp?.company_id) {
        const existingComp =
          appStorage.getObject<any>(`@company_${activeComp.company_id}`) || {};
        appStorage.setObject(`@company_${activeComp.company_id}`, {
          ...existingComp,
          ...activeComp,
          learning_style:
            activeComp.learning_style_enabled ??
            (activeComp as any).learning_style ??
            existingComp.learning_style ??
            null,
        });
      }
      isUserInitiatedLogoutRef.current = false;
      sessionStatusRef.current = "verified";
      setSessionStatus("verified");
      isLoggedInRef.current = true;
      setIsLoggedIn(true);
    },
    [persistCachedUser],
  );

  const revalidateSession = useCallback(
    async (options?: { force?: boolean; isColdStart?: boolean }): Promise<boolean> => {
      const force = Boolean(options?.force);
      const isColdStart = Boolean(options?.isColdStart);

      if (revalidateInFlightRef.current) {
        return revalidateInFlightRef.current;
      }

      const now = Date.now();
      if (
        !force &&
        !isColdStart &&
        sessionStatusRef.current === "verified" &&
        now - lastCheckedAtRef.current < ACCOUNT_STATUS_CHECK_INTERVAL_MS
      ) {
        return true;
      }

      const runValidation = async (): Promise<boolean> => {
        if (isUserInitiatedLogoutRef.current) {
          return false;
        }
        const currentFbUser = getAuth().currentUser;
        if (!currentFbUser) {
          return false;
        }

        await getMobileDeviceId();
        lastCheckedAtRef.current = Date.now();

        try {
          const me = await getAuthMe({
            timeoutMs: isColdStart ? 10_000 : 12_000,
            retries: 0,
            suppressSessionInvalidEvent: true,
          });
          await hydrateFromAuthMe(me, currentFbUser.uid);
          return true;
        } catch (err: any) {
          if (err instanceof ApiError) {
            const terminalReason = mapApiErrorToForcedReason(err);
            if (terminalReason) {
              await handleForcedInvalidation(terminalReason);
              return false;
            }
          }

          if (isConnectivityError(err)) {
            if (isColdStart) {
              if (cachedUserRef.current && cachedUserRef.current.isActive !== false) {
                logger.warn(
                  "[Auth] Cold start offline/unreachable with cachedUser — entering offline_grace.",
                );
                sessionStatusRef.current = "offline_grace";
                setSessionStatus("offline_grace");
                isLoggedInRef.current = true;
                setIsLoggedIn(true);
                return false;
              }

              logger.warn(
                "[Auth] Cold start offline with no cached user — showing login screen.",
              );
              sessionStatusRef.current = "unknown";
              setSessionStatus("unknown");
              isLoggedInRef.current = false;
              setIsLoggedIn(false);
              return false;
            }

            logger.warn(
              "[Auth] Session revalidation unreachable — holding in offline_grace until reconnect.",
            );
            sessionStatusRef.current = "offline_grace";
            setSessionStatus("offline_grace");
            return false;
          }

          logger.warn("[Auth] Unexpected revalidation error:", err);
          return false;
        }
      };

      const promise = runValidation().finally(() => {
        if (revalidateInFlightRef.current === promise) {
          revalidateInFlightRef.current = null;
        }
      });
      revalidateInFlightRef.current = promise;
      return promise;
    },
    [hydrateFromAuthMe, handleForcedInvalidation],
  );

  // Register mandatory pre-replay validation on reconnect before offlineQueue replays
  useEffect(() => {
    offlineQueue.setPreReplayValidator(async () => {
      if (!getAuth().currentUser) return false;
      return revalidateSession({ force: true });
    });
    return () => {
      offlineQueue.setPreReplayValidator(null);
    };
  }, [revalidateSession]);

  // Boot: restore AsyncStorage fallback cache + subscribe to Firebase Auth state
  useEffect(() => {
    homePerfMeter.markAuthStart();
    let mounted = true;

    const restoreCachedData = async () => {
      try {
        const [storedUserJson, storedCountryCode] = await Promise.all([
          AsyncStorage.getItem(CACHED_USER_KEY),
          AsyncStorage.getItem(COUNTRY_CODE_KEY),
        ]);

        // Clean up any stale unauthenticated phone number persisted by previous app versions
        appStorage.removeItem(PHONE_NUMBER_KEY);
        AsyncStorage.removeItem(PHONE_NUMBER_KEY).catch(() => {});

        if (!mounted) return;

        let resolvedCountry = getCountryByCode(
          storedCountryCode || appStorage.getString(COUNTRY_CODE_KEY),
        );

        if (storedUserJson) {
          try {
            const parsedUser: CachedUser = JSON.parse(storedUserJson);
            cachedUserRef.current = parsedUser;
            setCachedUserState(parsedUser);
            appStorage.setObject(CACHED_USER_KEY, parsedUser);
            if (parsedUser.userId) {
              const [onboardingMap, skippedMap] = await Promise.all([
                readUserFlagMapAsync(ONBOARDING_COMPLETED_USERS_KEY),
                readUserFlagMapAsync(NOTIFICATIONS_SKIPPED_USERS_KEY),
              ]);
              if (mounted) {
                setHasCompletedOnboarding(Boolean(onboardingMap[parsedUser.userId]));
                setNotificationsSkipped(Boolean(skippedMap[parsedUser.userId]));
              }
            }
            if (parsedUser.phone) {
              const parsedPhone = parseE164Phone(
                parsedUser.phone,
                resolvedCountry,
              );
              resolvedCountry = parsedPhone.country;
            }
            logger.info(
              "[Auth] Restored cachedUser from AsyncStorage:",
              parsedUser.userId,
            );
          } catch (e) {
            logger.error("[Auth] Error parsing cachedUser:", e);
          }
        }

        selectedCountryRef.current = resolvedCountry;
        setSelectedCountryState(resolvedCountry);
        appStorage.setString(COUNTRY_CODE_KEY, resolvedCountry.code);
      } catch (err) {
        logger.error("[Auth] Error restoring cached auth data:", err);
      }
    };

    const restorePromise = restoreCachedData();
    const deviceIdPromise = getMobileDeviceId();

    const unsubscribe = onAuthStateChanged(getAuth(), async (fbUser) => {
      await Promise.all([restorePromise, deviceIdPromise]);
      if (!mounted) return;

      setUser(fbUser);

      if (!fbUser) {
        sessionStatusRef.current = "unknown";
        setSessionStatus("unknown");
        isLoggedInRef.current = false;
        setIsLoggedIn(false);
        setAuthMeData(null);
        setIsInitializing(false);
        homePerfMeter.markAuthReady();
        logger.info("[Auth] Native Firebase session is inactive");
        return;
      }

      if (isSigningInRef.current) {
        logger.debug(
          "[Auth] Firebase auth change during active OTP sign-in — awaiting verifyOTP bootstrap.",
        );
        return;
      }

      logger.info(
        "[Auth] Cold-start Firebase session detected — validating via /api/auth/me:",
        fbUser.uid,
      );
      await revalidateSession({ force: true, isColdStart: true });
      if (!mounted) return;

      setIsInitializing(false);
      homePerfMeter.markAuthReady();
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [revalidateSession]);

  const sendOTP = async (
    phoneOverride?: string,
    countryOverride?: CountryItem,
  ): Promise<SendOtpResult> => {
    try {
      const activeCountry = countryOverride ?? selectedCountryRef.current;
      const raw =
        phoneOverride && typeof phoneOverride === "string" && phoneOverride.trim()
          ? phoneOverride.trim()
          : phoneNumber;

      const cleanLocal = raw.startsWith("+")
        ? parseE164Phone(raw, activeCountry).localNumber
        : sanitizeLocalPhoneInput(raw, activeCountry);

      if (cleanLocal) {
        setPhoneNumberState(cleanLocal);
      }

      const phone = raw.startsWith("+")
        ? toE164Phone(raw, activeCountry)
        : toE164Phone(cleanLocal || raw, activeCountry);

      logger.info("[Auth] Sending OTP via backend API to:", maskPhone(phone));
      const res = await sendOtpApi(phone);
      if (res.success) {
        setOtpStep(true);
        return { success: true, retryAfter: res.retry_after };
      }
      return { success: false, message: res.message || "Failed to send OTP." };
    } catch (error: any) {
      logger.error("[Auth] OTP Send Error:", error);
      const detailInfo = [
        error?.name ? `Type: ${error.name}` : null,
        error?.cause ? `Cause: ${JSON.stringify(error.cause)}` : null,
        `Target: ${process.env.EXPO_PUBLIC_API_URL || "https://api.workfloww.ai"}/api/auth/send-otp`,
      ]
        .filter(Boolean)
        .join(" | ");

      return {
        success: false,
        status: error?.status,
        retryAfter: error?.retryAfter,
        message: error?.message || "Failed to send OTP.",
        details: detailInfo,
      };
    }
  };

  const verifyOTP = async (
    otp: string,
    phoneOverride?: string,
    countryOverride?: CountryItem,
  ): Promise<VerifyOtpResult> => {
    try {
      const activeCountry = countryOverride ?? selectedCountryRef.current;
      const raw =
        phoneOverride && typeof phoneOverride === "string" && phoneOverride.trim()
          ? phoneOverride.trim()
          : phoneNumber;

      const cleanLocal = raw.startsWith("+")
        ? parseE164Phone(raw, activeCountry).localNumber
        : sanitizeLocalPhoneInput(raw, activeCountry);
      const phone = raw.startsWith("+")
        ? toE164Phone(raw, activeCountry)
        : toE164Phone(cleanLocal || raw, activeCountry);

      logger.info("[Auth] Verifying OTP via backend API for:", maskPhone(phone));
      isUserInitiatedLogoutRef.current = false;
      const res = await verifyOtpApi(phone, otp);
      if (res.success && res.token) {
        isSigningInRef.current = true;
        try {
          logger.info("[Auth] Signing in with Firebase custom token...");
          let credential: Awaited<ReturnType<typeof signInWithCustomToken>>;
          try {
            credential = await signInWithCustomToken(getAuth(), res.token);
            setUser(credential.user);
          } catch (firebaseErr: any) {
            let tokenClaims: Record<string, unknown> | undefined;
            try {
              const payloadB64 = res.token.split(".")[1];
              if (payloadB64 && typeof atob === "function") {
                const normalized = payloadB64.replace(/-/g, "+").replace(/_/g, "/");
                const parsed = JSON.parse(atob(normalized));
                tokenClaims = {
                  iss: parsed.iss,
                  aud: parsed.aud,
                  sub: parsed.sub,
                  uid: parsed.uid,
                  iat: parsed.iat,
                  exp: parsed.exp,
                };
              }
            } catch {
              // ignore JWT decode failures
            }

            const appOpts = getAuth()?.app?.options;
            logger.error(
              "[Auth] signInWithCustomToken failed:\n" +
                JSON.stringify(
                  {
                    code: firebaseErr?.code,
                    message: firebaseErr?.message,
                    nativeErrorCode: firebaseErr?.nativeErrorCode,
                    nativeErrorMessage: firebaseErr?.nativeErrorMessage,
                    userInfo: firebaseErr?.userInfo,
                    firebaseApp: appOpts
                      ? {
                          projectId: appOpts.projectId,
                          appId: appOpts.appId,
                          apiKeySuffix: appOpts.apiKey
                            ? `...${String(appOpts.apiKey).slice(-6)}`
                            : undefined,
                        }
                      : undefined,
                    tokenClaims,
                  },
                  null,
                  2,
                ),
            );
            throw firebaseErr;
          }

          if (cleanLocal) {
            setPhoneNumberState(cleanLocal);
          }

          clearForcedLogoutReason();

          // Single authoritative bootstrap via GET /api/auth/me
          try {
            const me = await getAuthMe({
              timeoutMs: 12_000,
              retries: 0,
              suppressSessionInvalidEvent: true,
            });
            await hydrateFromAuthMe(me, credential.user.uid);
          } catch (meErr: any) {
            if (meErr instanceof ApiError) {
              const terminalReason = mapApiErrorToForcedReason(meErr);
              if (terminalReason) {
                await performLogoutInternal();
                return {
                  success: false,
                  message:
                    meErr.message ||
                    "Your account or session is no longer valid.",
                };
              }
            }

            // Transient network hiccup immediately after verify-otp: fall back to verify-otp payload
            if (res.user) {
              const fallbackUser = mapEmployeeDataToCachedUser(
                res.user,
                credential.user.uid,
              );
              await persistCachedUser(fallbackUser, activeCountry);
              if (res.company && res.user?.company_id) {
                appStorage.setObject(
                  `@company_${res.user.company_id}`,
                  res.company,
                );
              }
              sessionStatusRef.current = "offline_grace";
              setSessionStatus("offline_grace");
              isLoggedInRef.current = true;
              setIsLoggedIn(true);
            } else {
              throw meErr;
            }
          }

          setOtpStep(false);
          setIsInitializing(false);
          homePerfMeter.markAuthReady();
          return { success: true };
        } finally {
          isSigningInRef.current = false;
        }
      }
      return { success: false, message: "Invalid OTP code. Please try again." };
    } catch (error: any) {
      logger.error("[Auth] OTP Verification Error:", error);
      const rawMsg: string = error?.message || "Invalid OTP code.";
      const isInvalidated =
        rawMsg.includes("invalidated") ||
        rawMsg.includes("Too many failed") ||
        rawMsg.includes("EXPIRED");
      let remainingAttempts: number | undefined;
      const match = rawMsg.match(/(\d+)\s*attempts?\s*remaining/i);
      if (match) {
        remainingAttempts = parseInt(match[1], 10);
      } else if (isInvalidated) {
        remainingAttempts = 0;
      }
      return {
        success: false,
        message: getFriendlyVerifyOtpErrorMessage(error),
        remainingAttempts,
        isInvalidated,
      };
    }
  };

  // Global 401/403/WS session invalidation bus listener
  useEffect(() => {
    const unsubscribe = onSessionInvalid((reason: SessionInvalidReason) => {
      if (!isLoggedInRef.current || isUserInitiatedLogoutRef.current) {
        logger.debug(
          "[Auth] Ignoring sessionEvents while logged out or signing out:",
          reason,
        );
        return;
      }
      logger.warn("[Auth] sessionEvents — received invalid session:", reason);
      const mapped: Exclude<ForcedLogoutReason, null> =
        reason === "COMPANY_DEACTIVATED"
          ? "company_deactivated"
          : reason === "SESSION_TERMINATED"
            ? "session_terminated"
            : reason === "SESSION_EXPIRED"
              ? "session_expired"
              : "user_deactivated";
      handleForcedInvalidation(mapped);
    });
    return unsubscribe;
  }, [handleForcedInvalidation]);

  // Foreground resume validation (immediate on background/inactive -> active),
  // offline-grace reconnect validation, and 15-min foreground health check (no inactivity timeout)
  useEffect(() => {
    if (!isLoggedIn || !cachedUser?.userId) return;

    const handleAppStateChange = (nextState: AppStateStatus) => {
      // A system permission dialog is not the user leaving the app: keep prevState as is.
      if (isSystemPromptActive()) return;
      const prevState = appStateRef.current;
      appStateRef.current = nextState;

      if (prevState !== "active" && nextState === "active") {
        logger.info(
          "[Auth] App returned to foreground — validating session via /api/auth/me",
        );
        revalidateSession({ force: true }).catch(() => {});
      }
    };

    const appStateSub = AppState.addEventListener("change", handleAppStateChange);

    const netInfoUnsub = NetInfo.addEventListener((state) => {
      if (
        state.isConnected &&
        state.isInternetReachable &&
        sessionStatusRef.current === "offline_grace"
      ) {
        logger.info(
          "[Auth] Network reconnected while in offline_grace — validating session via /api/auth/me",
        );
        revalidateSession({ force: true })
          .then((valid) => {
            if (valid) {
              offlineQueue.replayQueue().catch(() => {});
            }
          })
          .catch(() => {});
      }
    });

    const interval = setInterval(() => {
      if (AppState.currentState === "active") {
        revalidateSession({ force: false }).catch(() => {});
      }
    }, ACCOUNT_STATUS_CHECK_INTERVAL_MS);

    return () => {
      appStateSub.remove();
      netInfoUnsub();
      clearInterval(interval);
    };
  }, [isLoggedIn, cachedUser?.userId, revalidateSession]);

  // Dedicated foreground Auth WebSocket (`WS /api/auth/ws`) for instant active displacement
  useEffect(() => {
    if (!isLoggedIn || !cachedUser?.userId) {
      if (authWsRef.current) {
        try {
          authWsRef.current.close();
        } catch {}
        authWsRef.current = null;
      }
      return;
    }

    let active = true;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingInterval: ReturnType<typeof setInterval> | null = null;
    let retryDelay = 1500;
    let isForeground = AppState.currentState === "active";

    const cleanupTimers = () => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (pingInterval) {
        clearInterval(pingInterval);
        pingInterval = null;
      }
    };

    const closeSocket = () => {
      cleanupTimers();
      const old = authWsRef.current;
      authWsRef.current = null;
      if (old) {
        // Detach first: otherwise this deliberate close fires onclose, which schedules a
        // reconnect, which closes the new socket, which schedules a reconnect... forever.
        old.onopen = null;
        old.onmessage = null;
        old.onerror = null;
        old.onclose = null;
        try {
          old.close();
        } catch {}
      }
    };
    // Only the newest connect attempt may create a socket (an AppState "active" event can
    // overlap the initial connect while the tokens are being fetched).
    let connectSeq = 0;

    const connectAuthWS = async (forceRefreshToken = false) => {
      if (!active || !isForeground) return;
      const seq = ++connectSeq;
      try {
        const [deviceId, token] = await Promise.all([
          getMobileDeviceId(),
          forceRefreshToken ? refreshFirebaseToken() : getFirebaseToken(),
        ]);
        if (!active || !isForeground || !deviceId || !token || seq !== connectSeq) return;

        closeSocket();

        const wsUrl = `${WS_BASE_URL}/auth/ws?token=${encodeURIComponent(token)}&device_id=${encodeURIComponent(deviceId)}&platform=mobile`;
        logger.info("[AuthWS] Connecting to dedicated auth WebSocket...");
        const ws = new WebSocket(wsUrl);
        authWsRef.current = ws;

        ws.onopen = () => {
          logger.info("[AuthWS] Connected");
          retryDelay = 1500;
          pingInterval = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              try {
                ws.send(JSON.stringify({ type: "ping" }));
              } catch {}
            }
          }, 25_000);
        };

        ws.onmessage = async (event) => {
          try {
            const payload = JSON.parse(event.data);
            if (payload?.type === "pong") return;

            if (
              payload?.type === "force_logout" ||
              payload?.reason === "session_replaced"
            ) {
              const targetPlatform = String(payload?.platform || "").toLowerCase();
              const keepDeviceId = payload?.keep_device_id;
              const currentDeviceId = await getMobileDeviceId();
              if (
                targetPlatform === "mobile" &&
                Boolean(keepDeviceId) &&
                Boolean(currentDeviceId) &&
                keepDeviceId !== currentDeviceId
              ) {
                logger.warn(
                  "[AuthWS] Displaced by another mobile login — forcing logout",
                );
                closeSocket();
                handleForcedInvalidation("session_terminated");
              }
            }
          } catch {}
        };

        ws.onclose = (event) => {
          cleanupTimers();
          if (authWsRef.current === ws) {
            authWsRef.current = null;
          }
          if (!active) return;

          if (event?.code === 4001) {
            logger.warn("[AuthWS] Closed with 4001 (session displaced)");
            handleForcedInvalidation("session_terminated");
            return;
          }

          if (isForeground) {
            const shouldRefreshNext = event?.code === 1008;
            reconnectTimer = setTimeout(() => {
              retryDelay = Math.min(retryDelay * 2, 30_000);
              connectAuthWS(shouldRefreshNext);
            }, retryDelay);
          }
        };

        ws.onerror = () => {
          // Handled safely via onclose retry loop
        };
      } catch (err) {
        logger.warn("[AuthWS] Connection setup warning:", err);
      }
    };

    const sub = AppState.addEventListener("change", (nextState) => {
      if (isSystemPromptActive()) return;
      if (nextState === "active") {
        isForeground = true;
        if (!authWsRef.current || authWsRef.current.readyState !== WebSocket.OPEN) {
          connectAuthWS(false);
        }
      } else if (nextState === "background" || nextState === "inactive") {
        isForeground = false;
        closeSocket();
      }
    });

    if (isForeground) {
      connectAuthWS(false);
    }

    return () => {
      active = false;
      sub.remove();
      closeSocket();
    };
  }, [isLoggedIn, cachedUser?.userId, handleForcedInvalidation]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isInitializing,
        isLoggedIn,
        phoneNumber,
        selectedCountry,
        setSelectedCountry,
        otpStep,
        setOtpStep,
        cachedUser,
        authMeData,
        sessionStatus,
        forcedLogoutReason,
        hasCompletedOnboarding,
        notificationsSkipped,
        completeOnboarding,
        clearNotificationsSkipped,
        clearForcedLogoutReason,
        setPhoneNumber,
        sendOTP,
        verifyOTP,
        revalidateSession,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
