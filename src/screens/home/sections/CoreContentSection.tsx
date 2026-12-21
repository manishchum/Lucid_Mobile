import React, { useState, useMemo, useRef, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  useWindowDimensions,
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Linking,
  Platform,
} from "react-native";
import { WebView } from "react-native-webview";
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useVideoPlayer, VideoView } from "expo-video";
import { createAudioPlayer, setAudioModeAsync, AudioPlayer } from "expo-audio";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { simplifyHindiText } from "./HindiSimplifier";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useTenant } from "../../../contex/TenantContext";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import {
  parseHtmlContent,
  resolveMediaSource,
  type CalloutVariant,
  type ContentBlock,
  type InlineRun,
  type MediaItem,
  type ParsedSection,
  type SubHeading,
  type TableData,
} from "../../../utils/playbookParser";

// ─── Media Players ────────────────────────────────────────────────────────────

function MediaVideoPlayer({
  src,
  title,
  description,
  onPlayingChange,
}: {
  src: string;
  title?: string;
  description?: string;
  onPlayingChange: (playing: boolean) => void;
}) {
  const resolved = useMemo(() => resolveMediaSource(src, "video"), [src]);

  if (resolved.kind === "youtube" || resolved.kind === "google-drive") {
    const embedUrl = resolved.embedUrl || resolved.url;
    return (
      <View style={styles.mediaWrapper}>
        <View style={styles.mediaWebViewContainer}>
          <WebView
            source={{ uri: embedUrl }}
            style={styles.mediaWebView}
            allowsFullscreenVideo
            allowsInlineMediaPlayback
            javaScriptEnabled
            domStorageEnabled
            mediaPlaybackRequiresUserAction
            nestedScrollEnabled
          />
        </View>
        {!!title && <Text style={styles.mediaTitle}>{title}</Text>}
        {!!description && (
          <Text style={styles.mediaDescription}>{description}</Text>
        )}
        <TouchableOpacity
          onPress={() => Linking.openURL(resolved.url).catch(() => {})}
          style={styles.externalLinkRow}
          activeOpacity={0.7}
        >
          <MaterialCommunityIcons name="open-in-new" size={14} color="#6366f1" />
          <Text style={styles.externalLinkText}>
            {resolved.kind === "youtube" ? "Watch on YouTube" : "Open in Google Drive"}
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (resolved.kind === "link" || !resolved.url) {
    return (
      <View style={styles.mediaWrapper}>
        <TouchableOpacity
          onPress={() => resolved.url && Linking.openURL(resolved.url).catch(() => {})}
          style={styles.linkCard}
          activeOpacity={0.7}
        >
          <MaterialCommunityIcons name="play-circle-outline" size={24} color="#6366f1" />
          <View style={{ flex: 1 }}>
            <Text style={styles.mediaTitle} numberOfLines={2}>
              {title || "Video Link"}
            </Text>
            <Text style={styles.externalLinkText}>Tap to open video</Text>
          </View>
          <MaterialCommunityIcons name="open-in-new" size={18} color="#64748b" />
        </TouchableOpacity>
        {!!description && (
          <Text style={styles.mediaDescription}>{description}</Text>
        )}
      </View>
    );
  }

  return (
    <DirectVideoPlayer
      src={resolved.url}
      title={title}
      description={description}
      onPlayingChange={onPlayingChange}
    />
  );
}

function DirectVideoPlayer({
  src,
  title,
  description,
  onPlayingChange,
}: {
  src: string;
  title?: string;
  description?: string;
  onPlayingChange: (playing: boolean) => void;
}) {
  const player = useVideoPlayer(src, (p) => {
    p.loop = false;
  });

  useEffect(() => {
    if (!player) return;
    const playingSub = player.addListener("playingChange", (evt: any) => {
      onPlayingChange(evt.isPlaying ?? evt);
    });
    return () => playingSub.remove();
  }, [player, onPlayingChange]);

  return (
    <View style={styles.mediaWrapper}>
      <VideoView
        style={styles.mediaVideo}
        player={player}
        fullscreenOptions={{ enable: true }}
        allowsPictureInPicture
        contentFit="contain"
      />
      {!!title && <Text style={styles.mediaTitle}>{title}</Text>}
      {!!description && (
        <Text style={styles.mediaDescription}>{description}</Text>
      )}
    </View>
  );
}

function ZoomableImageModal({
  visible,
  imageUri,
  title,
  description,
  onClose,
}: {
  visible: boolean;
  imageUri: string;
  title: string;
  description: string;
  onClose: () => void;
}) {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const savedTranslateX = useSharedValue(0);
  const savedTranslateY = useSharedValue(0);

  const resetZoom = () => {
    scale.value = withTiming(1, { duration: 180 });
    savedScale.value = 1;
    translateX.value = withTiming(0, { duration: 180 });
    translateY.value = withTiming(0, { duration: 180 });
    savedTranslateX.value = 0;
    savedTranslateY.value = 0;
  };

  useEffect(() => {
    if (!visible) {
      scale.value = 1;
      savedScale.value = 1;
      translateX.value = 0;
      translateY.value = 0;
      savedTranslateX.value = 0;
      savedTranslateY.value = 0;
    }
  }, [visible, scale, savedScale, translateX, translateY, savedTranslateX, savedTranslateY]);

  const pinchGesture = Gesture.Pinch()
    .onUpdate((e) => {
      const next = Math.max(1, Math.min(4, savedScale.value * e.scale));
      scale.value = next;
    })
    .onEnd(() => {
      if (scale.value <= 1.05) {
        scale.value = withTiming(1);
        savedScale.value = 1;
        translateX.value = withTiming(0);
        translateY.value = withTiming(0);
        savedTranslateX.value = 0;
        savedTranslateY.value = 0;
      } else {
        savedScale.value = scale.value;
      }
    });

  const panGesture = Gesture.Pan()
    .onUpdate((e) => {
      if (scale.value > 1) {
        const maxX = ((screenWidth - 24) * (scale.value - 1)) / 2;
        const maxY = (screenHeight * 0.72 * (scale.value - 1)) / 2;
        translateX.value = Math.max(
          -maxX,
          Math.min(maxX, savedTranslateX.value + e.translationX),
        );
        translateY.value = Math.max(
          -maxY,
          Math.min(maxY, savedTranslateY.value + e.translationY),
        );
      }
    })
    .onEnd(() => {
      savedTranslateX.value = translateX.value;
      savedTranslateY.value = translateY.value;
    });

  const doubleTapGesture = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      if (scale.value > 1.1) {
        scale.value = withTiming(1);
        savedScale.value = 1;
        translateX.value = withTiming(0);
        translateY.value = withTiming(0);
        savedTranslateX.value = 0;
        savedTranslateY.value = 0;
      } else {
        scale.value = withTiming(2.5);
        savedScale.value = 2.5;
      }
    });

  const composedGesture = Gesture.Simultaneous(
    doubleTapGesture,
    pinchGesture,
    panGesture,
  );

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
    ],
  }));

  const stepZoom = (delta: number) => {
    const next = Math.max(1, Math.min(4, savedScale.value + delta));
    scale.value = withTiming(next, { duration: 180 });
    savedScale.value = next;
    if (next <= 1) {
      translateX.value = withTiming(0, { duration: 180 });
      translateY.value = withTiming(0, { duration: 180 });
      savedTranslateX.value = 0;
      savedTranslateY.value = 0;
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <GestureHandlerRootView style={styles.zoomModalBackdrop}>
        <View style={styles.zoomTopBar}>
          <View style={styles.zoomControls}>
            <TouchableOpacity
              style={styles.zoomControlBtn}
              onPress={() => stepZoom(-0.75)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <MaterialCommunityIcons name="minus" size={20} color="#ffffff" />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.zoomControlBtn}
              onPress={resetZoom}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={styles.zoomResetText}>1x</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.zoomControlBtn}
              onPress={() => stepZoom(0.75)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <MaterialCommunityIcons name="plus" size={20} color="#ffffff" />
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.zoomCloseButton}
            onPress={onClose}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <MaterialCommunityIcons name="close" size={24} color="#ffffff" />
          </TouchableOpacity>
        </View>

        <View style={styles.zoomStage}>
          <GestureDetector gesture={composedGesture}>
            <Animated.View style={styles.zoomAnimatedWrap}>
              <Animated.Image
                source={{ uri: imageUri }}
                style={[
                  {
                    width: screenWidth - 24,
                    height: screenHeight * 0.72,
                  },
                  animatedStyle,
                ]}
                resizeMode="contain"
              />
            </Animated.View>
          </GestureDetector>
        </View>

        {(!!title || !!description) && (
          <View style={styles.zoomCaptionBox}>
            {!!title && <Text style={styles.zoomCaptionTitle}>{title}</Text>}
            {!!description && (
              <Text style={styles.zoomCaptionDesc}>{description}</Text>
            )}
          </View>
        )}
      </GestureHandlerRootView>
    </Modal>
  );
}

