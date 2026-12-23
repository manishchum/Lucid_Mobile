import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
} from "react";
import {
  Alert,
  AppState,
  AppStateStatus,
  Animated,
  PermissionsAndroid,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
  getMessaging,
  hasPermission,
  requestPermission,
  registerDeviceForRemoteMessages,
  getToken,
  onMessage,
  onNotificationOpenedApp,
  getInitialNotification,
  AuthorizationStatus,
} from "@react-native-firebase/messaging";
import {
  apiFetch,
  API_BASE_URL,
  WS_BASE_URL,
  getFirebaseToken,
  refreshFirebaseToken,
} from "../api/client";
import { useAuth } from "./AuthContext";
import { eventBus } from "../utils/EventBus";
import { navigate } from "../navigations/NavigationService";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { APP_ROUTES, STACK_ROUTES } from "../navigations/Routes";
import { logger } from "../utils/UnifiedLogger";
import { maskToken } from "../utils/sanitizer";
import { useRealtimeSubscription } from "../hooks/useRealtimeSubscription";
import { FeedbackBottomSheet } from "../components/notifications/FeedbackBottomSheet";
import { emitSessionInvalid } from "../api/sessionEvents";
import { getMobileDeviceId } from "../utils/deviceId";
import { isSystemPromptActive } from "../utils/systemPromptGuard";

let isMessagingSupported = false;
try {
  const msg = getMessaging();
  if (msg) {
    isMessagingSupported = true;
  }
} catch (error) {
  logger.info(
    "[NotificationContext] Firebase Messaging is not installed natively on this project. Falling back to WebSocket-only notifications.",
  );
}

export interface Notification {
  id: string;
  user_id: string;
  title: string;
  message: string;
  type: string;
  read: boolean;
  created_at: string;
  metadata: any;
}

interface NotificationContextType {
  notifications: Notification[];
  unreadCount: number;
  isLoading: boolean;
  hasNotificationPermission: boolean;
  requestNotificationPermission: () => Promise<boolean>;
  fetchNotifications: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  handleSprintNotificationClick: (
    sprintId?: string,
    assignmentTitle?: string,
    notifType?: string,
    metadata?: any,
  ) => Promise<void>;
}

const NotificationContext = createContext<NotificationContextType | undefined>(
  undefined,
);

