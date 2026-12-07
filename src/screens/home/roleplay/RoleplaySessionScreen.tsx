import React, { useState, useEffect, useRef, useCallback, useReducer } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
  StatusBar,
  Animated,
  BackHandler,
  ToastAndroid,
  Platform,
  Modal,
  Dimensions,
  Linking,
  AccessibilityInfo,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useIsFocused, StackActions } from "@react-navigation/native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { LinearGradient } from "expo-linear-gradient";
import AiVoiceWave, { AiVoiceWaveState } from "./components/AiVoiceWave";
import ConfirmSheet from "./components/ConfirmSheet";
import { useCaptionReveal } from "./state/useCaptionReveal";

import {
  useAudioStream,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
} from "expo-audio";
import { uint8ArrayToBase64, resampleInt16 } from "../../../utils/audioPcm";
import { BotAudioQueue } from "../../../utils/botAudioQueue";
import {
  sessionReducer,
  initialSessionState,
  isInCall,
  isLockedDown,
  MAX_RECONNECT_ATTEMPTS,
  RECONNECT_DELAYS_MS,
} from "./state/sessionMachine";
import {
  TranscriptEntry,
  applyAssistantChunk,
  applyAssistantFinal,
  applyAssistantFull,
  applyUserTranscription,
  freezeAll,
  freezeAssistantTurn,
  toApiTranscript,
} from "./state/transcript";

import {
  Scenario,
  RoleplayAssessment,
  RoleplaySession,
  createRoleplaySession,
  finishRoleplaySession,
} from "../../../api/roleplay";
import { getFirebaseToken } from "../../../api/users/Request";
import { STACK_ROUTES, APP_ROUTES } from "../../../navigations/Routes";
import { useAuth } from "../../../contex/AuthContext";
import { useFeatureGating, FEATURES } from "../../../hooks/useFeatureGating";
import { logger } from "../../../utils/UnifiedLogger";
import { withSystemPrompt } from "../../../utils/systemPromptGuard";
import { maskUrl } from "../../../utils/sanitizer";

const EXPO_API_URL =
  process.env.EXPO_PUBLIC_API_URL || "https://api.workfloww.ai";

// Respect the system "Reduce Motion" setting for looping decorative animation.
const useReduceMotion = () => {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => mounted && setReduce(v))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);
  return reduce;
};

// ── Multi-Layer Pulsing Ripple Rings for Avatar ──────────────────────────────
const AvatarRippleRings = ({
  isSpeaking,
  isListening,
  color,
  ringSize = 112,
  children,
}: {
  isSpeaking: boolean;
  isListening: boolean;
  color: string;
  ringSize?: number;
  children: React.ReactNode;
}) => {
  const pulse1 = useRef(new Animated.Value(0)).current;
  const pulse2 = useRef(new Animated.Value(0)).current;
  const pulse3 = useRef(new Animated.Value(0)).current;
  const reduceMotion = useReduceMotion();

  useEffect(() => {
    if (!isSpeaking && !isListening) {
      pulse1.setValue(0);
      pulse2.setValue(0);
      pulse3.setValue(0);
      return;
    }

    // Reduce Motion: show a single static ring instead of looping pulses.
    if (reduceMotion) {
      pulse1.setValue(0.25);
      pulse2.setValue(0);
      pulse3.setValue(0);
      return;
    }

    const duration = isSpeaking ? 1150 : 1850;

    const createPulseLoop = (val: Animated.Value, delay: number) => {
      return Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(val, {
            toValue: 1,
            duration,
            useNativeDriver: true,
          }),
          Animated.timing(val, {
            toValue: 0,
            duration: 0,
            useNativeDriver: true,
          }),
        ])
      );
    };

    const a1 = createPulseLoop(pulse1, 0);
    const a2 = createPulseLoop(pulse2, duration * 0.33);
    const a3 = createPulseLoop(pulse3, duration * 0.66);

    a1.start();
    a2.start();
    a3.start();

    return () => {
      a1.stop();
      a2.stop();
      a3.stop();
    };
  }, [isSpeaking, isListening, reduceMotion]);

  const ringStyle = (anim: Animated.Value, maxScale: number) => ({
    transform: [
      {
        scale: anim.interpolate({
          inputRange: [0, 1],
          outputRange: [1, maxScale],
        }),
      },
    ],
    opacity: anim.interpolate({
      inputRange: [0, 0.4, 1],
      outputRange: [isSpeaking ? 0.72 : 0.42, isSpeaking ? 0.38 : 0.2, 0],
    }),
  });

  const ringDimensions = {
    width: ringSize,
    height: ringSize,
    borderRadius: ringSize / 2,
  };

  return (
    <View style={rippleStyles.wrapper}>
      {/* Outer Pulse Ring 3 */}
      <Animated.View
        style={[
          rippleStyles.ring,
          ringDimensions,
          { borderColor: color, backgroundColor: color },
          ringStyle(pulse3, 1.5),
        ]}
      />
      {/* Mid Pulse Ring 2 */}
      <Animated.View
        style={[
          rippleStyles.ring,
          ringDimensions,
          { borderColor: color, backgroundColor: color },
          ringStyle(pulse2, 1.33),
        ]}
      />
      {/* Inner Pulse Ring 1 */}
      <Animated.View
        style={[
          rippleStyles.ring,
          ringDimensions,
          { borderColor: color, backgroundColor: color },
          ringStyle(pulse1, 1.16),
        ]}
      />
      {children}
    </View>
  );
};

const rippleStyles = StyleSheet.create({
  wrapper: {
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 14,
  },
  ring: {
    position: "absolute",
    borderWidth: 1.5,
  },
});

const CONNECT_TIMEOUT_MS = 10000;
const HEARTBEAT_INTERVAL_MS = 8000;
/** No server traffic for this long (after pongs were seen) means the connection is dead. */
const HEARTBEAT_DEAD_MS = 24000;