const imageAspectRatioCache = new Map<string, number>();

function normalizeImageUri(uri: string): string {
  if (!uri || uri.startsWith("data:")) return uri;
  try {
    // Percent-encode spaces / unsafe characters exactly once (browsers do this
    // silently, React Native's native loaders do not).
    return encodeURI(decodeURI(uri));
  } catch {
    return uri;
  }
}

const MAX_IMAGE_RETRIES = 2;

function MediaImageView({ media }: { media: MediaItem }) {
  const resolved = useMemo(() => resolveMediaSource(media.src, "image"), [media.src]);
  const baseUri = useMemo(
    () => normalizeImageUri(resolved.url || media.src),
    [resolved.url, media.src],
  );
  const { width: screenWidth } = useWindowDimensions();
  const [attempt, setAttempt] = useState(0);
  // Retries bypass any cached failure by changing the URL's query string
  const imageUri = useMemo(() => {
    if (!baseUri || attempt === 0 || baseUri.startsWith("data:")) return baseUri;
    return `${baseUri}${baseUri.includes("?") ? "&" : "?"}retry=${attempt}`;
  }, [baseUri, attempt]);

  const [aspectRatio, setAspectRatio] = useState<number>(
    () => (baseUri ? imageAspectRatioCache.get(baseUri) : undefined) ?? 16 / 9,
  );
  const [status, setStatus] = useState<"loading" | "loaded" | "failed">("loading");
  const [zoomVisible, setZoomVisible] = useState(false);

  // New image → start over
  useEffect(() => {
    setAttempt(0);
    setStatus("loading");
  }, [baseUri]);

  useEffect(() => {
    if (!baseUri) return;
    const cachedRatio = imageAspectRatioCache.get(baseUri);
    if (cachedRatio) {
      setAspectRatio(cachedRatio);
      return;
    }
    let active = true;
    Image.getSize(
      baseUri,
      (width, height) => {
        if (active && width > 0 && height > 0) {
          const ratio = Math.max(0.5, Math.min(2.5, width / height));
          imageAspectRatioCache.set(baseUri, ratio);
          setAspectRatio(ratio);
        }
      },
      () => {
        // Keep default aspect ratio if getSize fails
      },
    );
    return () => {
      active = false;
    };
  }, [baseUri]);

  const handleError = (e?: { nativeEvent?: { error?: string } }) => {
    if (__DEV__) {
      console.log(
        "[MediaImage] FAILED",
        `(attempt ${attempt + 1})`,
        imageUri,
        e?.nativeEvent?.error ?? "",
      );
    }
    if (attempt < MAX_IMAGE_RETRIES) {
      // Transient network / decoder hiccups are common on mobile: retry quietly
      setTimeout(() => setAttempt((n) => n + 1), 800 * (attempt + 1));
    } else {
      setStatus("failed");
    }
  };

  const displayTitle =
    media.title && !/^\d+$/.test(media.title.trim()) ? media.title.trim() : "";
  const displayDesc =
    media.description && !/^\d+$/.test(media.description.trim())
      ? media.description.trim()
      : "";

  const imageHeight = Math.min(
    360,
    Math.max(120, Math.round((screenWidth - 92) / aspectRatio)),
  );

  return (
    <View style={styles.mediaWrapper}>
      {status === "failed" ? (
        <View style={styles.imageFallback}>
          <MaterialCommunityIcons name="image-broken-variant" size={28} color="#94a3b8" />
          <Text style={styles.imageFallbackText}>Image couldn't load</Text>
          <View style={{ flexDirection: "row", gap: 16, marginTop: 6 }}>
            <TouchableOpacity
              onPress={() => {
                setStatus("loading");
                setAttempt((n) => n + 1);
              }}
              activeOpacity={0.7}
            >
              <Text style={styles.externalLinkText}>Retry</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => baseUri && Linking.openURL(baseUri).catch(() => {})}
              activeOpacity={0.7}
            >
              <Text style={styles.externalLinkText}>Open</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <TouchableOpacity
          onPress={() => setZoomVisible(true)}
          activeOpacity={0.9}
          style={[styles.mediaImageContainer, { height: imageHeight }]}
        >
          <Image
            key={imageUri}
            source={{ uri: imageUri }}
            style={[styles.mediaImage, { height: imageHeight }]}
            resizeMode="contain"
            resizeMethod="resize"
            onLoad={() => {
              if (__DEV__) console.log("[MediaImage] loaded", imageUri);
              setStatus("loaded");
            }}
            onError={handleError}
          />
          {status === "loading" && (
            <View style={styles.imageLoadingOverlay} pointerEvents="none">
              <ActivityIndicator size="small" color="#94a3b8" />
            </View>
          )}
          {status === "loaded" && (
            <View style={styles.zoomHintBadge}>
              <MaterialCommunityIcons name="magnify-plus-outline" size={14} color="#334155" />
            </View>
          )}
        </TouchableOpacity>
      )}

      {!!displayTitle && <Text style={styles.mediaTitle}>{displayTitle}</Text>}
      {!!displayDesc && (
        <Text style={styles.mediaDescription}>{displayDesc}</Text>
      )}

      <ZoomableImageModal
        visible={zoomVisible}
        imageUri={baseUri}
        title={displayTitle}
        description={displayDesc}
        onClose={() => setZoomVisible(false)}
      />
    </View>
  );
}

// ─── Tab label logic ──────────────────────────────────────────────────────────
// Rules (matching your request):
//   • First <section class="learning-objectives"> → "Overview"  (NOT "Objectives")
//   • Numbered sections (Section 1, Section 2 …)  → "Section 1", "Section 2" …
//   • class="activity"                             → "Activity"
//   • class="module-summary"                       → "Summary"
//   • Fallback: first 16 chars of h2

function getSectionIcon(displayLabel: string): string {
  const l = displayLabel.toLowerCase();
  if (l === "overview") return "target";
  if (l === "summary") return "clipboard-check-outline";
  if (l === "activity") return "pencil-box-outline";
  if (l.startsWith("section")) return "book-open-page-variant-outline";
  return "book-open-page-variant-outline";
}

type SupportedLang = string;

interface LanguageOption {
  code: SupportedLang;
  label: string; // Native name shown in UI
  englishName: string;
}

