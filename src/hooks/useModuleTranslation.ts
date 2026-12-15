import { useState, useEffect, useMemo } from "react";
import { Alert } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { simplifyHindiText } from "../screens/home/sections/HindiSimplifier";
import {
  parseHtmlContent,
  type ContentBlock,
  type MediaItem,
  type ParsedSection,
  type SubHeading,
  type TableData,
} from "../utils/playbookParser";

export type { ContentBlock, MediaItem, ParsedSection, SubHeading, TableData };

export type SupportedLang = string;

export interface Flashcard {
  heading: string;
  points: string[];
}

// ─── Batch Translation Utilities ─────────────────────────────────────────────

const translationMemoryCache = new Map<string, string>();

async function translateTextBatch(
  texts: string[],
  targetLang: string = "hi",
): Promise<string[]> {
  const uniqueTexts = Array.from(new Set(texts.map(t => t.trim()).filter(Boolean)));
  if (uniqueTexts.length === 0) return [];

  const translationMap: Record<string, string> = {};
  const textsToFetch: string[] = [];

  // Check in-memory cache first
  uniqueTexts.forEach((text) => {
    const cacheKey = `${targetLang}:${text}`;
    if (translationMemoryCache.has(cacheKey)) {
      translationMap[text] = translationMemoryCache.get(cacheKey)!;
    } else {
      textsToFetch.push(text);
    }
  });

  if (textsToFetch.length > 0) {
    const chunkSize = 12; // Larger chunk size to reduce network call count

    for (let i = 0; i < textsToFetch.length; i += chunkSize) {
      const chunk = textsToFetch.slice(i, i + chunkSize);
      try {
        const joinedTexts = chunk.join("\n");
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${targetLang}&dt=t&q=${encodeURIComponent(joinedTexts)}`;
        const response = await fetch(url);
        if (!response.ok) {
          if (response.status === 429) {
            // Silently fallback to original text on rate limit
            chunk.forEach((text) => {
              translationMap[text] = text;
            });
            continue;
          }
          throw new Error(`HTTP error! status: ${response.status}`);
        }
        const data = await response.json();
        const segments = data[0] || [];

        segments.forEach((seg: any) => {
          if (seg && seg[0] !== undefined && seg[1] !== undefined) {
            const translatedText = String(seg[0]).replace(/\n$/, "");
            const originalText = String(seg[1]).replace(/\n$/, "");
            if (originalText.trim()) {
              const orig = originalText.trim();
              const trans = translatedText.trim();
              translationMap[orig] = trans;
              translationMemoryCache.set(`${targetLang}:${orig}`, trans);
            }
          }
        });

        // Positional fallback
        chunk.forEach((originalText, index) => {
          const trimmed = originalText.trim();
          if (!translationMap[trimmed] && segments[index]) {
            const trans = String(segments[index][0] || "").replace(/\n$/, "").trim();
            if (trans) {
              translationMap[trimmed] = trans;
              translationMemoryCache.set(`${targetLang}:${trimmed}`, trans);
            }
          }
        });

        // Small delay between batch calls to prevent hitting 429 rate limit
        if (i + chunkSize < textsToFetch.length) {
          await new Promise((resolve) => setTimeout(resolve, 60));
        }
      } catch (err) {
        chunk.forEach((text) => {
          translationMap[text.trim()] = text;
        });
      }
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

// ─── Custom translation hook ───────────────────────────────────────────────

const EMPTY_ARRAY: Flashcard[] = [];

export function useModuleTranslation(
  moduleId: string | null,
  htmlContent: string | null,
  flashcardData: Flashcard[] | null,
  targetLang: SupportedLang,
) {
  const [isTranslating, setIsTranslating] = useState(false);
  const [translationState, setTranslationState] = useState<{
    key: string;
    sections: ParsedSection[] | null;
    flashcards: Flashcard[] | null;
  }>({ key: "", sections: null, flashcards: null });

  const rawSections = useMemo(() => parseHtmlContent(htmlContent ?? ""), [htmlContent]);
  const rawFlashcards = useMemo(() => flashcardData ?? EMPTY_ARRAY, [flashcardData]);
  const currentKey = `${moduleId ?? ""}::${targetLang}::${htmlContent?.length ?? 0}::${rawFlashcards.length}`;

  useEffect(() => {
    if (targetLang === "en") {
      setTranslationState({
        key: currentKey,
        sections: rawSections,
        flashcards: rawFlashcards,
      });
      setIsTranslating(false);
      return;
    }

    console.log("[Unified Translation] targetLang:", targetLang, "rawSections:", rawSections.length, "rawFlashcards:", rawFlashcards.length);

    let isCurrent = true;

    const translateModule = async () => {
      if (!moduleId) {
        console.warn("[Unified Translation] translateModule called but moduleId is null/empty");
        return;
      }

      setIsTranslating(true);
      try {
        const cacheKey = `lucid_module_unified_trans_v6_${moduleId}_${targetLang}`;
        const cached = await AsyncStorage.getItem(cacheKey);

        if (cached && isCurrent) {
          const { sections, flashcards } = JSON.parse(cached);
          console.log("[Unified Translation] Loaded cached translation from AsyncStorage for lang:", targetLang);
          setTranslationState({ key: currentKey, sections, flashcards });
          setIsTranslating(false);
          return;
        }

        // 1. Gather all unique strings from sections and flashcards
        const stringsToTranslate: string[] = [];

        // From sections:
        rawSections.forEach((sec) => {
          if (sec.heading) stringsToTranslate.push(sec.heading);
          sec.subHeadings.forEach((sub) => {
            if (sub.title) stringsToTranslate.push(sub.title);
            sub.blocks.forEach((block) => {
              if (
                block.type === "paragraph" ||
                block.type === "blockquote" ||
                block.type === "figcaption" ||
                block.type === "heading" ||
                block.type === "callout"
              ) {
                if (block.text) stringsToTranslate.push(block.text);
              } else if (block.type === "ul" || block.type === "ol") {
                block.items.forEach((item) => {
                  if (item) stringsToTranslate.push(item);
                });
              } else if (block.type === "table") {
                block.table.headers.forEach((h) => {
                  if (h) stringsToTranslate.push(h);
                });
                block.table.rows.forEach((row) => {
                  row.forEach((cell) => {
                    if (cell) stringsToTranslate.push(cell);
                  });
                });
              } else if (block.type === "media") {
                if (block.media.title) stringsToTranslate.push(block.media.title);
                if (block.media.description) stringsToTranslate.push(block.media.description);
              }
            });
          });
          sec.rawBullets.forEach((b) => {
            if (b) stringsToTranslate.push(b);
          });
        });

        // From flashcards:
        rawFlashcards.forEach((card) => {
          if (card.heading) stringsToTranslate.push(card.heading);
          card.points.forEach((p) => {
            if (p) stringsToTranslate.push(p);
          });
        });

        // 2. Translate unique strings in chunks of 5
        const uniqueStrings = Array.from(new Set(stringsToTranslate.map(s => s.trim()).filter(Boolean)));
        
        console.log(`[Unified Translation] Translating ${uniqueStrings.length} unique strings to ${targetLang}...`);
        const translatedStrings = await translateTextBatch(uniqueStrings, targetLang);

        // 3. Map translated strings back
        const translationMap: Record<string, string> = {};
        uniqueStrings.forEach((orig, idx) => {
          translationMap[orig] = translatedStrings[idx] || orig;
        });

        const lookup = (text?: string | null): string => {
          if (!text || !text.trim()) return "";
          const trimmed = text.trim();
          return translationMap[trimmed] || text;
        };

        // 4. Construct translated sections
        const translateBlock = (block: ContentBlock): ContentBlock => {
          if (
            block.type === "paragraph" ||
            block.type === "blockquote" ||
            block.type === "heading" ||
            block.type === "callout"
          ) {
            return { ...block, text: lookup(block.text), runs: undefined };
          }
          if (block.type === "figcaption") {
            return { ...block, text: lookup(block.text) };
          }
          if (block.type === "ul" || block.type === "ol") {
            return {
              ...block,
              items: block.items.map((item) => lookup(item)),
              itemRuns: undefined,
            };
          }
          if (block.type === "table") {
            return {
              ...block,
              table: {
                ...block.table,
                headers: block.table.headers.map((h) => lookup(h)),
                rows: block.table.rows.map((row) => row.map((cell) => lookup(cell))),
              },
            };
          }
          if (block.type === "media") {
            return {
              ...block,
              media: {
                ...block.media,
                title: block.media.title ? lookup(block.media.title) : "",
                description: block.media.description ? lookup(block.media.description) : "",
              },
            };
          }
          return block;
        };

        const newSections: ParsedSection[] = rawSections.map((sec) => ({
          ...sec,
          heading: lookup(sec.heading),
          subHeadings: sec.subHeadings.map((sub) => ({
            ...sub,
            title: lookup(sub.title),
            blocks: sub.blocks.map(translateBlock),
            paragraphs: sub.paragraphs.map((p) => lookup(p)),
            listItems: sub.listItems.map((li) => lookup(li)),
            orderedItems: sub.orderedItems.map((oi) => lookup(oi)),
            tableData: sub.tableData
              ? {
                  ...sub.tableData,
                  headers: sub.tableData.headers.map((h) => lookup(h)),
                  rows: sub.tableData.rows.map((row) => row.map((cell) => lookup(cell))),
                }
              : null,
            blockquote: sub.blockquote ? lookup(sub.blockquote) : null,
            figcaption: sub.figcaption ? lookup(sub.figcaption) : null,
          })),
          rawBullets: sec.rawBullets.map((b) => lookup(b)),
        }));

        // 5. Construct translated flashcards
        const newFlashcards: Flashcard[] = rawFlashcards.map((card) => ({
          ...card,
          heading: lookup(card.heading),
          points: card.points.map((p) => lookup(p)),
        }));

        if (isCurrent) {
          setTranslationState({
            key: currentKey,
            sections: newSections,
            flashcards: newFlashcards,
          });
          
          // Save to cache
          await AsyncStorage.setItem(
            cacheKey,
            JSON.stringify({ sections: newSections, flashcards: newFlashcards }),
          );
          console.log(`[Unified Translation] Persisted translation cache for ${targetLang} under key: ${cacheKey}`);
        }
      } catch (err: any) {
        console.error("[Unified Translation] Failed:", err);
        Alert.alert("Translation Failed", err?.message || String(err));
      } finally {
        if (isCurrent) {
          setIsTranslating(false);
        }
      }
    };

    translateModule();

    return () => {
      isCurrent = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moduleId, htmlContent, JSON.stringify(flashcardData), targetLang]);

  const isKeyMatch = translationState.key === currentKey;

  return {
    isTranslating,
    translatedSections:
      targetLang === "en"
        ? rawSections
        : isKeyMatch
          ? translationState.sections
          : null,
    translatedFlashcards:
      targetLang === "en"
        ? rawFlashcards
        : isKeyMatch
          ? translationState.flashcards
          : null,
  };
}