export const NotificationProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const { isLoggedIn, cachedUser, authMeData } = useAuth();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [hasNotificationPermission, setHasNotificationPermission] =
    useState(false);
  const [toast, setToast] = useState<{
    title: string;
    message: string;
    onPress?: () => void;
  } | null>(null);
  const [feedbackSheet, setFeedbackSheet] = useState<{
    visible: boolean;
    moduleId: string;
    moduleType: string;
    title: string;
  }>({ visible: false, moduleId: "", moduleType: "", title: "" });

  const wsRef = useRef<WebSocket | null>(null);

  const showToast = useCallback(
    (title: string, message: string, onPress?: () => void) => {
      setToast({ title, message, onPress });
    },
    [],
  );

  // Listen for direct module completion event to prompt CSAT feedback sheet
  useEffect(() => {
    const unsub = eventBus.on("open_feedback_sheet", (data: any) => {
      if (data?.moduleId) {
        setFeedbackSheet({
          visible: true,
          moduleId: String(data.moduleId),
          moduleType: String(data.moduleType || "quiz"),
          title: String(data.title || "Module Feedback"),
        });
      }
    });
    return () => {
      if (typeof unsub === "function") unsub();
      else if (unsub && typeof (unsub as any).unsubscribe === "function") (unsub as any).unsubscribe();
    };
  }, []);

  // Supabase Realtime subscription for notifications table
  useRealtimeSubscription<Notification>({
    table: "notifications",
    event: "INSERT",
    filter: cachedUser?.userId ? `user_id=eq.${cachedUser.userId}` : undefined,
    onPayload: (payload) => {
      const newNotif = payload.new as Notification;
      if (newNotif && newNotif.id && newNotif.title) {
        setNotifications((prev) => [newNotif, ...prev]);
        setUnreadCount((count) => count + 1);
        
        showToast(newNotif.title, newNotif.message || "", () => {
          const val =
            newNotif.metadata?.target_id ||
            newNotif.metadata?.sprint_id ||
            newNotif.metadata?.task_id ||
            newNotif.metadata?.module_id ||
            newNotif.metadata?.id;
          const titleVal =
            newNotif.metadata?.title ||
            newNotif.metadata?.assignment_title ||
            newNotif.metadata?.module_name ||
            newNotif.title;
          handleSprintNotificationClick(
            val ? String(val) : undefined,
            titleVal ? String(titleVal) : undefined,
            newNotif.type,
            newNotif.metadata,
          );
        });
        eventBus.emit("refresh_dashboard");
        eventBus.emit("refresh_tasks");
        eventBus.emit("refresh_roleplay");
      }
    },
  });

  /**
   * Unified Deep-Linking Navigator:
   * Maps explicit routing metadata (target_screen, target_id, initial_tab) or falls back
   * to notification types and payload keys to navigate precisely to sprints, tasks, roleplay, reports, or feedback sheet.
   */
  const handleSprintNotificationClick = useCallback(
    async (targetId?: string, assignmentTitle?: string, notifType?: string, meta?: any) => {
      try {
        const type = notifType ?? "";
        const targetScreen = meta?.target_screen || meta?.targetScreen;
        const moduleId = meta?.module_id || meta?.target_id || targetId;
        const moduleType = meta?.module_type || "quiz";
        const titleVal = assignmentTitle || meta?.title || meta?.module_name || "Notification";

        // 1. Explicit target screen contract
        if (targetScreen === "Feedback" || type === "POST_COMPLETION_FEEDBACK") {
          setFeedbackSheet({
            visible: true,
            moduleId: String(moduleId || ""),
            moduleType: String(moduleType),
            title: String(titleVal),
          });
          return;
        }

        if (targetScreen === "Reports") {
          navigate(APP_ROUTES.REPORTS as any);
          return;
        }

        if (targetScreen === "Sprint") {
          const sprintId = targetId || meta?.sprint_id || meta?.target_id;
          navigate(STACK_ROUTES.SPRINT as any, { sprintId, assignmentTitle: titleVal });
          return;
        }

        if (targetScreen === "Home" || meta?.initial_tab === "tasks") {
          navigate(APP_ROUTES.HOME as any, { initialTab: meta?.initial_tab || "tasks" });
          return;
        }

        if (targetScreen === "Roleplay") {
          navigate(STACK_ROUTES.ROLEPLAY as any, { scenarioId: targetId || meta?.scenario_id });
          return;
        }

        // 2. Type-based and payload fallback routing
        if (
          type === "REPORT_READY" ||
          type === "QUIZ_PASSED" ||
          type === "QUIZ_FAILED" ||
          type === "MODULE_COMPLETED" ||
          type.toUpperCase().includes("REPORT")
        ) {
          navigate(APP_ROUTES.REPORTS as any);
        } else if (type === "sprint_assigned" || type === "sprint_updated" || meta?.sprint_id) {
          navigate(STACK_ROUTES.SPRINT as any, { sprintId: targetId || meta?.sprint_id, assignmentTitle: titleVal });
        } else if (type === "task_assigned" || type === "task_updated" || meta?.task_id) {
          navigate(APP_ROUTES.HOME as any, { initialTab: "tasks" });
        } else if (type === "roleplay_assigned" || type === "roleplay_updated" || type === "roleplay" || meta?.scenario_id) {
          navigate(STACK_ROUTES.ROLEPLAY as any);
        } else if (type === "MODULE_ASSIGNED") {
          if (meta?.task_id || meta?.module_type === "task") {
            navigate(APP_ROUTES.HOME as any, { initialTab: "tasks" });
          } else if (meta?.scenario_id || meta?.module_type === "roleplay") {
            navigate(STACK_ROUTES.ROLEPLAY as any);
          } else {
            navigate(STACK_ROUTES.SPRINT as any, { sprintId: targetId || meta?.sprint_id || meta?.module_id, assignmentTitle: titleVal });
          }
        } else {
          navigate("Notifications");
        }
      } catch (err) {
        logger.warn("[NotificationContext] Navigation from notification failed:", err);
        navigate("Notifications");
      }
    },
    [],
  );

  // Blocking notifications for Release Phase 2 release 2
  const NOTIFICATIONS_LIVE_ENABLED = true; // Toggle to true once push implemented from Firebase

  // Hydrate initial notifications & unread count immediately from /api/auth/me
  useEffect(() => {
    if (!isLoggedIn) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    const authNotifs = authMeData?.notifications;
    if (authNotifs) {
      if (Array.isArray(authNotifs.items)) {
        setNotifications(authNotifs.items as Notification[]);
      }
      if (typeof authNotifs.unread_count === "number") {
        setUnreadCount(authNotifs.unread_count);
      } else if (Array.isArray(authNotifs.items)) {
        setUnreadCount(authNotifs.items.filter((n: any) => !n.read).length);
      }
    }
  }, [isLoggedIn, authMeData?.notifications]);

  // Fetch notification log from server
  const fetchNotifications = async () => {
    if (!isLoggedIn || !cachedUser) return;
    setIsLoading(true);
    try {
      const data = await apiFetch<any>(`${API_BASE_URL}/notifications/`, {
        method: "GET",
        userId: cachedUser.userId,
        noCache: true,
      });
      const list = data?.notifications || [];
      setNotifications(list);
      setUnreadCount(list.filter((n: Notification) => !n.read).length);
    } catch (error) {
      console.error(
        "[NotificationContext] Error fetching notifications:",
        error,
      );
    } finally {
      setIsLoading(false);
    }
  };

  // Mark notification as read
  const markAsRead = async (id: string) => {
    try {
      await apiFetch(`${API_BASE_URL}/notifications/${id}/read`, {
        method: "PUT",
        userId: cachedUser?.userId,
      });
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, read: true } : n)),
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch (error) {
      console.error("[NotificationContext] Error marking read:", error);
    }
  };

  // Mark all notifications as read
  const markAllAsRead = async () => {
    try {
      await apiFetch(`${API_BASE_URL}/notifications/read-all`, {
        method: "PUT",
        userId: cachedUser?.userId,
      });
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnreadCount(0);
    } catch (error) {
      console.error("[NotificationContext] Error marking all read:", error);
    }
  };

  const registerFCMToken = useCallback(
    async (messagingInstance: any) => {
      await registerDeviceForRemoteMessages(messagingInstance).catch(() => null);

      // Configure High Importance Notification Channel for Android 8.0+
      if (
        Platform.OS === "android" &&
        (messagingInstance as any).createNotificationChannel
      ) {
        try {
          await (messagingInstance as any).createNotificationChannel({
            id: "lucid_high_importance_channel",
            name: "Lucid System Alerts",
            description:
              "High priority notification tray alerts for assigned sprints and tasks",
            importance: 4, // High importance (sound + status tray popup)
            sound: "default",
            vibration: true,
          });
          logger.info("[FCM] Android High Importance Channel created.");
        } catch (chanErr) {
          logger.warn("[FCM] Channel creation warning:", chanErr);
        }
      }

      const fcmToken = await getToken(messagingInstance).catch(() => null);
      if (fcmToken) {
        logger.info("[FCM] Obtained token:", maskToken(fcmToken));
        await apiFetch(`${API_BASE_URL}/notifications/register-token`, {
          method: "POST",
          userId: cachedUser?.userId,
          body: JSON.stringify({ fcm_token: fcmToken }),
        });
      }
    },
    [cachedUser?.userId],
  );

  // Silent check on launch — never triggers an OS prompt before onboarding
  const syncExistingFCM = useCallback(async () => {
    if (!isMessagingSupported) return;
    try {
      const messagingInstance = getMessaging();
      let granted = false;
      if (Platform.OS === "android" && Number(Platform.Version) >= 33) {
        granted = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
        );
      } else {
        const status = await hasPermission(messagingInstance);
        granted =
          status === AuthorizationStatus.AUTHORIZED ||
          status === AuthorizationStatus.PROVISIONAL;
      }
      setHasNotificationPermission(granted);
      if (granted) {
        await registerFCMToken(messagingInstance);
      }
    } catch (error) {
      logger.warn("[FCM] Silent permission check warning:", error);
    }
  }, [registerFCMToken]);

  // Explicit permission prompt triggered by OnboardingScreen or HomeScreen re-prompt
  const requestNotificationPermission = useCallback(async (): Promise<boolean> => {
    if (!isMessagingSupported) {
      logger.info(
        "[FCM] Skipping setup since native Firebase Messaging is not supported/installed.",
      );
      return false;
    }
    try {
      let androidGranted = true;
      if (Platform.OS === "android" && Number(Platform.Version) >= 33) {
        const res = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
        );
        androidGranted = res === PermissionsAndroid.RESULTS.GRANTED;
      }

      const messagingInstance = getMessaging();
      const authStatus = await requestPermission(messagingInstance);
      const enabled =
        androidGranted &&
        (authStatus === AuthorizationStatus.AUTHORIZED ||
          authStatus === AuthorizationStatus.PROVISIONAL);

      setHasNotificationPermission(enabled);
      if (enabled) {
        logger.info("[FCM] Notification permission granted.");
        await registerFCMToken(messagingInstance);
      }
      return enabled;
    } catch (error) {
      console.error("[FCM] Permission request failed:", error);
      return false;
    }
  }, [registerFCMToken]);

  // Listen to foreground FCM messages
  useEffect(() => {
    if (!isLoggedIn || !isMessagingSupported || !NOTIFICATIONS_LIVE_ENABLED)
      return;

    try {
      const unsubscribe = onMessage(getMessaging(), async (remoteMessage: any) => {
        logger.info("[FCM] Foreground message received:", remoteMessage);
        // Trigger a fetch to refresh notification log
        fetchNotifications();

        // Emit events on EventBus for real-time foreground updates
        const pushType = remoteMessage.data?.type || "";
        if (pushType === "dashboard" || pushType === "sprint") {
          eventBus.emit("refresh_dashboard");
        } else if (pushType === "categories") {
          eventBus.emit("refresh_categories");
        } else if (pushType === "items") {
          eventBus.emit("refresh_items");
        } else {
          // Fallback: refresh all contexts to guarantee consistency
          eventBus.emit("refresh_dashboard");
          eventBus.emit("refresh_categories");
          eventBus.emit("refresh_items");
        }

        // Display toast if UI notification payload is present
        if (remoteMessage.notification) {
          showToast(
            remoteMessage.notification.title || "Notification",
            remoteMessage.notification.body || "",
            () => {
              const val =
                remoteMessage.data?.target_id ||
                remoteMessage.data?.sprint_id ||
                remoteMessage.data?.task_id ||
                remoteMessage.data?.scenario_id ||
                remoteMessage.data?.module_id ||
                remoteMessage.data?.id ||
                remoteMessage.data?.learning_plan_id;
              const notifType = remoteMessage.data?.type ?? "";
              const titleVal =
                remoteMessage.data?.title ||
                remoteMessage.data?.assignment_title ||
                remoteMessage.data?.module_name ||
                remoteMessage.notification?.title;
              handleSprintNotificationClick(
                val ? String(val) : undefined,
                titleVal ? String(titleVal) : undefined,
                notifType,
                remoteMessage.data,
              );
            },
          );
        }
      });

      return unsubscribe;
    } catch (error) {
      console.error("[FCM] Error subscribing to FCM messages:", error);
    }
  }, [isLoggedIn]);

  // Listen to background and quit-state FCM notification clicks
  useEffect(() => {
    if (!isLoggedIn || !isMessagingSupported || !NOTIFICATIONS_LIVE_ENABLED)
      return;

    try {
      // 1. Handle when app is in background state and notification is clicked
      const unsubscribeOnNotificationOpened =
        onNotificationOpenedApp(getMessaging(), (remoteMessage: any) => {
          logger.info(
            "[FCM] Notification caused app to open from background state:",
            remoteMessage,
          );
          const notifType = remoteMessage.data?.type ?? "";
          const val =
            remoteMessage.data?.target_id ||
            remoteMessage.data?.sprint_id ||
            remoteMessage.data?.task_id ||
            remoteMessage.data?.scenario_id ||
            remoteMessage.data?.module_id ||
            remoteMessage.data?.id ||
            remoteMessage.data?.learning_plan_id;
          const titleVal =
            remoteMessage.data?.title ||
            remoteMessage.data?.assignment_title ||
            remoteMessage.data?.module_name;
          handleSprintNotificationClick(
            val ? String(val) : undefined,
            titleVal ? String(titleVal) : undefined,
            notifType,
            remoteMessage.data,
          );
        });

      // 2. Handle when app is in closed (quit) state and notification is clicked
      getInitialNotification(getMessaging())
        .then((remoteMessage: any) => {
          if (remoteMessage) {
            logger.info(
              "[FCM] Notification caused app to open from quit state:",
              remoteMessage,
            );
            const notifType = remoteMessage.data?.type ?? "";
            const val =
              remoteMessage.data?.target_id ||
              remoteMessage.data?.sprint_id ||
              remoteMessage.data?.task_id ||
              remoteMessage.data?.scenario_id ||
              remoteMessage.data?.module_id ||
              remoteMessage.data?.id ||
              remoteMessage.data?.learning_plan_id;
            const titleVal =
              remoteMessage.data?.title ||
              remoteMessage.data?.assignment_title ||
              remoteMessage.data?.module_name;
            // Delay slightly for cold-start: navigation ref may not be ready yet
            setTimeout(() => {
              handleSprintNotificationClick(
                val ? String(val) : undefined,
                titleVal ? String(titleVal) : undefined,
                notifType,
                remoteMessage.data,
              );
            }, 800);
          }
        })
        .catch((error: any) => {
          console.error("[FCM] getInitialNotification error:", error);
        });

      return () => {
        unsubscribeOnNotificationOpened();
      };
    } catch (error) {
      console.error("[FCM] Error setting up click listeners:", error);
    }
  }, [isLoggedIn]);

  // Handle WebSocket Connection
  useEffect(() => {
    if (!isLoggedIn || !cachedUser || !NOTIFICATIONS_LIVE_ENABLED) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    let active = true;
    let reconnectTimeout: any;
    let retryDelay = 1000;
    const isForeground = { current: AppState.currentState === "active" };

    const connectWS = async (forceRefreshToken = false) => {
      try {
        if (!cachedUser?.userId) return;
        const [token, currentDeviceId] = await Promise.all([
          forceRefreshToken
            ? refreshFirebaseToken().catch(() => null)
            : getFirebaseToken().catch(() => null),
          getMobileDeviceId(),
        ]);
        if (!token || !active) return;

        const wsUrl = `${WS_BASE_URL}/notifications/ws?user_id=${cachedUser.userId}&token=${encodeURIComponent(token)}`;
        logger.info(
          "[WebSocket] Connecting to WS server for user:",
          cachedUser.userId,
        );
        const ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          logger.info("[WebSocket] Connected successfully");
          retryDelay = 1000; // Reset exponential backoff on successful connection
          if (token) {
            ws.send(JSON.stringify({ type: "auth", token }));
          }
        };

        ws.onmessage = async (event) => {
          try {
            const payload = JSON.parse(event.data);
            if (payload?.type === "force_logout" || payload?.reason === "session_replaced") {
              const resolvedDeviceId = currentDeviceId || (await getMobileDeviceId());
              const targetPlatform = String(payload.platform || "").toLowerCase();
              if (
                targetPlatform === "mobile" &&
                Boolean(payload.keep_device_id) &&
                Boolean(resolvedDeviceId) &&
                payload.keep_device_id !== resolvedDeviceId
              ) {
                logger.warn(
                  "[NotificationContext] Received force_logout via WebSocket for this device. Disconnecting.",
                );
                emitSessionInvalid("SESSION_TERMINATED");
                return;
              }
            }
            if (payload.event === "refresh_data") {
              const refreshType = payload.data?.type || payload.type || "";
              if (refreshType === "dashboard" || refreshType === "sprint") {
                eventBus.emit("refresh_dashboard");
              } else if (refreshType === "categories") {
                eventBus.emit("refresh_categories");
              } else if (refreshType === "items") {
                eventBus.emit("refresh_items");
              } else {
                eventBus.emit("refresh_dashboard");
                eventBus.emit("refresh_categories");
                eventBus.emit("refresh_items");
              }
            } else if (payload.event === "new_notification") {
              const newNotif = payload.data as Notification;
              setNotifications((prev) => {
                if (prev.some((n) => n.id === newNotif.id)) {
                  return prev;
                }
                setUnreadCount((count) => count + 1);
                return [newNotif, ...prev];
              });

              // Trigger updates on receiving new notification
              const notifType = newNotif.type || "";
              if (
                notifType === "new_sprint" ||
                notifType === "sprint_assigned" ||
                (notifType === "MODULE_ASSIGNED" && (newNotif.metadata?.module_type === "sprint" || newNotif.metadata?.sprint_id))
              ) {
                eventBus.emit("refresh_dashboard");
              } else if (
                notifType === "task_assigned" ||
                notifType === "task_updated" ||
                (notifType === "MODULE_ASSIGNED" && (newNotif.metadata?.module_type === "task" || newNotif.metadata?.task_id))
              ) {
                eventBus.emit("refresh_tasks");
                eventBus.emit("refresh_dashboard");
              } else if (
                notifType === "roleplay_assigned" ||
                notifType === "roleplay_updated" ||
                notifType === "roleplay" ||
                (notifType === "MODULE_ASSIGNED" && (newNotif.metadata?.module_type === "roleplay" || newNotif.metadata?.scenario_id))
              ) {
                eventBus.emit("refresh_roleplay");
                eventBus.emit("refresh_dashboard");
              } else if (
                notifType === "new_content" ||
                notifType === "library_update"
              ) {
                eventBus.emit("refresh_categories");
                eventBus.emit("refresh_items");
              } else {
                eventBus.emit("refresh_dashboard");
                eventBus.emit("refresh_categories");
                eventBus.emit("refresh_items");
              }

              if (notifType === "POST_COMPLETION_FEEDBACK") {
                const val =
                  newNotif.metadata?.sprint_id ||
                  newNotif.metadata?.learning_plan_id ||
                  newNotif.metadata?.id ||
                  newNotif.metadata?.module_id;
                setFeedbackSheet({
                  visible: true,
                  moduleId: String(val || ""),
                  moduleType: "GENERAL",
                  title: String(newNotif.metadata?.assignment_title || newNotif.metadata?.module_name || newNotif.title),
                });
              } else {
                // Show in-app toast
                showToast(newNotif.title, newNotif.message, () => {
                  const val =
                    newNotif.metadata?.sprint_id ||
                    newNotif.metadata?.learning_plan_id ||
                    newNotif.metadata?.id ||
                    newNotif.metadata?.module_id;
                  const titleVal = newNotif.metadata?.assignment_title;
                  let metadataObj = newNotif.metadata;
                  if (typeof metadataObj === "string") {
                    try {
                      metadataObj = JSON.parse(metadataObj);
                    } catch {}
                  }
                  const resolvedVal =
                    val ||
                    metadataObj?.sprint_id ||
                    metadataObj?.learning_plan_id ||
                    metadataObj?.id ||
                    metadataObj?.module_id;
                  const resolvedTitle = titleVal || metadataObj?.assignment_title;

                  if (resolvedVal || resolvedTitle) {
                    handleSprintNotificationClick(
                      String(resolvedVal || ""),
                      String(resolvedTitle || ""),
                    );
                  }
                });
              }
            }
          } catch (e) {
            console.error("[WebSocket] Message parsing error:", e);
          }
        };

        ws.onclose = (e) => {
          logger.info(`[WebSocket] Closed (${e.reason || "network drop"}). Reconnecting in ${retryDelay}ms...`);
          if (active && isForeground.current) {
            clearTimeout(reconnectTimeout);
            const shouldRefreshNext = e?.code === 1008;
            reconnectTimeout = setTimeout(() => {
              retryDelay = Math.min(retryDelay * 2, 30000);
              connectWS(shouldRefreshNext);
            }, retryDelay);
          }
        };

        ws.onerror = (err: any) => {
          logger.info(
            "[WebSocket] Error (handled safely):",
            err?.message || "WebSocket connection failed",
          );
        };

        wsRef.current = ws;
      } catch (err) {
        console.error("[WebSocket] Connection error:", err);
      }
    };

    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      // A system permission dialog is not the user leaving the app: do nothing.
      if (isSystemPromptActive()) return;
      if (nextAppState === "active" && active) {
        isForeground.current = true;
        logger.info(
          "[WebSocket] App returned to foreground. Reconnecting and refreshing...",
        );
        fetchNotifications();

        // Broadcast EventBus refresh signals to update screen hooks on app resume
        eventBus.emit("refresh_dashboard");
        eventBus.emit("refresh_categories");
        eventBus.emit("refresh_items");

        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
          clearTimeout(reconnectTimeout);
          connectWS();
        }
      } else if (
        (nextAppState === "background" || nextAppState === "inactive") &&
        active
      ) {
        isForeground.current = false;
        logger.info(
          "[WebSocket] App going to background. Closing connection to save battery.",
        );
        clearTimeout(reconnectTimeout);
        if (wsRef.current) {
          wsRef.current.close();
          wsRef.current = null;
        }
      }
    };

    const subscription = AppState.addEventListener(
      "change",
      handleAppStateChange,
    );

    syncExistingFCM();
    if (!authMeData?.notifications?.items) {
      fetchNotifications();
    }
    connectWS();

    return () => {
      active = false;
      subscription.remove();
      clearTimeout(reconnectTimeout);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [isLoggedIn, cachedUser?.userId]);

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        isLoading,
        hasNotificationPermission,
        requestNotificationPermission,
        fetchNotifications,
        markAsRead,
        markAllAsRead,
        handleSprintNotificationClick,
      }}
    >
      {children}
      {toast && (
        <Toast
          title={toast.title}
          message={toast.message}
          onPress={toast.onPress}
          onDismiss={() => setToast(null)}
        />
      )}
      <FeedbackBottomSheet
        visible={feedbackSheet.visible}
        moduleId={feedbackSheet.moduleId}
        moduleType={feedbackSheet.moduleType}
        title={feedbackSheet.title}
        onClose={() => setFeedbackSheet((prev) => ({ ...prev, visible: false }))}
        onSubmitSuccess={() => {
          setFeedbackSheet((prev) => ({ ...prev, visible: false }));
          showToast("Feedback Submitted", "Thank you for your feedback!");
        }}
      />
    </NotificationContext.Provider>
  );
};