const LANGUAGES: LanguageOption[] = [
  { code: "en", label: "English", englishName: "English" },
  { code: "hi", label: "हिन्दी", englishName: "Hindi" },
  { code: "de", label: "Deutsch", englishName: "German" },
  { code: "ru", label: "Русский", englishName: "Russian" },
  { code: "fr", label: "Français", englishName: "French" },
  { code: "it", label: "Italiano", englishName: "Italian" },
  { code: "es", label: "Español", englishName: "Spanish" },
  { code: "pl", label: "Polski", englishName: "Polish" },
  { code: "uk", label: "Українська", englishName: "Ukrainian" },
  { code: "ro", label: "Română", englishName: "Romanian" },
  { code: "nl", label: "Nederlands", englishName: "Dutch" },
  { code: "bn", label: "বাংলা", englishName: "Bengali" },
  { code: "ta", label: "தமிழ்", englishName: "Tamil" },
  { code: "te", label: "తెలుగు", englishName: "Telugu" },
  { code: "mr", label: "मराठी", englishName: "Marathi" },
  { code: "kn", label: "ಕನ್ನಡ", englishName: "Kannada" },
  { code: "pa", label: "ਪੰਜਾਬੀ", englishName: "Punjabi" },
  { code: "gu", label: "ગુજરાતી", englishName: "Gujarati" },
  { code: "ur", label: "اردو", englishName: "Urdu" },
  { code: "or", label: "ଓଡ଼ିଆ", englishName: "Odia" },
];

const NAME_TO_CODE: Record<string, string> = {
  english: "en",
  hindi: "hi",
  hinglish: "hi",
  german: "de",
  russian: "ru",
  french: "fr",
  italian: "it",
  spanish: "es",
  polish: "pl",
  ukrainian: "uk",
  ukraine: "uk",
  romanian: "ro",
  dutch: "nl",
  bengali: "bn",
  tamil: "ta",
  telugu: "te",
  marathi: "mr",
  kannada: "kn",
  punjabi: "pa",
  gujarati: "gu",
  urdu: "ur",
  odia: "or",
};

const TAB_LABEL_TRANSLATIONS: Record<string, Record<string, string>> = {
  hi: {
    Overview: "अवलोकन",
    Summary: "सारांश",
    Activity: "गतिविधि",
    Section: "भाग",
  },
  bn: {
    Overview: "সংক্ষিপ্ত বিবরণ",
    Summary: "সারসংক্ষেপ",
    Activity: "কার্যকলাপ",
    Section: "বিভাগ",
  },
  ta: {
    Overview: "கண்ணோட்டம்",
    Summary: "சுருக்கம்",
    Activity: "செயல்பாடு",
    Section: "பகுதி",
  },
  te: {
    Overview: "అవలోకనం",
    Summary: "సారాంశం",
    Activity: "కార్యకలాపం",
    Section: "విభాగం",
  },
  mr: {
    Overview: "आढावा",
    Summary: "सारांश",
    Activity: "कृती",
    Section: "विभाग",
  },
  gu: {
    Overview: "અવલોકન",
    Summary: "સારાંશ",
    Activity: "પ્રવૃત્તિ",
    Section: "વિભાગ",
  },
  kn: {
    Overview: "ಅವಲೋಕನ",
    Summary: "ಸಾರಾಂಶ",
    Activity: "ಚಟುವಟಿಕೆ",
    Section: "ಭಾಗ",
  },
};

const TRANSLATING_MESSAGES: Record<SupportedLang, { native: string; english: string }> = {
  en: { native: "Translating...", english: "Translating..." },
  hi: { native: "अनुवाद किया जा रहा है...", english: "Translating module content to Hindi..." },
  bn: { native: "অনুবাদ করা হচ্ছে...", english: "Translating module content to Bengali..." },
  ta: { native: "மொழிபெயர்க்கப்படுகிறது...", english: "Translating module content to Tamil..." },
  te: { native: "అनुవదించబడుతోంది...", english: "Translating module content to Telugu..." },
  mr: { native: "भाषांतर होत आहे...", english: "Translating module content to Marathi..." },
  gu: { native: "અનુવાદ થઈ રહ્યો છે...", english: "Translating module content to Gujarati..." },
  kn: { native: "ಅನುವಾದಿಸಲಾಗುತ್ತಿದೆ...", english: "Translating module content to Kannada..." },
};

async function translateText(
  text: string,
  targetLang: string = "hi",
): Promise<string> {
  if (!text || !text.trim()) return "";
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${targetLang}&dt=t&q=${encodeURIComponent(text.trim())}`;
    const response = await fetch(url);
    if (!response.ok) return text;
    const data = await response.json();
    const translated = (data[0] || []).map((piece: any) => piece[0]).join("");
    return targetLang === "hi" ? simplifyHindiText(translated) : translated;
  } catch (err) {
    console.error("[Translation] Error:", err);
    return text;
  }
}

async function translateTextBatch(
  texts: string[],
  targetLang: string = "hi",
): Promise<string[]> {
  const uniqueTexts = Array.from(new Set(texts.map(t => t.trim()).filter(Boolean)));
  if (uniqueTexts.length === 0) return [];

  const translationMap: Record<string, string> = {};
  const chunkSize = 5;

  for (let i = 0; i < uniqueTexts.length; i += chunkSize) {
    const chunk = uniqueTexts.slice(i, i + chunkSize);
    try {
      const joinedTexts = chunk.join("\n");
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${targetLang}&dt=t&q=${encodeURIComponent(joinedTexts)}`;
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }
      const data = await response.json();
      const segments = data[0] || [];

      segments.forEach((seg: any) => {
        if (seg && seg[0] !== undefined && seg[1] !== undefined) {
          const translatedText = String(seg[0]).replace(/\n$/, "");
          const originalText = String(seg[1]).replace(/\n$/, "");
          if (originalText.trim()) {
            translationMap[originalText.trim()] = translatedText.trim();
          }
        }
      });

      // Positional fallback to prevent missing mappings
      chunk.forEach((originalText, index) => {
        const trimmed = originalText.trim();
        if (!translationMap[trimmed] && segments[index]) {
          const trans = String(segments[index][0] || "").replace(/\n$/, "").trim();
          if (trans) {
            translationMap[trimmed] = trans;
          }
        }
      });
    } catch (err) {
      console.error("[Translation Batch] Error translating chunk:", err, chunk);
      chunk.forEach((text) => {
        translationMap[text.trim()] = text;
      });
    }
  }

  return texts.map((t) => {
    const trimmed = t.trim();
    if (!trimmed) return "";
    let trans = translationMap[trimmed] || t;
    if (targetLang === "hi") {
      trans = simplifyHindiText(trans);
    }
    return trans;
  });
}