export default function RoleplaySessionScreen({
  route,
  navigation,
}: {
  route: any;
  navigation: any;
}) {
  const scenario: Scenario = route.params?.scenario;
  const config = route.params?.config;
  const { cachedUser } = useAuth();
  const employeeId = cachedUser?.userId || "user";
  const insets = useSafeAreaInsets();
  const userAvatarLetter =
    (cachedUser?.name || cachedUser?.email || "You")
      .trim()
      .charAt(0)
      .toUpperCase() || "Y";

  const { hasFeature, addonsKnown } = useFeatureGating();
  useEffect(() => {
    if (addonsKnown && !hasFeature(FEATURES.ROLE_PLAY)) {
      navigation.navigate(APP_ROUTES.HOME);
    }
  }, [addonsKnown, hasFeature, navigation]);

  const isFocused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();
  const [isCameraOn, setIsCameraOn] = useState(config?.cameraEnabled ?? true);
  const [isMicOn, setIsMicOn] = useState(config?.micEnabled ?? true);

  // One state machine owns the whole call lifecycle (see state/sessionMachine.ts).
  const [session, dispatch] = useReducer(sessionReducer, initialSessionState);
  const sessionRef = useRef(session);
  sessionRef.current = session;

  // Legacy names, now derived from the machine so the render code stays readable.
  const phase = session.phase;
  const isSessionActive = phase === "live";
  const isReconnecting = phase === "reconnecting";
  const isConnectionLost = phase === "reconnecting" || phase === "disconnected";
  const isReadyPromptVisible = phase === "ready" || phase === "starting";
  const isStartingSession = phase === "starting";
  const isConnecting = phase === "starting";
  const isGeneratingAssessment = phase === "finalizing";
  const isEndModalVisible = session.overlay === "endConfirm";
  const isUserSpeaking = session.turn === "user";
  const isBotSpeaking = session.turn === "bot";
  const sessionId = session.sessionId;

  const voiceGender: string = config?.voiceGender || "female";

  // `live` marks a turn that is still being transcribed (caption updates in place).
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [captionVisible, setCaptionVisible] = useState(false);
  // Captions are opt-in: off at the start of every session.
  const [captionsOn, setCaptionsOn] = useState(false);
  const captionTimerRef = useRef<any>(null);
  const captionScrollRef = useRef<ScrollView>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const transcriptRef = useRef<TranscriptEntry[]>([]);
  transcriptRef.current = transcript;
  // Reconnect / heartbeat bookkeeping (not render state).
  const reconnectingRef = useRef(false);
  const startingRef = useRef(false);
  const heartbeatRef = useRef<any>(null);
  const lastServerMsgAtRef = useRef(0);
  const pongSeenRef = useRef(false);
  // "AI audio never arrived" detection.
  const silentTurnsRef = useRef(0);
  const skipAudioCheckRef = useRef(false);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const isEndingSessionRef = useRef<boolean>(false);
  const botAudioQueueRef = useRef<BotAudioQueue | null>(null);
  const turnHadAudioRef = useRef(false);
  const userSpeakingTimerRef = useRef<any>(null);

  const { width: winWidth, height: winHeight } = Dimensions.get("window");
  // Caption size follows screen width (15-20 px) and still honours the user's system font scale.
  const captionFontSize = Math.round(Math.min(20, Math.max(15, winWidth * 0.043)));

  // Synchronize state to refs for high-frequency stream callbacks
  const isSessionActiveRef = useRef(false);
  const isMicOnRef = useRef(isMicOn);
  const isBotSpeakingRef = useRef(false);

  // Streaming bot audio: plays segments as they arrive instead of waiting for the full reply.
  if (!botAudioQueueRef.current) {
    botAudioQueueRef.current = new BotAudioQueue({
      onSpeakingChange: (speaking) => {
        isBotSpeakingRef.current = speaking; // mic gate must react before the next render
        if (speaking && userSpeakingTimerRef.current) {
          clearTimeout(userSpeakingTimerRef.current);
          userSpeakingTimerRef.current = null;
        }
        dispatch({ type: speaking ? "BOT_SPEECH_STARTED" : "BOT_SPEECH_ENDED" });
      },
      onError: (err) => logger.warn("[RoleplaySession] Bot audio queue error:", err),
    });
  }

  // Server-driven "user is talking" flag with the same decay the local detector uses.
  const markUserSpeaking = useCallback((decayMs = 1500) => {
    dispatch({ type: "USER_SPEECH_STARTED" });
    if (userSpeakingTimerRef.current) clearTimeout(userSpeakingTimerRef.current);
    userSpeakingTimerRef.current = setTimeout(() => {
      userSpeakingTimerRef.current = null;
      dispatch({ type: "USER_SPEECH_ENDED" });
    }, decayMs);
  }, []);

  // Live caption: show the latest turn (either speaker), hide a few seconds after it goes quiet.
  useEffect(() => {
    if (transcript.length === 0) return;
    setCaptionVisible(true);
    if (captionTimerRef.current) clearTimeout(captionTimerRef.current);
    captionTimerRef.current = setTimeout(() => setCaptionVisible(false), 5000);
  }, [transcript]);
  useEffect(
    () => () => {
      if (captionTimerRef.current) clearTimeout(captionTimerRef.current);
    },
    []
  );

  useEffect(() => {
    isSessionActiveRef.current = isSessionActive;
  }, [isSessionActive]);

  // Elapsed time runs only while the call is actually live (paused while reconnecting).
  // It is measured against the wall clock: counting setInterval ticks loses seconds whenever the
  // JS thread is busy (audio, captions), which under-reported the call length.
  const elapsedBaseMsRef = useRef(0); // completed live stretches
  const elapsedMsRef = useRef(0); // exact total, read when the call ends
  useEffect(() => {
    if (!isSessionActive) return;
    const stretchStart = Date.now();
    const sync = () => {
      elapsedMsRef.current = elapsedBaseMsRef.current + (Date.now() - stretchStart);
      setElapsedSeconds(Math.floor(elapsedMsRef.current / 1000));
    };
    const id = setInterval(sync, 500);
    return () => {
      clearInterval(id);
      elapsedBaseMsRef.current += Date.now() - stretchStart;
      elapsedMsRef.current = elapsedBaseMsRef.current;
    };
  }, [isSessionActive]);

  useEffect(() => {
    isMicOnRef.current = isMicOn;
  }, [isMicOn]);

  useEffect(() => {
    isBotSpeakingRef.current = isBotSpeaking;
  }, [isBotSpeaking]);

  // ── Native PCM16 mic stream for the realtime WebSocket ─────────────────────
  // The Gemini backend forwards mic audio untouched as 16 kHz (and the web client sends
  // 16 kHz); the OpenAI path expects its native 24 kHz. Sending the wrong rate makes the
  // model hear slowed-down speech, which hurts recognition, captions and turn detection.
  const micSampleRate = config?.engine === "openai" ? 24000 : 16000;
  const { stream } = useAudioStream({
    sampleRate: micSampleRate,
    channels: 1,
    encoding: "int16",
    onBuffer: (buffer) => {
      if (
        !isSessionActiveRef.current ||
        !isMicOnRef.current ||
        isBotSpeakingRef.current ||
        !wsRef.current ||
        wsRef.current.readyState !== WebSocket.OPEN
      ) {
        return;
      }

      try {
        let pcm16: Int16Array = new Int16Array(buffer.data);
        if (!pcm16 || pcm16.length === 0) return;
        // The hardware may not honour the requested rate; convert so the server never guesses.
        if (buffer.sampleRate && buffer.sampleRate !== micSampleRate) {
          pcm16 = resampleInt16(pcm16, buffer.sampleRate, micSampleRate);
        }

        // Noise gate RMS threshold matching web client
        let sumSq = 0;
        for (let i = 0; i < pcm16.length; i++) {
          const norm = pcm16[i] / 32768.0;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / pcm16.length);
        if (rms < 0.005) {
          pcm16.fill(0);
        } else if (rms >= 0.012 && !isBotSpeakingRef.current && isMicOnRef.current) {
          markUserSpeaking(1200);
        }

        const uint8 = new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
        const b64 = uint8ArrayToBase64(uint8);

        wsRef.current.send(
          JSON.stringify({
            type: "audio",
            audio: b64,
          })
        );
      } catch (err) {
        logger.warn("[RoleplaySession] Error sending audio chunk:", err);
      }
    },
  });

  // ── Manage Audio Stream Lifecycle ──────────────────────────────────────────
  // The mic stays up while reconnecting so a network blip does not re-prompt or flicker.
  const isStreamWanted = (isSessionActive || isReconnecting) && isFocused;
  useEffect(() => {
    let active = true;

    async function manageStream() {
      if (isStreamWanted && !isEndingSessionRef.current) {
        try {
          const perm = await withSystemPrompt(() => requestRecordingPermissionsAsync());
          if (!perm.granted) {
            showMicDeniedAlert();
            return;
          }
          await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
          if (active) {
            await stream.start();
            // Starting the mic can switch the OS audio route to the earpiece / quiet call mode.
            // Re-assert speaker output so the AI's voice is audible.
            await setAudioModeAsync({
              allowsRecording: true,
              playsInSilentMode: true,
              shouldRouteThroughEarpiece: false,
            }).catch(() => {});
            logger.info(`[RoleplaySession] 🎙️ Audio stream started (${micSampleRate / 1000}kHz PCM16)`);
          }
        } catch (err) {
          logger.warn("[RoleplaySession] Error starting audio stream:", err);
        }
      } else {
        try {
          stream.stop();
        } catch {}
      }
    }

    manageStream();

    return () => {
      active = false;
      try {
        stream.stop();
      } catch {}
    };
  }, [isStreamWanted, stream]);

  // ── Tear Down Everything (idempotent) ──────────────────────────────────────
  const stopHeartbeat = useCallback(() => {
    if (heartbeatRef.current) {
      clearInterval(heartbeatRef.current);
      heartbeatRef.current = null;
    }
  }, []);

  /** Detach handlers first so closing our own socket is never mistaken for a lost connection. */
  const closeSocket = useCallback(() => {
    const ws = wsRef.current;
    wsRef.current = null;
    if (!ws) return;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onerror = null;
    ws.onclose = null;
    try {
      ws.close();
    } catch {}
  }, []);

  const teardown = useCallback(() => {
    isEndingSessionRef.current = true;
    reconnectingRef.current = false;
    stopHeartbeat();
    closeSocket();
    try {
      stream.stop();
    } catch {}
    // Free the native players for real (not just stop them), so nothing leaks into the next call.
    botAudioQueueRef.current?.release();
    if (userSpeakingTimerRef.current) {
      clearTimeout(userSpeakingTimerRef.current);
      userSpeakingTimerRef.current = null;
    }
    setIsCameraOn(false);
    setIsMicOn(false);
  }, [stream, stopHeartbeat, closeSocket]);

  // ── Navigate Safely Back to Roleplay Screen ─────────────────────────────────
  const navigateBackToRoleplay = useCallback(() => {
    teardown();

    const routes = navigation.getState?.()?.routes || [];
    const hasRoleplay = routes.some((r: any) => r.name === STACK_ROUTES.ROLEPLAY);

    if (hasRoleplay) {
      navigation.dispatch(StackActions.popTo(STACK_ROUTES.ROLEPLAY));
    } else if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.navigate(STACK_ROUTES.ROLEPLAY as never);
    }
  }, [navigation, teardown]);

  // ── Cancel Modal / Exit Before Starting ────────────────────────────────────
  const handleCancelPrompt = useCallback(() => {
    dispatch({ type: "CANCELLED" }); // the "done" effect below leaves the screen
  }, []);

  // ── Lockdown: during the call the only way out is the End Call button ──────
  const locked = isLockedDown(session);
  useEffect(() => {
    try {
      navigation.setOptions?.({ gestureEnabled: !locked });
    } catch {}
  }, [navigation, locked]);

  useEffect(() => {
    const onHardwareBack = () => {
      const current = sessionRef.current;
      if (current.phase === "ready") {
        handleCancelPrompt();
        return true;
      }
      if (isInCall(current)) dispatch({ type: "END_REQUESTED" });
      return true; // starting / finalizing / finalize_failed: swallow
    };

    const backHandler = BackHandler.addEventListener("hardwareBackPress", onHardwareBack);

    const unsubscribeBeforeRemove = navigation.addListener("beforeRemove", (e: any) => {
      if (isEndingSessionRef.current) return; // we are leaving on purpose
      const current = sessionRef.current;
      if (current.phase === "ready") {
        teardown();
        return;
      }
      e.preventDefault();
      if (isInCall(current)) dispatch({ type: "END_REQUESTED" });
    });

    return () => {
      backHandler.remove();
      unsubscribeBeforeRemove();
    };
  }, [navigation, handleCancelPrompt, teardown]);

  // ── Leave the screen when the machine says we are finished ─────────────────
  useEffect(() => {
    if (phase === "failed") {
      isEndingSessionRef.current = true;
      teardown();
      if (navigation.canGoBack()) navigation.goBack();
    } else if (phase === "done" && session.outcome !== "report") {
      navigateBackToRoleplay();
    }
  }, [phase, session.outcome, teardown, navigateBackToRoleplay, navigation]);

  // ── Permissions: ask in context, before connecting, with a way out ─────────
  const showMicDeniedAlert = () => {
    Alert.alert(
      "Microphone access is off",
      "LucidX needs your microphone so the AI can hear you. You can turn it on in Settings.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Open Settings", onPress: () => Linking.openSettings() },
      ]
    );
  };

  // Returns false if the session cannot start (mic is required; camera is optional).
  const ensureMediaPermissions = async (): Promise<boolean> => {
    const mic = await withSystemPrompt(() => requestRecordingPermissionsAsync());
    if (!mic.granted) {
      showMicDeniedAlert();
      return false;
    }
    if (isCameraOn && !permission?.granted) {
      // Do not hold up the connection for the camera prompt; practice works without video.
      withSystemPrompt(() => requestPermission())
        .then((cam) => {
          if (!cam.granted) setIsCameraOn(false);
        })
        .catch(() => setIsCameraOn(false));
    }
    return true;
  };

  // ── Realtime socket: messages ──────────────────────────────────────────────
  /** A finished AI turn arrived. Two audio-less turns in a row means the AI voice is not coming through. */
  const noteBotTurnEnd = () => {
    if (turnHadAudioRef.current) {
      silentTurnsRef.current = 0;
    } else if (!skipAudioCheckRef.current) {
      silentTurnsRef.current += 1;
      if (silentTurnsRef.current >= 2) dispatch({ type: "AUDIO_MISSING" });
    }
    turnHadAudioRef.current = false;
    skipAudioCheckRef.current = false;
  };

  const handleSocketMessage = (event: any) => {
    lastServerMsgAtRef.current = Date.now();
    try {
      const data = JSON.parse(event.data);

      switch (data.type) {
        case "pong":
          pongSeenRef.current = true;
          break;

        case "speech_started":
          // Barge-in: the user started talking, so drop AI audio that was not heard yet.
          // The interrupted turn may end without audio; that is not a missing-audio failure.
          if (turnHadAudioRef.current || isBotSpeakingRef.current) skipAudioCheckRef.current = true;
          botAudioQueueRef.current?.clear();
          turnHadAudioRef.current = false;
          setTranscript((prev) => freezeAssistantTurn(prev));
          markUserSpeaking();
          break;

        case "audio":
          if (data.audio) {
            turnHadAudioRef.current = true;
            silentTurnsRef.current = 0;
            botAudioQueueRef.current?.push(data.audio);
          }
          break;

        case "transcript_chunk":
          // AI caption deltas: grow one live line instead of waiting for the full turn.
          if (data.text) setTranscript((prev) => applyAssistantChunk(prev, data.text));
          break;

        case "bot_transcription": {
          const text = (data.text || "").trim();
          if (text) {
            setTranscript((prev) => applyAssistantFinal(prev, text));
            botAudioQueueRef.current?.endTurn();
            noteBotTurnEnd();
          }
          break;
        }

        case "response.done":
          botAudioQueueRef.current?.endTurn();
          break;

        case "user_transcription":
          // Gemini sends the whole turn so far on every update, OpenAI sends it once.
          if (data.text) {
            markUserSpeaking();
            setTranscript((prev) => applyUserTranscription(prev, String(data.text)));
          }
          break;

        case "transcript":
          if (data.text || data.transcript) {
            const botText = String(data.transcript || data.text);
            setTranscript((prev) => applyAssistantFull(prev, botText));
            noteBotTurnEnd();
          }
          break;

        case "error":
          logger.warn("[RoleplaySession] Server error:", data.message);
          botAudioQueueRef.current?.clear();
          break;

        case "session_ended":
          if (data.transcript && Array.isArray(data.transcript)) {
            setTranscript(
              data.transcript.map((m: any) => ({ role: String(m.role), text: String(m.text ?? "") }))
            );
          }
          break;

        default:
          break;
      }
    } catch (e) {
      logger.error("[RoleplaySession] Error parsing WS message:", e);
    }
  };

  // ── Realtime socket: connection, heartbeat, reconnect ──────────────────────
  const handleSocketLostRef = useRef<(ws: WebSocket) => void>(() => {});

  const startHeartbeat = (ws: WebSocket) => {
    stopHeartbeat();
    lastServerMsgAtRef.current = Date.now();
    pongSeenRef.current = false;
    heartbeatRef.current = setInterval(() => {
      if (wsRef.current !== ws || ws.readyState !== WebSocket.OPEN) return;
      try {
        ws.send(JSON.stringify({ type: "ping" }));
      } catch {}
      // Only enforce the timeout once the server has proven it answers pings (older backends don't).
      if (pongSeenRef.current && Date.now() - lastServerMsgAtRef.current > HEARTBEAT_DEAD_MS) {
        logger.warn("[RoleplaySession] No server traffic: treating the connection as lost");
        handleSocketLostRef.current(ws);
      }
    }, HEARTBEAT_INTERVAL_MS);
  };

  /** Open the realtime socket (initial connect or resume) and send the handshake. */
  const openSocket = async (
    createdSessionId: string,
    resume: boolean,
    prefetchedToken?: Promise<string | null | undefined>
  ): Promise<WebSocket> => {
    const token = await (prefetchedToken ?? getFirebaseToken());
    const wsProtocol = EXPO_API_URL.startsWith("https") ? "wss:" : "ws:";
    const host = EXPO_API_URL.replace(/^https?:\/\//, "").replace(/\/$/, "");
    const wsUrl = `${wsProtocol}//${host}/api/roleplay/realtime?token=${token}`;

    logger.info(`[RoleplaySession] ${resume ? "Reconnecting" : "Connecting"} WS:`, maskUrl(wsUrl));

    return new Promise<WebSocket>((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      const fail = (err: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(connectTimer);
        if (wsRef.current === ws) wsRef.current = null;
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        try {
          ws.close();
        } catch {}
        reject(err);
      };
      // A black-holed network never errors: give up so the user (or retry loop) is not stuck.
      const connectTimer = setTimeout(() => fail(new Error("WebSocket connect timeout")), CONNECT_TIMEOUT_MS);

      ws.onopen = () => {
        if (settled) return;
        settled = true;
        clearTimeout(connectTimer);
        logger.info("[RoleplaySession] WS connection opened");

        ws.send(
          JSON.stringify({
            scenarioTitle: scenario.title,
            scenarioRole: scenario.role,
            userRole: scenario.userRole || "Learner",
            initialPrompt: scenario.initialPrompt,
            learnerBrief: scenario.learnerBrief,
            tone: scenario.tone || "Neutral",
            employeeId,
            sessionId: createdSessionId,
            voiceGender,
            provider: config?.engine || "gemini",
            // Resume: same session, no new opening line, AI re-seeded from what was already said.
            resume: resume || undefined,
            resumeTranscript: resume ? toApiTranscript(freezeAll(transcriptRef.current)) : undefined,
          })
        );
        resolve(ws);
      };
      ws.onmessage = handleSocketMessage;
      ws.onerror = (e) => {
        logger.error("[RoleplaySession] WS Error:", e);
        fail(e); // after open this is a no-op; onclose follows and reports the loss
      };
      ws.onclose = () => {
        if (!settled) fail(new Error("WebSocket closed before open"));
        else handleSocketLostRef.current(ws);
      };
    });
  };

  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  /** Try to rejoin the SAME session a few times so the conversation continues undisturbed. */
  const startReconnect = async () => {
    if (reconnectingRef.current) return;
    reconnectingRef.current = true;
    try {
      for (let i = 0; i < MAX_RECONNECT_ATTEMPTS; i++) {
        dispatch({ type: "RECONNECT_ATTEMPT", attempt: i + 1 });
        await sleep(RECONNECT_DELAYS_MS[i]);
        const current = sessionRef.current;
        if (isEndingSessionRef.current || (current.phase !== "reconnecting" && i > 0)) return;
        if (!current.sessionId) break;
        try {
          const ws = await openSocket(current.sessionId, true);
          if (isEndingSessionRef.current) {
            closeSocket();
            return;
          }
          silentTurnsRef.current = 0;
          turnHadAudioRef.current = false;
          skipAudioCheckRef.current = false;
          dispatch({ type: "CONNECTED" });
          startHeartbeat(ws);
          logger.info("[RoleplaySession] Reconnected to the same session");
          return;
        } catch (err) {
          logger.warn(`[RoleplaySession] Reconnect attempt ${i + 1} failed:`, err);
        }
      }
      if (!isEndingSessionRef.current) dispatch({ type: "RECONNECT_FAILED" });
    } finally {
      reconnectingRef.current = false;
    }
  };

  const handleSocketLost = (ws: WebSocket) => {
    if (wsRef.current !== ws) return; // an older socket we already replaced
    if (isEndingSessionRef.current) return;
    logger.warn("[RoleplaySession] Connection lost");
    stopHeartbeat();
    const wasLive = sessionRef.current.phase === "live";
    closeSocket();
    botAudioQueueRef.current?.clear();
    dispatch({ type: "CONNECTION_LOST" });
    if (wasLive) startReconnect();
  };
  handleSocketLostRef.current = handleSocketLost;

  // ── Start Session & Initialize WebSocket (triggered by "Ready to Start?" modal) ──
  const handleStartSession = async () => {
    if (startingRef.current || sessionRef.current.phase !== "ready") return;
    startingRef.current = true;
    dispatch({ type: "START_REQUESTED" });
    isEndingSessionRef.current = false;
    const t0 = Date.now();
    const lap = (label: string) => logger.info(`[RoleplaySession] start +${Date.now() - t0}ms ${label}`);
    try {
      if (!(await ensureMediaPermissions())) {
        dispatch({ type: "START_FAILED", reason: "permission_denied" });
        return;
      }

      if (!scenario?.scenario_id) {
        Alert.alert("Error", "No scenario selected.");
        dispatch({ type: "START_FAILED", reason: "no_scenario" });
        return;
      }

      lap("permissions ok");

      // 1. Create the backend session record. The auth token is fetched at the same time
      // (instead of after it) so the socket can open the moment the session exists.
      const tokenPromise = getFirebaseToken();
      tokenPromise.catch(() => {});
      const sessionRes = await createRoleplaySession(employeeId, scenario);
      lap("session created");
      const createdSessionId = sessionRes?.id;
      if (!createdSessionId) {
        Alert.alert("Session Error", "Could not create roleplay session. Please try again.");
        dispatch({ type: "START_FAILED", reason: "session_create_failed" });
        return;
      }
      dispatch({ type: "SESSION_CREATED", sessionId: createdSessionId });

      // 2. Connect. The opening line arrives as a streamed caption from the backend.
      const ws = await openSocket(createdSessionId, false, tokenPromise);
      lap("socket open");
      silentTurnsRef.current = 0;
      turnHadAudioRef.current = false;
      skipAudioCheckRef.current = false;
      dispatch({ type: "CONNECTED" });
      startHeartbeat(ws);
    } catch (err) {
      logger.error("[RoleplaySession] Setup Error:", err);
      closeSocket();
      dispatch({ type: "START_FAILED", reason: "connect_failed" });
      Alert.alert("Connection Failed", "Unable to connect to roleplay service. Please try again.");
    } finally {
      startingRef.current = false;
    }
  };

  // Cleanup on unmount
  useEffect(() => {
    isEndingSessionRef.current = false;
    return () => {
      teardown();
    };
  }, [teardown]);


  // Speaking Pulse Animation effect
  useEffect(() => {
    if (isBotSpeaking) {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.15, duration: 400, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 400, useNativeDriver: true }),
        ])
      ).start();
    } else {
      pulseAnim.setValue(1);
    }
  }, [isBotSpeaking]);

  // Toggle Camera View
  const handleToggleCamera = async () => {
    if (!isCameraOn) {
      if (!permission?.granted) {
        const res = await withSystemPrompt(() => requestPermission());
        if (!res.granted) {
          Alert.alert(
            "Camera access is off",
            "Turn on camera access in Settings to see yourself during practice.",
            [
              { text: "Cancel", style: "cancel" },
              { text: "Open Settings", onPress: () => Linking.openSettings() },
            ]
          );
          return;
        }
      }
      setIsCameraOn(true);
    } else {
      setIsCameraOn(false);
    }
  };

  // End Call button / back press: ask first. Confirm finishes the session via the effect below.
  const handleEndSession = () => dispatch({ type: "END_REQUESTED" });
  const cancelEndSession = () => dispatch({ type: "END_CANCELLED" });
  const confirmEndSession = () => dispatch({ type: "END_CONFIRMED" });

  // ── Finalize: runs every time the machine enters "finalizing" (first try and each retry) ──
  const elapsedRef = useRef(0);
  elapsedRef.current = elapsedSeconds;
  const audioAlertShownRef = useRef(false);

  useEffect(() => {
    if (phase !== "finalizing") return;

    (async () => {
      // Tell the server we are done so it persists the transcript, then release everything.
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: "end_session" }));
        } catch {}
      }
      teardown();

      if (sessionRef.current.failReason === "audio_missing" && !audioAlertShownRef.current) {
        audioAlertShownRef.current = true;
        Alert.alert(
          "The AI's voice didn't come through",
          "We couldn't get audio from the AI, so we ended the call. We're saving what you practised so far."
        );
      }

      const sid = sessionRef.current.sessionId;
      const finalTranscript = toApiTranscript(freezeAll(transcriptRef.current));
      const elapsed = Math.max(elapsedRef.current, Math.round(elapsedMsRef.current / 1000));
      try {
        if (!sid) throw new Error("No session id to finalize");
        const tFinish = Date.now();
        const result = await finishRoleplaySession(sid, finalTranscript, elapsed);
        logger.info(`[RoleplaySession] report ready in ${Date.now() - tFinish}ms`);

        const rawAssessment = (result as any)?.data || (result as any)?.assessment || result;
        const normalizedAssessment: RoleplayAssessment = {
          id: rawAssessment?.id || `assessment-${sid}`,
          overall_score: rawAssessment?.overall_score ?? rawAssessment?.overallScore ?? 0,
          summary: rawAssessment?.summary || "Roleplay session completed.",
          parameters: rawAssessment?.parameters || [],
          recommendations: rawAssessment?.recommendations || [],
          created_at: rawAssessment?.created_at || new Date().toISOString(),
          // Talk-to-listen ratio and speaking pace, shown in the full report.
          metrics: rawAssessment?.metrics,
        };

        const sessionPayload: RoleplaySession = {
          id: sid,
          employee_id: employeeId,
          scenario_id: scenario?.scenario_id || "",
          scenario_title: scenario?.title || "Roleplay Session",
          scenario_role: scenario?.role || "Learner",
          scenario_difficulty: scenario?.difficulty || "Medium",
          conversation_transcript: finalTranscript,
          started_at: new Date(Date.now() - elapsed * 1000).toISOString(),
          completed_at: new Date().toISOString(),
          duration_seconds: elapsed,
          message_count: finalTranscript.length,
          roleplay_assessments: [normalizedAssessment],
        };

        dispatch({ type: "FINALIZE_SUCCEEDED" });
        navigation.replace(STACK_ROUTES.ROLEPLAY_REPORT as never, {
          session: result?.session || sessionPayload,
          assessment: normalizedAssessment,
          sessionId: sid,
          quick: true,
        });
      } catch (err) {
        logger.error("[RoleplaySession] Finalize failed:", err);
        dispatch({ type: "FINALIZE_FAILED" });
      }
    })();
    // Re-run only when the phase (re)enters "finalizing".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s < 10 ? "0" : ""}${s}`;
  };

  const avatarLetter = userAvatarLetter;
  const isUserActiveSpeaking = isUserSpeaking && isMicOn;
  const showLiveCamera = isCameraOn && isInCall(session) && isFocused;

  // ── AI status: drives both the wave and the pill under the timer ───────────
  const lastEntry = transcript.length > 0 ? transcript[transcript.length - 1] : null;
  const isThinking = isSessionActive && !isBotSpeaking && !isUserSpeaking && lastEntry?.role === "user";
  const waveState: AiVoiceWaveState =
    !isSessionActive || isConnectionLost
      ? "idle"
      : isBotSpeaking
      ? "speaking"
      : isThinking
      ? "thinking"
      : "listening";

  const statusPill = (() => {
    if (isConnecting) return { label: "Connecting…", dot: "#93C5FD" };
    if (isReconnecting) return { label: "Reconnecting…", dot: "#FCD34D" };
    if (isConnectionLost) return { label: "Disconnected", dot: "#FCA5A5" };
    if (isBotSpeaking) return { label: "AI Speaking", dot: "#A78BFA" };
    if (!isMicOn) return { label: "Mic Muted", dot: "#FCA5A5" };
    if (isThinking) return { label: "AI Thinking", dot: "#22D3EE" };
    return { label: "AI Listening", dot: "#A3E635" };
  })();

  // Word-by-word caption: paced to speech while the AI talks, quick catch-up otherwise.
  const revealedCaption = useCaptionReveal(
    lastEntry?.text ?? "",
    `${transcript.length}:${lastEntry?.role ?? ""}`,
    lastEntry?.role !== "user" && isBotSpeaking ? 3 : null
  );
  const captionSpeaker = lastEntry?.role === "user" ? "You" : "AI Role Play";
  const showCaption = captionsOn && captionVisible && !!lastEntry;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />

      <View
        style={[
          styles.screen,
          { paddingTop: Math.max(insets.top, 10) + 8, paddingBottom: Math.max(insets.bottom, 12) + 8 },
        ]}
      >
        {/* ── AI card: timer, status pill, voice wave ───────────────────────── */}
        <View style={styles.aiCard}>
          <View
            style={styles.timerPill}
            accessible
            accessibilityRole="timer"
            accessibilityLabel={`Call time ${formatTimer(elapsedSeconds)}`}
          >
            <View style={styles.redLiveDot} />
            <Text style={styles.timerText}>{formatTimer(elapsedSeconds)}</Text>
          </View>

          <AiVoiceWave state={waveState} height={96} style={styles.wave} />

          <View style={styles.statusPill} accessibilityLiveRegion="polite">
            {/* <View style={[styles.statusDot, { backgroundColor: statusPill.dot }]} /> */}
            <Text style={styles.statusText}>{statusPill.label}</Text>
          </View>
        </View>

        {/* ── User card: camera (or avatar) with captions ───────────────────── */}
        <View style={styles.userCard}>
          {showLiveCamera ? (
            <CameraView style={StyleSheet.absoluteFill} facing="front" />
          ) : (
            <LinearGradient
              colors={isUserActiveSpeaking ? ["#064E3B", "#0F172A"] : ["#1E293B", "#0B0F19"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.cameraOff}
            >
              <AvatarRippleRings
                isSpeaking={isUserActiveSpeaking}
                isListening={false}
                color={isUserActiveSpeaking ? "rgba(52, 211, 153, 0.4)" : "rgba(148, 163, 184, 0.14)"}
                ringSize={112}
              >
                <View
                  style={[
                    styles.avatarContainer,
                    { borderColor: isUserActiveSpeaking ? "#6EE7B7" : "#94A3B8" },
                  ]}
                >
                  <View style={styles.avatarInner}>
                    <Text
                      style={[
                        styles.avatarLetter,
                        { color: isUserActiveSpeaking ? "#047857" : "#334155" },
                      ]}
                    >
                      {avatarLetter}
                    </Text>
                  </View>
                </View>
              </AvatarRippleRings>
              <View style={styles.cameraOffLabel}>
                <MaterialCommunityIcons name="video-off-outline" size={15} color="#CBD5E1" />
                <Text style={styles.cameraOffText}>Camera off</Text>
              </View>
            </LinearGradient>
          )}

          {isConnectionLost ? (
            <View style={styles.connectionBanner} accessibilityLiveRegion="polite">
              <MaterialCommunityIcons
                name={isReconnecting ? "wifi-sync" : "wifi-off"}
                size={16}
                color="#FDE68A"
                style={{ marginRight: 8 }}
              />
              <Text style={styles.connectionBannerText}>
                {isReconnecting
                  ? `Connection lost. Reconnecting (${session.reconnectAttempt}/${MAX_RECONNECT_ATTEMPTS})...`
                  : "Connection lost. End the call to get your report."}
              </Text>
            </View>
          ) : null}

          {/* Captions: translucent bar, current turn only. */}
          {showCaption && lastEntry ? (
            <View
              style={[styles.captionBar, { maxHeight: Math.round(winHeight * 0.26) }]}
              pointerEvents="none"
              accessible
              accessibilityLabel={`${captionSpeaker}: ${lastEntry.text}`}
            >
              <Text
                style={[
                  styles.captionSpeaker,
                  { color: lastEntry.role === "user" ? "#C7D2FE" : "#99F6E4" },
                ]}
              >
                {captionSpeaker}
              </Text>
              <ScrollView
                ref={captionScrollRef}
                scrollEnabled={false}
                showsVerticalScrollIndicator={false}
                onContentSizeChange={() => captionScrollRef.current?.scrollToEnd({ animated: false })}
              >
                <Text
                  style={[
                    styles.captionText,
                    { fontSize: captionFontSize, lineHeight: Math.round(captionFontSize * 1.4) },
                  ]}
                >
                  {revealedCaption}
                </Text>
              </ScrollView>
            </View>
          ) : null}
        </View>

        {/* ── Control dock: camera, mic, captions, end call ─────────────────── */}
        <View style={styles.dock}>
          <TouchableOpacity
            onPress={handleToggleCamera}
            style={[styles.dockBtn, !isCameraOn && styles.dockBtnOff]}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={isCameraOn ? "Turn camera off" : "Turn camera on"}
            accessibilityState={{ selected: isCameraOn }}
          >
            <MaterialCommunityIcons
              name={isCameraOn ? "video-outline" : "video-off-outline"}
              size={24}
              color={isCameraOn ? "#FFFFFF" : "#0F172A"}
            />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setIsMicOn(!isMicOn)}
            style={[styles.dockBtn, !isMicOn && styles.dockBtnOff]}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={isMicOn ? "Mute microphone" : "Unmute microphone"}
            accessibilityState={{ selected: isMicOn }}
          >
            <MaterialCommunityIcons
              name={isMicOn ? "microphone" : "microphone-off"}
              size={24}
              color={isMicOn ? "#FFFFFF" : "#0F172A"}
            />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setCaptionsOn((v) => !v)}
            style={[styles.dockBtn, captionsOn && styles.dockBtnCaptionsOn]}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={captionsOn ? "Turn captions off" : "Turn captions on"}
            accessibilityState={{ selected: captionsOn }}
          >
            <MaterialCommunityIcons
              name={captionsOn ? "closed-caption" : "closed-caption-outline"}
              size={26}
              color={captionsOn ? "#0F172A" : "#FFFFFF"}
            />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={handleEndSession}
            style={styles.endBtn}
            activeOpacity={0.85}
            disabled={isGeneratingAssessment}
            accessibilityRole="button"
            accessibilityLabel="End call"
          >
            {isGeneratingAssessment ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <MaterialCommunityIcons name="phone-hangup" size={22} color="#FFFFFF" />
                <Text style={styles.endBtnText} numberOfLines={1}>
                  End Call
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* ── Ready to Start? Prompt Modal ───────────────── */}
      <Modal
        visible={isReadyPromptVisible && !isGeneratingAssessment}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={handleCancelPrompt}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.promptCard}>

            {/* Glowing Hero Icon Badge */}
            <View style={styles.promptIconOuterRing}>
              <View style={styles.promptIconCircle}>
                <MaterialCommunityIcons name="account-voice" size={30} color="#FFFFFF" />
              </View>
            </View>

            {/* Status Pill */}
            <View style={styles.promptStatusPill}>
              <MaterialCommunityIcons name="robot-outline" size={14} color="#047857" />
              <Text style={styles.promptStatusText}>AI practice partner</Text>
            </View>

            {/* Title */}
            <Text style={styles.promptTitle} accessibilityRole="header">
              Ready to practice?
            </Text>

            {/* Scenario Subtitle */}
            <Text style={styles.promptScenarioTitle} numberOfLines={1}>
              {scenario?.title || "Sales & Communication Roleplay"}
            </Text>

            {/* Flow Description */}
            <Text style={styles.promptBody}>
              The AI will greet you first. When it finishes, respond naturally, as you would on a real call. Your voice is processed by an AI service to run the conversation and score it.
            </Text>

            {/* Pre-Flight Environment Checklist */}
            <View style={styles.promptChecklistCard}>
              <View style={styles.checkItem}>
                <View style={styles.checkIconBox}>
                  <MaterialCommunityIcons name="wifi-check" size={16} color="#4F46E5" />
                </View>
                <View style={styles.checkTextBox}>
                  <Text style={styles.checkTitle}>High-Speed Internet Zone</Text>
                  <Text style={styles.checkSub}>Fast, stable network for zero speech lag</Text>
                </View>
              </View>

              <View style={styles.checkDivider} />

              <View style={styles.checkItem}>
                <View style={styles.checkIconBox}>
                  <MaterialCommunityIcons name="volume-off" size={16} color="#4F46E5" />
                </View>
                <View style={styles.checkTextBox}>
                  <Text style={styles.checkTitle}>Quiet & Closed Space</Text>
                  <Text style={styles.checkSub}>Low ambient noise so the AI captures your voice</Text>
                </View>
              </View>
            </View>

            {/* Start Button */}
            <TouchableOpacity
              style={[styles.promptActionBtn, isStartingSession && styles.promptActionBtnDisabled]}
              onPress={handleStartSession}
              activeOpacity={0.85}
              disabled={isStartingSession}
            >
              {isStartingSession ? (
                <View style={styles.startingRow}>
                  <ActivityIndicator size="small" color="#FFFFFF" style={{ marginRight: 8 }} />
                  <Text style={styles.promptActionBtnText}>Connecting to AI...</Text>
                </View>
              ) : (
                <View style={styles.startingRow}>
                  <MaterialCommunityIcons name="play-circle" size={20} color="#FFFFFF" style={{ marginRight: 8 }} />
                  <Text style={styles.promptActionBtnText}>Start Conversation</Text>
                </View>
              )}
            </TouchableOpacity>

            {/* Subtle Cancel / Go Back */}
            <TouchableOpacity
              style={styles.promptSecondaryBtn}
              onPress={handleCancelPrompt}
              activeOpacity={0.7}
              disabled={isStartingSession}
            >
              <Text style={styles.promptSecondaryBtnText}>Not Now</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ── End call confirmation (turns into a "scoring" state once confirmed) ─── */}
      <ConfirmSheet
        visible={isEndModalVisible}
        icon="phone-hangup"
        title="End this call?"
        body="Your conversation will be scored and you'll see your results right away."
        primaryLabel="End Call & See Results"
        onPrimary={confirmEndSession}
        secondaryLabel="Keep Practicing"
        onSecondary={cancelEndSession}
        busy={isGeneratingAssessment}
      />

      {/* ── Report failed: keep the conversation, let the user retry or leave ──── */}
      <ConfirmSheet
        visible={phase === "finalize_failed"}
        icon="cloud-alert"
        title="We couldn't create your report"
        body="Your conversation is saved. Check your connection and try again, or leave without a report."
        primaryLabel="Try Again"
        onPrimary={() => dispatch({ type: "RETRY_FINALIZE" })}
        secondaryLabel="Leave Without Report"
        onSecondary={() => dispatch({ type: "DISCARD" })}
      />

      {/* ── Assessment Loading Overlay ────────────────────────────────────────── */}
      {isGeneratingAssessment && !isEndModalVisible && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="large" color="#6366F1" />
          <Text style={styles.loadingText}>Generating evaluation report...</Text>
          <Text style={styles.loadingSubtext}>Please wait while AI analyzes your roleplay session.</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0B0F19",
  },

  // ── Call layout: AI card / user card / control dock ────────────────────────
  screen: {
    flex: 1,
    paddingHorizontal: 16,
    gap: 12,
  },
  aiCard: {
    alignItems: "center",
    paddingTop: 12,
    paddingBottom: 8,
    borderRadius: 28,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
    overflow: "hidden",
  },
  timerPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 12,
    minHeight: 28,
    borderRadius: 14,
    backgroundColor: "rgba(0, 0, 0, 0.35)",
  },
  redLiveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#EF4444",
  },
  timerText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginTop: 8,
    paddingHorizontal: 12,
    minHeight: 30,
    // borderRadius: 15,
    // backgroundColor: "rgba(255, 255, 255, 0.1)",
    // borderWidth: 1,
    // borderColor: "rgba(255, 255, 255, 0.14)",
  },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { color: "#F1F5F9", fontSize: 13, fontWeight: "600" },
  wave: { marginTop: 4 },

  userCard: {
    flex: 1,
    borderRadius: 28,
    overflow: "hidden",
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.1)",
  },
  cameraOff: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  cameraOffLabel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 4,
  },
  cameraOffText: { color: "#CBD5E1", fontSize: 14, fontWeight: "600" },
  avatarContainer: {
    width: 92,
    height: 92,
    borderRadius: 46,
    borderWidth: 3,
    padding: 3,
    justifyContent: "center",
    alignItems: "center",
  },
  avatarInner: {
    flex: 1,
    alignSelf: "stretch",
    borderRadius: 44,
    backgroundColor: "#F1F5F9",
    justifyContent: "center",
    alignItems: "center",
  },
  avatarLetter: { fontSize: 38, fontWeight: "800" },

  connectionBanner: {
    position: "absolute",
    top: 12,
    left: 12,
    right: 12,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: "rgba(120, 53, 15, 0.85)",
  },
  connectionBannerText: { flex: 1, color: "#FEF3C7", fontSize: 13, fontWeight: "600" },

  captionBar: {
    position: "absolute",
    left: 12,
    right: 12,
    bottom: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: "rgba(11, 15, 25, 0.72)",
  },
  captionSpeaker: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.4,
    marginBottom: 3,
  },
  captionText: { color: "#F8FAFC", fontWeight: "500" },

  dock: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderRadius: 40,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  dockBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "rgba(255, 255, 255, 0.16)",
    justifyContent: "center",
    alignItems: "center",
  },
  dockBtnOff: { backgroundColor: "#FFFFFF" },
  dockBtnCaptionsOn: { backgroundColor: "#22D3EE" },
  endBtn: {
    flex: 1,
    minWidth: 96,
    height: 52,
    borderRadius: 26,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#DC2626",
  },
  endBtnText: { color: "#FFFFFF", fontSize: 16, fontWeight: "700" },

  // ── Ready to Start? Prompt Modal ───────────────────────────────────────────
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.72)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  promptCard: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 14,
    alignItems: "center",
    position: "relative",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.25,
    shadowRadius: 24,
    elevation: 12,
  },
  promptCloseBtn: {
    position: "absolute",
    top: 14,
    right: 14,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 10,
  },
  promptIconOuterRing: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: "#EEF2FF",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  promptIconCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: "#4F46E5",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#4F46E5",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 5,
  },
  promptStatusPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ECFDF5",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#A7F3D0",
    gap: 6,
    marginBottom: 8,
  },
  promptStatusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: "#10B981",
  },
  promptStatusText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#047857",
  },
  promptTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: "#0F172A",
    textAlign: "center",
    marginBottom: 2,
  },
  promptScenarioTitle: {
    fontSize: 13,
    fontWeight: "600",
    color: "#4F46E5",
    textAlign: "center",
    marginBottom: 8,
    paddingHorizontal: 8,
  },
  promptBody: {
    fontSize: 14,
    color: "#475569",
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 14,
    paddingHorizontal: 4,
  },
  promptChecklistCard: {
    width: "100%",
    backgroundColor: "#F8FAFC",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 12,
    marginBottom: 16,
    gap: 8,
  },
  checkItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  checkIconBox: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: "#EEF2FF",
    alignItems: "center",
    justifyContent: "center",
  },
  checkTextBox: {
    flex: 1,
  },
  checkTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: "#1E293B",
  },
  checkSub: {
    fontSize: 13,
    color: "#475569",
    marginTop: 1,
  },
  checkDivider: {
    height: 1,
    backgroundColor: "#EDF2F7",
  },
  promptActionBtn: {
    width: "100%",
    height: 48,
    backgroundColor: "#4F46E5",
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#4F46E5",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
    marginBottom: 4,
  },
  promptActionBtnDisabled: {
    opacity: 0.75,
  },
  promptActionBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "700",
  },
  startingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  promptSecondaryBtn: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  promptSecondaryBtnText: {
    color: "#475569",
    fontSize: 15,
    fontWeight: "600",
  },

  // ── Loading Overlay ────────────────────────────────────────────────────────
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(11, 15, 25, 0.85)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
    zIndex: 100,
  },
  loadingText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "700",
    marginTop: 16,
  },
  loadingSubtext: {
    color: "#94A3B8",
    fontSize: 13,
    marginTop: 6,
    textAlign: "center",
  },
});
