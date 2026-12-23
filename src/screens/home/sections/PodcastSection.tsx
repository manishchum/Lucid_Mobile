import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  PanResponder,
  ScrollView,
  Modal,
  FlatList,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useTenant } from "../../../contex/TenantContext";
import { usePodcastPlayer } from "../../../contex/PodcastPlayerContext";
import { useIsFocused } from "@react-navigation/native";

// ─── Types ────────────────────────────────────────────────────────────────────

type LanguageCode = "en" | "hi" | "ta" | "te" | "mr" | "bn";

interface LanguageOption {
  code: LanguageCode;
  label: string;
  audioUrlKey: keyof PodcastSectionProps;
  timelineKey: keyof PodcastSectionProps;
}

// All supported languages — add more here as the backend exposes new audio URLs.
// The component auto-hides any language whose audioUrlKey prop is null/undefined.
const ALL_LANGUAGES: LanguageOption[] = [
  {
    code: "en",
    label: "English",
    audioUrlKey: "audioUrl",
    timelineKey: "podcastTimeline",
  },
  {
    code: "hi",
    label: "Hindi",
    audioUrlKey: "audioUrlHindi",
    timelineKey: "podcastTimelineHindi",
  },
  {
    code: "ta",
    label: "Tamil",
    audioUrlKey: "audioUrlTamil",
    timelineKey: "podcastTimelineTamil",
  },
  {
    code: "te",
    label: "Telugu",
    audioUrlKey: "audioUrlTelugu",
    timelineKey: "podcastTimelineTelugu",
  },
  {
    code: "mr",
    label: "Marathi",
    audioUrlKey: "audioUrlMarathi",
    timelineKey: "podcastTimelineMarathi",
  },
  {
    code: "bn",
    label: "Bengali",
    audioUrlKey: "audioUrlBengali",
    timelineKey: "podcastTimelineBengali",
  },
];

interface TranscriptEntry {
  speaker: string;
  text: string;
  startSec: number;
  endSec: number;
}

interface PodcastSectionProps {
  moduleId?: string;
  title?: string;
  isExpanded: boolean;
  onToggle: () => void;
  lang?: string;
  // English (always present)
  audioUrl?: string | null;
  podcastTimeline?: string | null;
  transcript?: string | null;
  // Regional — shown automatically when backend provides the URL
  audioUrlHindi?: string | null;
  podcastTimelineHindi?: string | null;
  audioUrlTamil?: string | null;
  podcastTimelineTamil?: string | null;
  audioUrlTelugu?: string | null;
  podcastTimelineTelugu?: string | null;
  audioUrlMarathi?: string | null;
  podcastTimelineMarathi?: string | null;
  audioUrlBengali?: string | null;
  podcastTimelineBengali?: string | null;
  // Legacy prop — still accepted so existing callers don't break
  audioUrlHinglish?: string | null;
  podcastTimelineHinglish?: string | null;
}

import { ALL_LANGUAGES as GLOBAL_LANGUAGES } from "../../../components/content/ModuleLanguageSelector";