async function translateAllSectionsBatch(
  sections: ParsedSection[],
  targetLang: string = "hi",
): Promise<ParsedSection[]> {
  const stringsToTranslate: string[] = [];

  const add = (text?: string | null) => {
    if (text && text.trim()) {
      stringsToTranslate.push(text.trim());
    }
  };

  sections.forEach((sec) => {
    add(sec.heading);
    
    const langDict = TAB_LABEL_TRANSLATIONS[targetLang];
    const isPreTranslated = langDict && (
      langDict[sec.displayLabel] || 
      (sec.displayLabel.startsWith("Section ") && langDict["Section"])
    );
    if (!isPreTranslated) {
      add(sec.displayLabel);
    }

    sec.rawBullets.forEach((bullet) => add(bullet));

    sec.subHeadings.forEach((sub) => {
      add(sub.title);
      sub.paragraphs?.forEach((p) => add(p));
      sub.listItems?.forEach((item) => add(item));
      sub.orderedItems?.forEach((item) => add(item));
      add(sub.blockquote);
      add(sub.figcaption);
      if (sub.tableData) {
        sub.tableData.headers.forEach((h) => add(h));
        sub.tableData.rows.forEach((row) => {
          row.forEach((cell) => add(cell));
        });
      }
    });
  });

  const uniqueStrings = Array.from(new Set(stringsToTranslate));
  const translatedStrings = await translateTextBatch(uniqueStrings, targetLang);

  const translationCache: Record<string, string> = {};
  uniqueStrings.forEach((orig, idx) => {
    translationCache[orig] = translatedStrings[idx] || orig;
  });

  const lookup = (text?: string | null): string => {
    if (!text || !text.trim()) return "";
    const trimmed = text.trim();
    return translationCache[trimmed] || text;
  };

  return sections.map((sec) => {
    const translatedSec: ParsedSection = {
      ...sec,
      rawBullets: sec.rawBullets.map((b) => lookup(b)),
      subHeadings: sec.subHeadings.map((sub) => {
        const translatedSub = { ...sub };
        if (sub.title) translatedSub.title = lookup(sub.title);
        if (sub.paragraphs) translatedSub.paragraphs = sub.paragraphs.map((p) => lookup(p));
        if (sub.listItems) translatedSub.listItems = sub.listItems.map((item) => lookup(item));
        if (sub.orderedItems) translatedSub.orderedItems = sub.orderedItems.map((item) => lookup(item));
        if (sub.blockquote) translatedSub.blockquote = lookup(sub.blockquote);
        if (sub.figcaption) translatedSub.figcaption = lookup(sub.figcaption);
        if (sub.tableData) {
          translatedSub.tableData = {
            headers: sub.tableData.headers.map((h) => lookup(h)),
            rows: sub.tableData.rows.map((row) => row.map((cell) => lookup(cell))),
          };
        }
        return translatedSub;
      }),
    };

    if (sec.heading) {
      translatedSec.heading = lookup(sec.heading);
    }

    if (sec.displayLabel) {
      const langDict = TAB_LABEL_TRANSLATIONS[targetLang];
      if (langDict && langDict[sec.displayLabel]) {
        translatedSec.displayLabel = langDict[sec.displayLabel];
      } else if (langDict && sec.displayLabel.startsWith("Section ")) {
        const num = sec.displayLabel.replace("Section ", "");
        translatedSec.displayLabel = `${langDict["Section"]} ${num}`;
      } else {
        translatedSec.displayLabel = lookup(sec.displayLabel);
      }
    }

    return translatedSec;
  });
}

function renderFormattedText(
  text: string,
  textStyle: any,
  runs?: InlineRun[],
) {
  if (runs && runs.length > 0) {
    return (
      <Text style={textStyle}>
        {runs.map((run, idx) => {
          const runStyle: any[] = [];
          if (run.bold) runStyle.push(styles.inlineBold);
          if (run.italic) runStyle.push(styles.inlineItalic);
          if (run.code) runStyle.push(styles.inlineCode);
          if (run.href) runStyle.push(styles.inlineLink);
          return (
            <Text
              key={idx}
              style={runStyle.length > 0 ? runStyle : undefined}
              onPress={
                run.href
                  ? () => Linking.openURL(run.href!).catch(() => {})
                  : undefined
              }
            >
              {run.text}
            </Text>
          );
        })}
      </Text>
    );
  }

  const colonIndex = text.indexOf(":");
  if (colonIndex > 0 && colonIndex < 40) {
    const boldPart = text.substring(0, colonIndex + 1);
    const normalPart = text.substring(colonIndex + 1);
    return (
      <Text style={textStyle}>
        <Text style={{ fontWeight: "700", color: "#1e293b" }}>{boldPart}</Text>
        {normalPart}
      </Text>
    );
  }
  return <Text style={textStyle}>{text}</Text>;
}

// ─── Media embed renderer (video / audio / image) ─────────────────────────────

let activeAudioSession: { id: string; pause: () => void } | null = null;