interface ToastProps {
  title: string;
  message: string;
  onDismiss: () => void;
  onPress?: () => void;
}

const Toast = ({ title, message, onDismiss, onPress }: ToastProps) => {
  const insets = useSafeAreaInsets();
  const slideAnim = useRef(new Animated.Value(-150)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;
  const dismissTimer = useRef<any>(null);

  const dismissToast = useCallback(() => {
    Animated.parallel([
      Animated.timing(slideAnim, {
        toValue: -150,
        duration: 300,
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: 0,
        duration: 250,
        useNativeDriver: true,
      }),
    ]).start(() => {
      onDismiss();
    });
  }, [onDismiss, slideAnim, opacityAnim]);

  const handlePress = useCallback(() => {
    if (onPress) {
      onPress();
    }
    dismissToast();
  }, [onPress, dismissToast]);

  useEffect(() => {
    // Slide in
    Animated.parallel([
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 350,
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: 1,
        duration: 300,
        useNativeDriver: true,
      }),
    ]).start();

    // Auto dismiss after 4 seconds
    dismissTimer.current = setTimeout(() => {
      dismissToast();
    }, 4000);

    return () => {
      if (dismissTimer.current) {
        clearTimeout(dismissTimer.current);
      }
    };
  }, [slideAnim, opacityAnim, dismissToast]);

  return (
    <Animated.View
      style={[
        toastStyles.toastContainer,
        {
          top: insets.top + 12,
          transform: [{ translateY: slideAnim }],
          opacity: opacityAnim,
        },
      ]}
    >
      <View style={toastStyles.toastContent}>
        <TouchableOpacity
          style={toastStyles.toastMainTouchable}
          onPress={handlePress}
          activeOpacity={0.85}
          disabled={!onPress}
        >
          <View style={toastStyles.iconWrapper}>
            <MaterialCommunityIcons
              name="bell-ring"
              size={22}
              color="#2563eb"
            />
          </View>
          <View style={toastStyles.textWrapper}>
            <Text style={toastStyles.toastTitle} numberOfLines={1}>
              {title}
            </Text>
            <Text style={toastStyles.toastMessage} numberOfLines={2}>
              {message}
            </Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity
          style={toastStyles.closeButton}
          onPress={dismissToast}
        >
          <MaterialCommunityIcons name="close" size={18} color="#64748b" />
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
};

const toastStyles = StyleSheet.create({
  toastContainer: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 99999,
    backgroundColor: "#ffffff",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    shadowColor: "#0f172a",
    shadowOpacity: 0.1,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  toastContent: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  toastMainTouchable: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
  },
  iconWrapper: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#eff6ff",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  textWrapper: {
    flex: 1,
    marginRight: 8,
  },
  toastTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0f172a",
    marginBottom: 2,
  },
  toastMessage: {
    fontSize: 12,
    color: "#475569",
    lineHeight: 16,
  },
  closeButton: {
    padding: 4,
  },
});

export const useNotifications = () => {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error(
      "useNotifications must be used within a NotificationProvider",
    );
  }
  return context;
};