const getLanguageName = (code?: string): string => {
  if (!code) return "selected language";
  const found = GLOBAL_LANGUAGES.find((l) => l.code.toLowerCase() === code.toLowerCase());
  if (found) return found.englishName || found.label;
  const localFound = ALL_LANGUAGES.find((l) => l.code.toLowerCase() === code.toLowerCase());
  return localFound?.label || code;
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatTime(millis: number): string {
  if (!millis || isNaN(millis)) return "0:00";
  const totalSec = Math.floor(millis / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${sec.toString().padStart(2, "0")}`;
}

function parseTimeline(raw: string | null | undefined): TranscriptEntry[] {
  if (!raw) return [];
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

const SPEAKER_COLORS: Record<
  string,
  { bg: string; text: string; border: string }
> = {
  sarah: { bg: "#F0F9FF", text: "#0369A1", border: "#BAE6FD" },
  mark: { bg: "#F0FDF4", text: "#166534", border: "#BBF7D0" },
  pooja: { bg: "#FDF4FF", text: "#7E22CE", border: "#E9D5FF" },
  rahul: { bg: "#FFF7ED", text: "#C2410C", border: "#FED7AA" },
};

function speakerColors(speaker: string) {
  return (
    SPEAKER_COLORS[speaker.toLowerCase()] ?? {
      bg: "#F8FAFC",
      text: "#475569",
      border: "#E2E8F0",
    }
  );
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function PodcastSection({
  moduleId,
  title,
  isExpanded,
  onToggle,
  lang,
  audioUrl,
  audioUrlHindi,
  podcastTimeline,
  podcastTimelineHindi,
  transcript,
  // Regional
  audioUrlTamil,
  podcastTimelineTamil,
  audioUrlTelugu,
  podcastTimelineTelugu,
  audioUrlMarathi,
  podcastTimelineMarathi,
  audioUrlBengali,
  podcastTimelineBengali,
  // Legacy compat
  audioUrlHinglish,
  podcastTimelineHinglish,
}: PodcastSectionProps) {
  const activeAudioUrl = useMemo(() => {
    if (lang === "hi" && (audioUrlHindi || audioUrlHinglish))
      return audioUrlHindi ?? audioUrlHinglish;
    if (lang === "ta" && audioUrlTamil) return audioUrlTamil;
    if (lang === "te" && audioUrlTelugu) return audioUrlTelugu;
    if (lang === "mr" && audioUrlMarathi) return audioUrlMarathi;
    if (lang === "bn" && audioUrlBengali) return audioUrlBengali;
    return audioUrl ?? audioUrlHindi ?? audioUrlHinglish ?? null;
  }, [
    lang,
    audioUrl,
    audioUrlHindi,
    audioUrlHinglish,
    audioUrlTamil,
    audioUrlTelugu,
    audioUrlMarathi,
    audioUrlBengali,
  ]);

  const isAudioAvailableInSelectedLang = useMemo(() => {
    if (!lang || lang === "en") return true;
    if (lang === "hi") return !!(audioUrlHindi || audioUrlHinglish);
    if (lang === "ta") return !!audioUrlTamil;
    if (lang === "te") return !!audioUrlTelugu;
    if (lang === "mr") return !!audioUrlMarathi;
    if (lang === "bn") return !!audioUrlBengali;
    return false;
  }, [
    lang,
    audioUrlHindi,
    audioUrlHinglish,
    audioUrlTamil,
    audioUrlTelugu,
    audioUrlMarathi,
    audioUrlBengali,
  ]);

  const rawTimeline = useMemo(() => {
    if (lang === "hi" && (podcastTimelineHindi || podcastTimelineHinglish))
      return podcastTimelineHindi ?? podcastTimelineHinglish;
    if (lang === "ta" && podcastTimelineTamil) return podcastTimelineTamil;
    if (lang === "te" && podcastTimelineTelugu) return podcastTimelineTelugu;
    if (lang === "mr" && podcastTimelineMarathi) return podcastTimelineMarathi;
    if (lang === "bn" && podcastTimelineBengali) return podcastTimelineBengali;
    return (
      podcastTimeline ??
      podcastTimelineHindi ??
      podcastTimelineHinglish ??
      null
    );
  }, [
    lang,
    podcastTimeline,
    podcastTimelineHindi,
    podcastTimelineHinglish,
    podcastTimelineTamil,
    podcastTimelineTelugu,
    podcastTimelineMarathi,
    podcastTimelineBengali,
  ]);

  const {
    activeTrackInfo,
    isPlaying,
    isLoading,
    positionMillis,
    durationMillis,
    playPodcast,
    switchTrackAudio,
    togglePlayPause,
    seekTo,
    setAccordionExpanded,
  } = usePodcastPlayer();

  const isCurrentTrackActive = useMemo(() => {
    if (!activeTrackInfo) return false;
    if (moduleId && activeTrackInfo.moduleId && activeTrackInfo.moduleId === moduleId) {
      return true;
    }
    if (activeAudioUrl && activeTrackInfo.audioUrl === activeAudioUrl) {
      return true;
    }
    const allUrls = [
      audioUrl,
      audioUrlHindi,
      audioUrlHinglish,
      audioUrlTamil,
      audioUrlTelugu,
      audioUrlMarathi,
      audioUrlBengali,
    ].filter(Boolean);
    if (allUrls.includes(activeTrackInfo.audioUrl)) {
      return true;
    }
    return false;
  }, [
    activeTrackInfo,
    activeAudioUrl,
    moduleId,
    audioUrl,
    audioUrlHindi,
    audioUrlHinglish,
    audioUrlTamil,
    audioUrlTelugu,
    audioUrlMarathi,
    audioUrlBengali,
  ]);

  const isThisPlaying = isCurrentTrackActive && isPlaying;
  const isThisLoading = isCurrentTrackActive && isLoading;
  const thisPositionMillis = isCurrentTrackActive ? positionMillis : 0;
  const thisDurationMillis = isCurrentTrackActive ? durationMillis : 0;
  const thisProgressRatio =
    thisDurationMillis > 0 ? thisPositionMillis / thisDurationMillis : 0;
  const thisRemainingMillis = Math.max(
    0,
    thisDurationMillis - thisPositionMillis,
  );

  const isFocused = useIsFocused();

  // Keep miniplayer hidden whenever this podcast accordion is open and focused
  useEffect(() => {
    if (isFocused && isExpanded && isCurrentTrackActive) {
      setAccordionExpanded(true);
    } else {
      setAccordionExpanded(false);
    }
    return () => {
      setAccordionExpanded(false);
    };
  }, [isExpanded, isCurrentTrackActive, isFocused, setAccordionExpanded]);

  // Seamless Language Switch Listener
  const prevLangRef = useRef(lang);
  const prevAudioUrlRef = useRef(activeAudioUrl);

  useEffect(() => {
    if (isCurrentTrackActive && activeTrackInfo) {
      const langChanged = lang !== prevLangRef.current;
      const urlChanged = activeAudioUrl !== prevAudioUrlRef.current;

      if ((langChanged || urlChanged) && activeAudioUrl) {
        prevLangRef.current = lang;
        prevAudioUrlRef.current = activeAudioUrl;

        const isFallback = !isAudioAvailableInSelectedLang;
        const langName = getLanguageName(lang);
        const fallbackNotice = isFallback
          ? `Podcast is not available in ${langName}. Playing in English.`
          : null;

        switchTrackAudio({
          moduleId,
          audioUrl: activeAudioUrl,
          title: title ?? "Podcast Lesson",
          rawTimeline,
          transcript,
          lang,
          isFallbackLang: isFallback,
          fallbackNotice,
        });
      }
    } else {
      prevLangRef.current = lang;
      prevAudioUrlRef.current = activeAudioUrl;
    }
  }, [
    lang,
    activeAudioUrl,
    isCurrentTrackActive,
    activeTrackInfo,
    moduleId,
    title,
    rawTimeline,
    transcript,
    isAudioAvailableInSelectedLang,
    switchTrackAudio,
  ]);

  const [showTranscript, setShowTranscript] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const progressBarWidth = useRef(0);
  const transcriptScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const itemHeights = useRef<Record<number, number>>({});
  const itemOffsets = useRef<Record<number, number>>({});

  const entries = parseTimeline(rawTimeline);

  // ── Sync active transcript line ──────────────────────────────────────────
  useEffect(() => {
    if (!isThisPlaying || entries.length === 0) {
      if (!isCurrentTrackActive) setActiveIndex(-1);
      return;
    }
    const posSec = thisPositionMillis / 1000;
    const idx = entries.findIndex(
      (e) => posSec >= e.startSec && posSec < e.endSec,
    );
    if (idx !== -1 && idx !== activeIndex) setActiveIndex(idx);
  }, [thisPositionMillis, isThisPlaying, entries, activeIndex, isCurrentTrackActive]);

  // ── Auto-scroll transcript to active line ────────────────────────────────
  useEffect(() => {
    if (!showTranscript || activeIndex < 0) return;
    const offset = itemOffsets.current[activeIndex];
    if (offset !== undefined) {
      transcriptScrollRef.current?.scrollTo({
        y: Math.max(0, offset - 60),
        animated: true,
      });
    }
  }, [activeIndex, showTranscript]);

  const handlePlayPause = async () => {
    if (!activeAudioUrl) return;
    if (!isCurrentTrackActive || activeTrackInfo?.audioUrl !== activeAudioUrl) {
      const isFallback = !isAudioAvailableInSelectedLang;
      const langName = getLanguageName(lang);
      const fallbackNotice = isFallback
        ? `Podcast is not available in ${langName}. Playing in English.`
        : null;

      await playPodcast({
        moduleId,
        audioUrl: activeAudioUrl,
        title: title ?? "Podcast Lesson",
        rawTimeline,
        transcript,
        lang,
        isFallbackLang: isFallback,
        fallbackNotice,
      });
    } else {
      await togglePlayPause();
    }
  };

  const handleSeek = async (ratio: number) => {
    if (!isCurrentTrackActive) return;
    const clamped = Math.max(0, Math.min(1, ratio));
    if (thisDurationMillis > 0) {
      const targetSec = clamped * (thisDurationMillis / 1000);
      await seekTo(targetSec);
    }
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (evt) =>
        handleSeek(evt.nativeEvent.locationX / progressBarWidth.current),
      onPanResponderMove: (evt) =>
        handleSeek(evt.nativeEvent.locationX / progressBarWidth.current),
    }),
  ).current;

  const handleTranscriptTap = async (entry: TranscriptEntry, idx: number) => {
    setActiveIndex(idx);
    if (!activeAudioUrl) return;
    if (!isCurrentTrackActive || activeTrackInfo?.audioUrl !== activeAudioUrl) {
      const isFallback = !isAudioAvailableInSelectedLang;
      const langName = getLanguageName(lang);
      const fallbackNotice = isFallback
        ? `Podcast is not available in ${langName}. Playing in English.`
        : null;

      await playPodcast({
        moduleId,
        audioUrl: activeAudioUrl,
        title: title ?? "Podcast Lesson",
        rawTimeline,
        transcript,
        lang,
        isFallbackLang: isFallback,
        fallbackNotice,
      });
    }
    await seekTo(entry.startSec);
  };

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <View style={styles.card}>
      {/* Header */}
      <TouchableOpacity
        onPress={onToggle}
        style={styles.header}
        activeOpacity={0.7}
      >
        <View style={styles.iconBox}>
          <MaterialCommunityIcons name="headphones" size={22} color="#F59E0B" />
        </View>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.title}>Podcast</Text>
        </View>
        <MaterialCommunityIcons
          name={isExpanded ? "chevron-up" : "chevron-down"}
          size={24}
          color="#94A3B8"
        />
      </TouchableOpacity>

      {isExpanded && (
        <View style={styles.body}>
          {!activeAudioUrl ? (
            <View style={styles.empty}>
              <MaterialCommunityIcons
                name="music-off"
                size={32}
                color="#CBD5E1"
              />
              <Text style={styles.emptyText}>No audio available</Text>
            </View>
          ) : (
            <>
              {/* Fallback Notice Banner when language has no recording */}
              {!isAudioAvailableInSelectedLang && activeAudioUrl && (
                <View style={styles.fallbackNotice}>
                  <MaterialCommunityIcons
                    name="information-outline"
                    size={16}
                    color="#D97706"
                  />
                  <Text style={styles.fallbackNoticeText}>
                    Podcast audio is not available in {getLanguageName(lang)}. Playing in English.
                  </Text>
                </View>
              )}

              {/* Player card */}
              <View style={styles.playerCard}>
                <View
                  style={styles.progressHitSlop}
                  {...panResponder.panHandlers}
                  onLayout={(e) => {
                    progressBarWidth.current = e.nativeEvent.layout.width;
                  }}
                >
                  <View style={styles.track}>
                    <View
                      style={[
                        styles.fill,
                        { width: `${thisProgressRatio * 100}%` as any },
                      ]}
                    />
                  </View>
                  <View
                    style={[
                      styles.thumb,
                      { left: `${thisProgressRatio * 100}%` as any },
                    ]}
                  />
                </View>

                <View style={styles.timeRow}>
                  <Text style={styles.timeText}>
                    {formatTime(thisPositionMillis)}
                  </Text>
                  <Text style={styles.timeText}>
                    −{formatTime(thisRemainingMillis)}
                  </Text>
                </View>

                <View style={styles.controls}>
                  <TouchableOpacity
                    style={styles.skipBtn}
                    onPress={() =>
                      seekTo(Math.max(0, (thisPositionMillis - 15000) / 1000))
                    }
                  >
                    <MaterialCommunityIcons
                      name="rewind-15"
                      size={26}
                      color="#64748B"
                    />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.playBtn}
                    onPress={handlePlayPause}
                    disabled={isThisLoading}
                    activeOpacity={0.85}
                  >
                    {isThisLoading ? (
                      <ActivityIndicator color="white" size="small" />
                    ) : (
                      <MaterialCommunityIcons
                        name={isThisPlaying ? "pause" : "play"}
                        size={30}
                        color="white"
                      />
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.skipBtn}
                    onPress={() =>
                      seekTo(Math.min(thisDurationMillis / 1000, (thisPositionMillis + 15000) / 1000))
                    }
                  >
                    <MaterialCommunityIcons
                      name="fast-forward-15"
                      size={26}
                      color="#64748B"
                    />
                  </TouchableOpacity>
                </View>
              </View>

              {/* Live Transcript toggle */}
              {entries.length > 0 && (
                <TouchableOpacity
                  style={styles.transcriptToggle}
                  onPress={() => setShowTranscript((v) => !v)}
                  activeOpacity={0.8}
                >
                  <MaterialCommunityIcons
                    name="text-box-outline"
                    size={18}
                    color="#4338CA"
                  />
                  <Text style={styles.transcriptToggleLabel}>
                    Live Transcript
                  </Text>
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>
                      {showTranscript ? "Hide" : "Show"}
                    </Text>
                  </View>
                  <MaterialCommunityIcons
                    name={showTranscript ? "chevron-up" : "chevron-down"}
                    size={18}
                    color="#4338CA"
                  />
                </TouchableOpacity>
              )}

              {showTranscript && entries.length > 0 && (
                <View style={styles.transcriptPane}>
                  <ScrollView
                    ref={transcriptScrollRef}
                    style={styles.transcriptScroll}
                    showsVerticalScrollIndicator={false}
                    nestedScrollEnabled
                  >
                    {entries.map((entry, idx) => {
                      const isActive = idx === activeIndex;
                      const thisPositionSec = thisPositionMillis / 1000;
                      const isPast = thisPositionSec > entry.endSec && !isActive;
                      const isFuture =
                        thisPositionSec < entry.startSec && !isActive;
                      const colors = speakerColors(entry.speaker);
                      const showSpeakerLabel =
                        idx === 0 || entries[idx - 1].speaker !== entry.speaker;

                      return (
                        <TouchableOpacity
                          key={idx}
                          activeOpacity={0.75}
                          onPress={() => handleTranscriptTap(entry, idx)}
                          onLayout={(e) => {
                            const h = e.nativeEvent.layout.height;
                            itemHeights.current[idx] = h;
                            let offset = 0;
                            for (let i = 0; i < idx; i++)
                              offset += itemHeights.current[i] ?? 0;
                            itemOffsets.current[idx] = offset;
                          }}
                          style={[
                            styles.transcriptItem,
                            isActive && {
                              backgroundColor: colors.bg,
                              borderColor: colors.border,
                              borderWidth: 1.5,
                            },
                            isPast && styles.transcriptItemPast,
                          ]}
                        >
                          {showSpeakerLabel && (
                            <Text
                              style={[
                                styles.speakerLabel,
                                { color: colors.text },
                              ]}
                            >
                              {entry.speaker.charAt(0).toUpperCase() +
                                entry.speaker.slice(1)}
                            </Text>
                          )}
                          <Text
                            style={[
                              styles.transcriptText,
                              isActive && [
                                styles.transcriptTextActive,
                                { color: colors.text },
                              ],
                              isFuture && styles.transcriptTextFuture,
                              isPast && styles.transcriptTextPast,
                            ]}
                          >
                            {entry.text}
                          </Text>
                          {isActive && (
                            <View
                              style={[
                                styles.activeDot,
                                { backgroundColor: colors.text },
                              ]}
                            />
                          )}
                        </TouchableOpacity>
                      );
                    })}
                    <View style={{ height: 24 }} />
                  </ScrollView>
                </View>
              )}
            </>
          )}
        </View>
      )}
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  card: {
    backgroundColor: "white",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    overflow: "hidden",
  },

  header: { flexDirection: "row", alignItems: "center", padding: 16 },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#FFF7ED",
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontSize: 17, fontWeight: "700", color: "#1E293B" },
  subtitle: { fontSize: 13, color: "#64748B", marginTop: 2 },

  body: { paddingHorizontal: 16, paddingBottom: 16 },

  empty: { alignItems: "center", paddingVertical: 32, gap: 10 },
  emptyText: { fontSize: 14, color: "#94A3B8" },

  playerCard: {
    backgroundColor: "#F8FAFC",
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginBottom: 12,
  },
  progressHitSlop: {
    paddingVertical: 12,
    justifyContent: "center",
    marginHorizontal: 2,
  },
  track: {
    height: 5,
    backgroundColor: "#E2E8F0",
    borderRadius: 3,
    overflow: "hidden",
  },
  fill: { height: "100%", backgroundColor: "#F59E0B", borderRadius: 3 },
  thumb: {
    position: "absolute",
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: "#F59E0B",
    top: "50%",
    marginTop: 5,
    marginLeft: -7,
    // shadowColor: "#F59E0B",
    // shadowOpacity: 0.45,
    // shadowRadius: 5,
    // shadowOffset: { width: 0, height: 0 },
    // elevation: 3,
  },
  timeRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 2,
    marginBottom: 18,
  },
  timeText: { fontSize: 12, color: "#94A3B8", fontWeight: "500" },
  controls: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 28,
  },
  skipBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  playBtn: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: "#F59E0B",
    alignItems: "center",
    justifyContent: "center",
    // shadowColor: "#F59E0B",
    // shadowOpacity: 0.4,
    // shadowRadius: 10,
    // shadowOffset: { width: 0, height: 4 },
    // elevation: 5,
  },

  transcriptToggle: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EEF2FF",
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
    gap: 8,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: "#C7D2FE",
  },
  transcriptToggleLabel: {
    flex: 1,
    fontSize: 14,
    fontWeight: "700",
    color: "#4338CA",
  },
  badge: {
    backgroundColor: "#6366F1",
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: "white",
    letterSpacing: 0.3,
  },

  transcriptPane: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    overflow: "hidden",
    backgroundColor: "#FAFBFC",
  },
  transcriptScroll: { maxHeight: 340, paddingHorizontal: 10, paddingTop: 8 },

  transcriptItem: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    marginBottom: 3,
    borderWidth: 1,
    borderColor: "transparent",
    position: "relative",
  },
  transcriptItemPast: { opacity: 0.4 },

  speakerLabel: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.8,
    textTransform: "uppercase",
    marginBottom: 3,
  },
  transcriptText: {
    fontSize: 14,
    lineHeight: 21,
    color: "#475569",
    fontWeight: "400",
  },
  transcriptTextActive: { fontWeight: "600", fontSize: 14.5 },
  transcriptTextFuture: { color: "#94A3B8" },
  transcriptTextPast: { color: "#94A3B8" },

  activeDot: {
    position: "absolute",
    top: 14,
    right: 12,
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  fallbackNotice: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
    gap: 8,
  },
  fallbackNoticeText: {
    flex: 1,
    fontSize: 12,
    color: "#92400E",
    fontWeight: "500",
    lineHeight: 16,
  },
});