function MediaEmbedView({ media }: { media: MediaItem }) {
  const soundRef = useRef<AudioPlayer | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [positionMillis, setPositionMillis] = useState(0);
  const [durationMillis, setDurationMillis] = useState(0);

  useEffect(() => {
    return () => {
      if (activeAudioSession?.id === media.id) {
        activeAudioSession = null;
      }
      try {
        soundRef.current?.remove();
      } catch {}
    };
  }, [media.id]);

  const formatTime = (ms: number) => {
    const totalSec = Math.floor(ms / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${min}:${sec < 10 ? "0" : ""}${sec}`;
  };

  const resolvedAudio = useMemo(
    () => (media.type === "audio" ? resolveMediaSource(media.src, "audio") : null),
    [media.src, media.type],
  );

  const toggleAudioPlayback = async () => {
    const audioUri = resolvedAudio?.url || media.src;
    try {
      if (!soundRef.current) {
        if (activeAudioSession && activeAudioSession.id !== media.id) {
          activeAudioSession.pause();
        }
        setIsLoadingAudio(true);
        await setAudioModeAsync({ playsInSilentMode: true });
        const player = createAudioPlayer({ uri: audioUri });
        soundRef.current = player;

        player.addListener("playbackStatusUpdate", (status) => {
          setPositionMillis(Math.round((status.currentTime || 0) * 1000));
          setDurationMillis(Math.round((status.duration || 0) * 1000));
          setIsPlaying(status.playing);
          if (status.playing === false && status.currentTime >= status.duration && status.duration > 0) {
            setIsPlaying(false);
            player.seekTo(0);
          }
        });

        activeAudioSession = {
          id: media.id,
          pause: () => {
            try {
              player.pause();
            } catch {}
          },
        };
        player.play();
        setIsPlaying(true);
        setIsLoadingAudio(false);
        return;
      }

      if (isPlaying) {
        soundRef.current.pause();
        if (activeAudioSession?.id === media.id) {
          activeAudioSession = null;
        }
      } else {
        if (activeAudioSession && activeAudioSession.id !== media.id) {
          activeAudioSession.pause();
        }
        activeAudioSession = {
          id: media.id,
          pause: () => {
            try {
              soundRef.current?.pause();
            } catch {}
          },
        };
        soundRef.current.play();
      }
    } catch (err) {
      console.error("[CoreContentSection] Audio playback error:", err);
      setIsLoadingAudio(false);
      Alert.alert("Playback error", "Unable to play this audio file.");
    }
  };

  const [isVideoPlaying, setIsVideoPlaying] = useState(false);

  useEffect(() => {
    if (isVideoPlaying) {
      activateKeepAwakeAsync("CoreContentVideo").catch(() => {});
    } else {
      deactivateKeepAwake("CoreContentVideo").catch(() => {});
    }
    return () => {
      deactivateKeepAwake("CoreContentVideo").catch(() => {});
    };
  }, [isVideoPlaying]);

  if (media.type === "video") {
    return (
      <MediaVideoPlayer
        src={media.src}
        title={media.title}
        description={media.description}
        onPlayingChange={setIsVideoPlaying}
      />
    );
  }

  if (media.type === "image") {
    return <MediaImageView media={media} />;
  }

  // audio
  if (resolvedAudio?.kind === "google-drive") {
    const embedUrl = resolvedAudio.embedUrl || resolvedAudio.url;
    return (
      <View style={styles.mediaWrapper}>
        <View style={styles.audioWebViewContainer}>
          <WebView
            source={{ uri: embedUrl }}
            style={styles.mediaWebView}
            javaScriptEnabled
            domStorageEnabled
            mediaPlaybackRequiresUserAction
            nestedScrollEnabled
          />
        </View>
        {!!media.title && <Text style={styles.mediaTitle}>{media.title}</Text>}
        {!!media.description && (
          <Text style={styles.mediaDescription}>{media.description}</Text>
        )}
        <TouchableOpacity
          onPress={() => Linking.openURL(resolvedAudio.url).catch(() => {})}
          style={styles.externalLinkRow}
          activeOpacity={0.7}
        >
          <MaterialCommunityIcons name="open-in-new" size={14} color="#6366f1" />
          <Text style={styles.externalLinkText}>Open in Google Drive</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (resolvedAudio?.kind === "link") {
    return (
      <View style={styles.mediaWrapper}>
        <TouchableOpacity
          onPress={() => resolvedAudio.url && Linking.openURL(resolvedAudio.url).catch(() => {})}
          style={styles.linkCard}
          activeOpacity={0.7}
        >
          <MaterialCommunityIcons name="volume-high" size={24} color="#6366f1" />
          <View style={{ flex: 1 }}>
            <Text style={styles.mediaTitle} numberOfLines={2}>
              {media.title || "Audio"}
            </Text>
            <Text style={styles.externalLinkText}>Tap to open audio</Text>
          </View>
          <MaterialCommunityIcons name="open-in-new" size={18} color="#64748b" />
        </TouchableOpacity>
        {!!media.description && (
          <Text style={styles.mediaDescription}>{media.description}</Text>
        )}
      </View>
    );
  }

  const progress =
    durationMillis > 0 ? Math.min(positionMillis / durationMillis, 1) : 0;

  return (
    <View style={styles.mediaWrapper}>
      <View style={styles.audioPlayer}>
        <TouchableOpacity
          onPress={toggleAudioPlayback}
          style={styles.audioPlayButton}
          disabled={isLoadingAudio}
        >
          {isLoadingAudio ? (
            <ActivityIndicator size="small" color="white" />
          ) : (
            <MaterialCommunityIcons
              name={isPlaying ? "pause" : "play"}
              size={20}
              color="white"
            />
          )}
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          {!!media.title && (
            <Text style={styles.mediaTitle} numberOfLines={1}>
              {media.title}
            </Text>
          )}
          <View style={styles.audioProgressTrack}>
            <View
              style={[
                styles.audioProgressFill,
                { width: `${progress * 100}%` },
              ]}
            />
          </View>
          <Text style={styles.audioTimeText}>
            {formatTime(positionMillis)}
            {durationMillis > 0 ? ` / ${formatTime(durationMillis)}` : ""}
          </Text>
        </View>
      </View>
      {!!media.description && (
        <Text style={styles.mediaDescription}>{media.description}</Text>
      )}
    </View>
  );
}

// ─── Table renderer ───────────────────────────────────────────────────────────

function getMaxWordLength(texts: string[]): number {
  let maxLen = 0;
  for (const t of texts) {
    const words = t.trim().split(/\s+/);
    for (const w of words) {
      if (w.length > maxLen) maxLen = w.length;
    }
  }
  return maxLen;
}

function computeTableLayout(table: TableData, availableTableWidth: number): {
  colWidths: number[];
  needsHorizontalScroll: boolean;
} {
  const numCols = Math.max(
    table.headers.length,
    ...table.rows.map((r) => r.length),
    1,
  );

  // Ensure every column is wide enough to fit its longest single word
  // without breaking mid-word (e.g. "Reinheitsgebot", "Established").
  const minWordWidths = Array.from({ length: numCols }, (_, ci) => {
    const colTexts = [
      table.headers[ci] || "",
      ...table.rows.map((r) => r[ci] || ""),
    ];
    const maxWordLen = getMaxWordLength(colTexts);
    return Math.min(180, Math.max(66, Math.ceil(maxWordLen * 7.2) + 18));
  });

  // Measure overall content lengths per column to distribute extra space.
  const rawWeights = Array.from({ length: numCols }, (_, ci) => {
    const headerLen = (table.headers[ci] || "").length;
    const cellLens = table.rows.map((r) => (r[ci] || "").length);
    const maxCellLen = cellLens.length > 0 ? Math.max(...cellLens) : 0;
    const avgCellLen =
      cellLens.length > 0
        ? cellLens.reduce((a, b) => a + b, 0) / cellLens.length
        : 0;
    const effectiveLen = Math.max(headerLen * 1.1, avgCellLen * 0.85, Math.min(maxCellLen, 45));
    return Math.max(8, effectiveLen);
  });

  const minSum = minWordWidths.reduce((a, b) => a + b, 0);

  if (numCols <= 3 && minSum <= availableTableWidth) {
    const extraSpace = availableTableWidth - minSum;
    const totalWeight = rawWeights.reduce((a, b) => a + b, 0);
    const colWidths = minWordWidths.map((minW, i) =>
      Math.floor(minW + (rawWeights[i] / totalWeight) * extraSpace),
    );
    const diff = availableTableWidth - colWidths.reduce((a, b) => a + b, 0);
    if (diff > 0) colWidths[colWidths.length - 1] += diff;

    return {
      colWidths,
      needsHorizontalScroll: false,
    };
  }

  // Wide tables or narrow screens: respect minWordWidths and allow horizontal scroll
  // so words never break mid-character.
  const colWidths = rawWeights.map((w, i) =>
    Math.max(minWordWidths[i], Math.round(Math.min(220, Math.max(88, w * 5.5 + 24)))),
  );
  const totalWidth = colWidths.reduce((a, b) => a + b, 0);
  return {
    colWidths,
    needsHorizontalScroll: totalWidth > availableTableWidth,
  };
}

function PlaybookTable({ table }: { table: TableData }) {
  const { width: screenWidth } = useWindowDimensions();
  const availableTableWidth = Math.max(260, screenWidth - 70);
  const { colWidths, needsHorizontalScroll } = useMemo(
    () => computeTableLayout(table, availableTableWidth),
    [table, availableTableWidth],
  );

  const tableContent = (
    <View>
      {table.headers.length > 0 && (
        <View style={styles.tableRow}>
          {table.headers.map((h, ci) => {
            const isNumeric = table.numericCols?.[ci] ?? false;
            return (
              <View
                key={ci}
                style={[
                  styles.tableHeaderCell,
                  { width: colWidths[ci] ?? 110 },
                  ci === table.headers.length - 1 && styles.tableCellLast,
                ]}
              >
                <Text
                  style={[
                    styles.tableHeaderText,
                    isNumeric && styles.tableTextCenter,
                  ]}
                >
                  {h}
                </Text>
              </View>
            );
          })}
        </View>
      )}
      {table.rows.map((row, ri) => (
        <View
          key={ri}
          style={[styles.tableRow, ri % 2 === 1 && styles.tableRowAlt]}
        >
          {row.map((cell, ci) => {
            const isNumeric = table.numericCols?.[ci] ?? false;
            return (
              <View
                key={ci}
                style={[
                  styles.tableCell,
                  { width: colWidths[ci] ?? 110 },
                  ci === 0 && styles.tableCellFirst,
                  ci === row.length - 1 && styles.tableCellLast,
                ]}
              >
                <Text
                  style={[
                    styles.tableCellText,
                    ci === 0 && styles.tableCellFirstText,
                    isNumeric && styles.tableTextCenter,
                  ]}
                >
                  {cell}
                </Text>
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );

  return (
    <View style={styles.tableOuter}>
      {needsHorizontalScroll ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator
          nestedScrollEnabled
        >
          {tableContent}
        </ScrollView>
      ) : (
        tableContent
      )}
    </View>
  );
}

// ─── Sub-section renderer ─────────────────────────────────────────────────────

const CALLOUT_THEMES: Record<
  CalloutVariant,
  { bg: string; border: string; text: string; icon: string }
> = {
  info: { bg: "#eff6ff", border: "#3b82f6", text: "#1e3a8a", icon: "information-outline" },
  warning: { bg: "#fefce8", border: "#eab308", text: "#713f12", icon: "alert-outline" },
  tip: { bg: "#f0fdf4", border: "#22c55e", text: "#14532d", icon: "lightbulb-on-outline" },
  definition: { bg: "#faf5ff", border: "#a855f7", text: "#581c87", icon: "book-open-outline" },
};

function SubSection({ sub }: { sub: SubHeading }) {
  const blocks: ContentBlock[] = useMemo(() => {
    if (sub.blocks && sub.blocks.length > 0) {
      return sub.blocks;
    }
    // Legacy fallback if a cached translation object lacks `blocks`
    const legacy: ContentBlock[] = [];
    sub.media?.forEach((m) => legacy.push({ type: "media", media: m }));
    sub.paragraphs?.forEach((p) => legacy.push({ type: "paragraph", text: p }));
    if (sub.listItems?.length) legacy.push({ type: "ul", items: sub.listItems });
    if (sub.orderedItems?.length) legacy.push({ type: "ol", items: sub.orderedItems });
    if (sub.tableData && sub.tableData.rows.length > 0) {
      legacy.push({ type: "table", table: sub.tableData });
    }
    if (sub.blockquote) legacy.push({ type: "blockquote", text: sub.blockquote });
    if (sub.figcaption) legacy.push({ type: "figcaption", text: sub.figcaption });
    return legacy;
  }, [sub]);

  return (
    <View style={styles.subSection}>
      {sub.title ? <Text style={styles.h3}>{sub.title}</Text> : null}

      {blocks.map((block, idx) => {
        switch (block.type) {
          case "media":
            return (
              <View key={`m-${block.media.id}-${idx}`} style={styles.blockSpacing}>
                <MediaEmbedView media={block.media} />
              </View>
            );

          case "heading": {
            const headingStyle =
              block.level === 1
                ? styles.h1Inline
                : block.level === 2
                  ? styles.h2Inline
                  : block.level === 3
                    ? styles.h3
                    : styles.h4;
            return (
              <View key={`h-${idx}`}>
                {renderFormattedText(block.text, headingStyle, block.runs)}
              </View>
            );
          }

          case "paragraph":
            return (
              <View key={`p-${idx}`}>
                {block.runs && block.runs.length > 0 ? (
                  renderFormattedText(block.text, styles.para, block.runs)
                ) : (
                  <Text style={styles.para}>{block.text}</Text>
                )}
              </View>
            );

          case "ul":
            return (
              <View key={`ul-${idx}`} style={styles.listBlock}>
                {block.items.map((item, i) => (
                  <View
                    key={`ul-${idx}-${i}`}
                    style={[
                      styles.listRow,
                      { marginLeft: (block.itemDepths?.[i] ?? 0) * 18 },
                    ]}
                  >
                    <Text style={styles.bullet}>
                      {(block.itemDepths?.[i] ?? 0) > 0 ? "◦" : "•"}
                    </Text>
                    {renderFormattedText(
                      item,
                      styles.listText,
                      block.itemRuns?.[i],
                    )}
                  </View>
                ))}
              </View>
            );

          case "ol":
            return (
              <View key={`ol-${idx}`} style={styles.listBlock}>
                {block.items.map((item, i) => (
                  <View
                    key={`ol-${idx}-${i}`}
                    style={[
                      styles.listRow,
                      { marginLeft: (block.itemDepths?.[i] ?? 0) * 18 },
                    ]}
                  >
                    <View style={styles.stepBadge}>
                      <Text style={styles.stepBadgeText}>
                        {block.itemNumbers?.[i] ?? i + 1}
                      </Text>
                    </View>
                    {renderFormattedText(
                      item,
                      styles.listText,
                      block.itemRuns?.[i],
                    )}
                  </View>
                ))}
              </View>
            );

          case "table":
            return block.table.rows.length > 0 || block.table.headers.length > 0 ? (
              <PlaybookTable key={`tbl-${idx}`} table={block.table} />
            ) : null;

          case "callout": {
            const theme = CALLOUT_THEMES[block.variant] ?? CALLOUT_THEMES.info;
            return (
              <View
                key={`co-${idx}`}
                style={[
                  styles.calloutBox,
                  { backgroundColor: theme.bg, borderLeftColor: theme.border },
                ]}
              >
                <MaterialCommunityIcons
                  name={theme.icon as any}
                  size={16}
                  color={theme.border}
                  style={{ marginBottom: 6 }}
                />
                {renderFormattedText(
                  block.text,
                  [styles.calloutText, { color: theme.text }],
                  block.runs,
                )}
              </View>
            );
          }

          case "code":
            return (
              <ScrollView
                key={`code-${idx}`}
                horizontal
                showsHorizontalScrollIndicator
                style={styles.codeBlock}
                nestedScrollEnabled
              >
                <Text style={styles.codeBlockText}>{block.text}</Text>
              </ScrollView>
            );

          case "blockquote":
            return (
              <View key={`bq-${idx}`} style={styles.blockquote}>
                <MaterialCommunityIcons
                  name="lightbulb-on-outline"
                  size={16}
                  color="#6366f1"
                  style={{ marginBottom: 6 }}
                />
                {renderFormattedText(
                  block.text,
                  styles.blockquoteText,
                  block.runs,
                )}
              </View>
            );

          case "figcaption":
            return (
              <Text key={`fc-${idx}`} style={styles.figcaption}>
                {block.text}
              </Text>
            );

          default:
            return null;
        }
      })}
    </View>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

interface Props {
  isExpanded: boolean;
  onToggle: () => void;
  htmlContent: string | null;
  moduleId?: string | null;
  lang?: SupportedLang;
  onLangChange?: (lang: SupportedLang) => void;
  sections?: ParsedSection[] | null;
  isTranslating?: boolean;
}

export default function CoreContentSection({
  isExpanded,
  onToggle,
  htmlContent,
  moduleId = null,
  lang: langProp,
  onLangChange,
  sections: translatedSectionsProp,
  isTranslating: isTranslatingProp = false,
}: Props) {
  const { company } = useTenant();
  const [activeIdx, setActiveIdx] = useState(0);
  const [localLang, setLocalLang] = useState<SupportedLang>("en");

  const lang = langProp ?? localLang;
  const setLang = onLangChange ?? setLocalLang;
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  const availableLanguages = useMemo(() => {
    if (!company) return LANGUAGES;

    let candidates =
      (company as any).enabled_languages ||
      (company as any).translation_languages ||
      (company as any).enabledLanguages ||
      (company as any).enabledLanguageCodes ||
      company.languages ||
      (company as any).supported_languages ||
      (company as any).allowed_languages ||
      (company as any).selected_languages ||
      [];

    if (!Array.isArray(candidates) || candidates.length === 0) {
      candidates = Array.isArray(company.subscription_addons)
        ? company.subscription_addons
        : [];
    }

    if (!Array.isArray(candidates) || candidates.length === 0) return LANGUAGES;

    const validLangCodes = new Set(LANGUAGES.map((l) => l.code));
    const normalized = new Set<string>();

    for (const raw of candidates) {
      if (!raw) continue;
      const s = String(raw).trim().toLowerCase();

      if (validLangCodes.has(s)) {
        normalized.add(s);
        continue;
      }

      if (NAME_TO_CODE[s]) {
        normalized.add(NAME_TO_CODE[s]);
        continue;
      }
    }

    normalized.add("en");

    const filtered = LANGUAGES.filter((l) => normalized.has(l.code));
    return filtered.length > 0 ? filtered : LANGUAGES;
  }, [company]);

  const rawSections = useMemo(
    () => parseHtmlContent(htmlContent ?? ""),
    [htmlContent],
  );

  const sections = translatedSectionsProp ?? rawSections;
  const isTranslating = isTranslatingProp;

  useEffect(() => {
    setActiveIdx(0);
    setIsDropdownOpen(false);
  }, [htmlContent, sections]);

  const activeSection = sections[activeIdx] ?? null;

  const handleLanguageChange = (newLang: SupportedLang) => {
    setLang(newLang);
  };

  return (
    <View style={[styles.card, isExpanded && styles.cardExpanded]}>
      <TouchableOpacity onPress={onToggle} style={styles.header}>
        <View style={styles.iconBox}>
          <MaterialCommunityIcons
            name="book-open-variant"
            size={24}
            color="#6366f1"
          />
        </View>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.title}>Playbook</Text>
          {/* <Text style={styles.subtitle}>
            {sections.length > 0
              ? `${sections.length} section${sections.length > 1 ? "s" : ""} · Tap to read`
              : "Read the core module content."}
          </Text> */}
        </View>
        <MaterialCommunityIcons
          name={isExpanded ? "chevron-up" : "chevron-down"}
          size={24}
          color="#94a3b8"
        />
      </TouchableOpacity>

      {isExpanded && (
        <View style={styles.content}>


          {isTranslating && lang !== "en" ? (
            <View style={styles.translatingOverlay}>
              <ActivityIndicator size="large" color="#6366f1" />
              <Text style={styles.translatingText}>
                {TRANSLATING_MESSAGES[lang]?.native || "Translating..."}
              </Text>
              <Text style={styles.translatingSubtext}>
                {TRANSLATING_MESSAGES[lang]?.english || "Translating module content..."}
              </Text>
            </View>
          ) : !htmlContent || sections.length === 0 ? (
            <View style={styles.empty}>
              <MaterialCommunityIcons
                name="text-box-outline"
                size={32}
                color="#CBD5E1"
              />
              <Text style={styles.emptyText}>No content available.</Text>
            </View>
          ) : (
            <>
              {/* ── Section tabs ─────────────────────────────────────────────
                  Overview → Section 1 → Section 2 → … → Activity → Summary
                  Scrolls horizontally when there are many sections. */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.tabScroll}
                contentContainerStyle={styles.tabContent}
              >
                {sections.map((sec, i) => {
                  const isActive = activeIdx === i;
                  const icon = getSectionIcon(sec.displayLabel);
                  return (
                    <TouchableOpacity
                      key={sec.id}
                      onPress={() => setActiveIdx(i)}
                      style={[styles.tab, isActive && styles.activeTab]}
                    >
                      <MaterialCommunityIcons
                        name={icon as any}
                        size={13}
                        color={isActive ? "#4338ca" : "#94a3b8"}
                        style={{ marginRight: 4 }}
                      />
                      <Text
                        style={[
                          styles.tabText,
                          isActive && styles.activeTabText,
                        ]}
                      >
                        {sec.displayLabel}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {/* ── Active section body ───────────────────────────────────── */}
              {activeSection && (
                <ScrollView
                  style={styles.bodyScroll}
                  showsVerticalScrollIndicator={false}
                  nestedScrollEnabled
                >
                  <View style={styles.body}>
                    {/* Section heading — for "Overview" we show "Overview", not raw h2 */}
                    <Text style={styles.h2}>
                      {rawSections[activeIdx]?.displayLabel === "Overview"
                        ? activeSection.displayLabel
                        : activeSection.heading}
                    </Text>

                    {/* Numbered items from top-level <ol> or <ul>
                        (objectives list on Overview, bullets on Summary) */}
                    {activeSection.rawBullets.length > 0 && (
                      <View style={styles.objectivesBlock}>
                        {activeSection.rawBullets.map((b, i) => (
                          <View key={i} style={styles.objectiveRow}>
                            <View style={styles.objectiveBadge}>
                              <Text style={styles.objectiveBadgeText}>
                                {i + 1}
                              </Text>
                            </View>
                            {renderFormattedText(b, styles.objectiveText)}
                          </View>
                        ))}
                      </View>
                    )}

                    {/* h3 sub-sections */}
                    {activeSection.subHeadings.map((sub, i) => (
                      <SubSection key={i} sub={sub} />
                    ))}
                  </View>
                </ScrollView>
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
  blockSpacing: { marginBottom: 12 },
  mediaList: { marginBottom: 12, gap: 12 },
  mediaWrapper: {
    width: "100%",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 12,
    padding: 10,
    backgroundColor: "#f8fafc",
    marginBottom: 4,
    overflow: "hidden",
    alignSelf: "stretch",
  },
  mediaVideo: {
    width: "100%",
    aspectRatio: 16 / 9,
    borderRadius: 8,
    backgroundColor: "#020617",
  },
  mediaWebViewContainer: {
    width: "100%",
    aspectRatio: 16 / 9,
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: "#020617",
  },
  mediaWebView: {
    flex: 1,
    backgroundColor: "#020617",
  },
  externalLinkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 6,
  },
  externalLinkText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#6366f1",
  },
  linkCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  mediaImageContainer: {
    width: "100%",
    borderRadius: 8,
    overflow: "hidden",
    position: "relative",
  },
  mediaImage: {
    width: "100%",
    maxHeight: 360,
    borderRadius: 8,
  },
  imageLoadingOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#f1f5f9",
  },
  zoomHintBadge: {
    position: "absolute",
    right: 8,
    bottom: 8,
    backgroundColor: "rgba(255, 255, 255, 0.9)",
    borderRadius: 14,
    padding: 5,
    borderWidth: 1,
    borderColor: "#cbd5e1",
  },
  imageFallback: {
    height: 120,
    borderRadius: 8,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  imageFallbackText: {
    fontSize: 12,
    color: "#6366f1",
    fontWeight: "600",
  },
  zoomModalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(2, 6, 23, 0.95)",
    justifyContent: "space-between",
  },
  zoomTopBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 48,
    paddingHorizontal: 20,
    zIndex: 10,
  },
  zoomControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  zoomControlBtn: {
    minWidth: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(255, 255, 255, 0.16)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  zoomResetText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "700",
  },
  zoomCloseButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255, 255, 255, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  zoomStage: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    overflow: "hidden",
  },
  zoomAnimatedWrap: {
    justifyContent: "center",
    alignItems: "center",
  },
  zoomCaptionBox: {
    paddingHorizontal: 20,
    paddingBottom: 32,
    paddingTop: 10,
    alignItems: "center",
  },
  zoomCaptionTitle: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "700",
    textAlign: "center",
  },
  zoomCaptionDesc: {
    color: "#cbd5e1",
    fontSize: 12,
    textAlign: "center",
    marginTop: 4,
  },
  mediaTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#1e293b",
    marginTop: 8,
  },
  mediaDescription: {
    fontSize: 12,
    color: "#64748b",
    marginTop: 2,
  },
  audioPlayer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  audioPlayButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#6366f1",
    alignItems: "center",
    justifyContent: "center",
  },
  audioProgressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: "#e2e8f0",
    overflow: "hidden",
    marginTop: 6,
  },
  audioProgressFill: {
    height: 4,
    borderRadius: 2,
    backgroundColor: "#6366f1",
  },
  audioTimeText: {
    fontSize: 11,
    color: "#94a3b8",
    marginTop: 4,
  },
  card: {
    backgroundColor: "white",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    overflow: "hidden",
  },
  cardExpanded: {
    borderColor: "#c7d2fe",
    // elevation: 3,
    shadowColor: "#6366f1",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
  },
  header: { flexDirection: "row", alignItems: "center", padding: 16 },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#eef2ff",
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontSize: 17, fontWeight: "700", color: "#1e293b" },
  subtitle: { fontSize: 13, color: "#64748b", marginTop: 2 },
  content: { paddingBottom: 20 },

  // ── Language Selector ─────────────────────────────────────────────────────
  langSelectorRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
    backgroundColor: "#fafafc",
  },
  langLabel: {
    fontSize: 13,
    fontWeight: "600",
    color: "#64748b",
    marginRight: 8,
  },
  dropdownButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#f1f5f9",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 20,
    paddingVertical: 6,
    paddingHorizontal: 14,
    minWidth: 140,
    gap: 6,
  },
  dropdownButtonText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#334155",
    flex: 1,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.4)",
    justifyContent: "center",
    alignItems: "center",
  },
  dropdownMenu: {
    backgroundColor: "white",
    borderRadius: 16,
    width: "85%",
    maxWidth: 320,
    maxHeight: "60%",
    padding: 16,
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 5,
  },
  dropdownMenuHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
    paddingBottom: 10,
    marginBottom: 8,
  },
  dropdownMenuTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#1e293b",
  },
  dropdownScroll: {
    maxHeight: 280,
  },
  dropdownItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 8,
    marginVertical: 2,
  },
  dropdownItemActive: {
    backgroundColor: "#eef2ff",
  },
  dropdownItemText: {
    fontSize: 14,
    color: "#475569",
    fontWeight: "500",
  },
  dropdownItemTextActive: {
    color: "#6366f1",
    fontWeight: "600",
  },

  // ── Translating Loader ────────────────────────────────────────────────────
  translatingOverlay: {
    paddingVertical: 50,
    alignItems: "center",
    justifyContent: "center",
  },
  translatingText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#1e293b",
    marginTop: 12,
  },
  translatingSubtext: {
    fontSize: 13,
    color: "#64748b",
    marginTop: 4,
  },

  // ── Tabs ──────────────────────────────────────────────────────────────────
  tabScroll: { borderBottomWidth: 1, borderBottomColor: "#f1f5f9" },
  tabContent: { paddingHorizontal: 12, gap: 2, paddingBottom: 0 },
  tab: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
    marginBottom: -1,
  },
  activeTab: { borderBottomColor: "#4338ca" },
  tabText: { fontSize: 12, fontWeight: "600", color: "#94a3b8" },
  activeTabText: { color: "#4338ca" },

  // ── Body ──────────────────────────────────────────────────────────────────
  bodyScroll: { maxHeight: 560 },
  body: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 8 },
  empty: { paddingVertical: 30, alignItems: "center", gap: 10 },
  emptyText: { color: "#94A3B8", fontSize: 14 },

  // Section heading
  h2: {
    fontSize: 18,
    fontWeight: "800",
    color: "#1e293b",
    marginBottom: 16,
    lineHeight: 26,
  },

  // ── Objectives / bullet list (top-level ol / ul) ──────────────────────────
  objectivesBlock: { gap: 12, marginBottom: 16 },
  objectiveRow: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  objectiveBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "#eef2ff",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
    flexShrink: 0,
  },
  objectiveBadgeText: { fontSize: 11, fontWeight: "800", color: "#6366f1" },
  objectiveText: { flex: 1, fontSize: 14, color: "#475569", lineHeight: 22 },

  // ── Sub-section ───────────────────────────────────────────────────────────
  subSection: { marginBottom: 24 },
  h3: {
    fontSize: 15,
    fontWeight: "700",
    color: "#1e293b",
    marginBottom: 10,
    marginTop: 2,
    lineHeight: 22,
  },
  para: {
    fontSize: 14,
    color: "#475569",
    lineHeight: 23,
    marginBottom: 10,
  },

  // ── Lists ─────────────────────────────────────────────────────────────────
  listBlock: { gap: 8, marginBottom: 12, marginTop: 2, paddingLeft: 2 },
  listRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  bullet: { color: "#6366f1", fontSize: 16, lineHeight: 22, marginTop: 1 },
  listText: { flex: 1, fontSize: 14, color: "#475569", lineHeight: 22 },
  stepBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
    flexShrink: 0,
  },
  stepBadgeText: { fontSize: 10, fontWeight: "700", color: "#64748b" },

  // ── Table ─────────────────────────────────────────────────────────────────
  tableOuter: {
    marginVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    overflow: "hidden",
    backgroundColor: "#ffffff",
  },
  tableRow: { flexDirection: "row", alignItems: "stretch" },
  tableRowAlt: { backgroundColor: "#F8FAFC" },
  tableHeaderCell: {
    paddingVertical: 10,
    paddingHorizontal: 8,
    backgroundColor: "#EEF2FF",
    borderRightWidth: 1,
    borderRightColor: "#e2e8f0",
    justifyContent: "center",
  },
  tableHeaderText: { fontSize: 12, fontWeight: "700", color: "#4338ca" },
  tableCell: {
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRightWidth: 1,
    borderRightColor: "#f1f5f9",
    borderTopWidth: 1,
    borderTopColor: "#f1f5f9",
    justifyContent: "flex-start",
  },
  tableCellFirst: { backgroundColor: "#fafbff" },
  tableCellLast: { borderRightWidth: 0 },
  tableCellText: { fontSize: 12.5, color: "#374151", lineHeight: 18 },
  tableCellFirstText: { fontWeight: "600", color: "#1e293b" },
  tableTextCenter: { textAlign: "center" },

  // ── Blockquote ────────────────────────────────────────────────────────────
  blockquote: {
    backgroundColor: "#f0f9ff",
    borderLeftWidth: 4,
    borderLeftColor: "#6366f1",
    borderRadius: 8,
    padding: 14,
    marginTop: 8,
    marginBottom: 4,
  },
  blockquoteText: { fontSize: 13, color: "#1e40af", lineHeight: 20 },

  // ── Figcaption ────────────────────────────────────────────────────────────
  figcaption: {
    fontSize: 12,
    color: "#94a3b8",
    textAlign: "center",
    fontStyle: "italic",
    marginTop: 4,
  },

  // ── Inline Rich Text & Extra Blocks ───────────────────────────────────────
  inlineBold: {
    fontWeight: "700",
    color: "#0f172a",
  },
  inlineItalic: {
    fontStyle: "italic",
    color: "#334155",
  },
  inlineCode: {
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
    fontSize: 12.5,
    backgroundColor: "#f1f5f9",
    color: "#b91c1c",
  },
  inlineLink: {
    color: "#4f46e5",
    textDecorationLine: "underline",
  },
  h1Inline: {
    fontSize: 19,
    fontWeight: "800",
    color: "#0f172a",
    marginTop: 8,
    marginBottom: 8,
    lineHeight: 26,
  },
  h2Inline: {
    fontSize: 17,
    fontWeight: "800",
    color: "#1e293b",
    marginTop: 8,
    marginBottom: 8,
    lineHeight: 24,
  },
  h4: {
    fontSize: 14,
    fontWeight: "700",
    color: "#334155",
    marginTop: 6,
    marginBottom: 6,
    lineHeight: 20,
  },
  calloutBox: {
    borderLeftWidth: 4,
    borderRadius: 8,
    padding: 13,
    marginVertical: 8,
  },
  calloutText: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  codeBlock: {
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    padding: 12,
    marginVertical: 8,
  },
  codeBlockText: {
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
    fontSize: 12.5,
    color: "#1e293b",
    lineHeight: 18,
  },
  audioWebViewContainer: {
    width: "100%",
    height: 150,
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: "#0f172a",
  },
});
