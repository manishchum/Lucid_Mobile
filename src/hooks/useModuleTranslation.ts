import { useState, useEffect, useMemo, useCallback } from "react";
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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Deterministic FNV-1a 32-bit hash (base36) for cache key invalidation on content changes. */
function hashContent(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Fetch a translation from Google Translate with exponential backoff on 429 / 5xx.
 * Returns the full concatenated translated string, or null on failure.
 */
async function fetchGoogleTranslation(
  queryText: string,
  targetLang: string,
  maxRetries: number = 2,
): Promise<string | null> {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(queryText)}`;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        const data = await response.json();
        const segments = Array.isArray(data?.[0]) ? data[0] : [];
        const fullText = segments
          .map((seg: any) => (seg && seg[0] != null ? String(seg[0]) : ""))
          .join("");
        return fullText.trim() ? fullText : null;
      }

      const isRetryable = response.status === 429 || response.status >= 500;
      if (!isRetryable || attempt === maxRetries) {
        console.warn(`[Unified Translation] HTTP ${response.status} on attempt ${attempt + 1}`);
        return null;
      }
    } catch (err) {
      if (attempt === maxRetries) {
        console.warn("[Unified Translation] Network error on final attempt:", err);
        return null;
      }
    }

    const backoffMs = 800 * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
    await sleep(backoffMs);
  }

  return null;
}

/** Pack strings into chunks bounded by both item count and URL-encoded character length. */
function buildTranslationChunks(
  texts: string[],
  maxItems: number = 15,
  maxEncodedChars: number = 1600,
): string[][] {
  const chunks: string[][] = [];
  let current: string[] = [];
  let currentLen = 0;

  for (const text of texts) {
    const normalized = text.replace(/\r?\n+/g, " ").trim();
    const encodedLen = encodeURIComponent(normalized).length + 3; // +3 for "%0A"

    if (
      current.length > 0 &&
      (current.length >= maxItems || currentLen + encodedLen > maxEncodedChars)
    ) {
      chunks.push(current);
      current = [];
      currentLen = 0;
    }

    current.push(text);
    currentLen += encodedLen;
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks;
}

async function translateTextBatch(
  texts: string[],
  targetLang: string = "hi",
): Promise<{ translations: string[]; hasErrors: boolean }> {
  const uniqueTexts = Array.from(new Set(texts.map((t) => t.trim()).filter(Boolean)));
  if (uniqueTexts.length === 0) return { translations: [], hasErrors: false };

  const translationMap: Record<string, string> = {};
  const textsToFetch: string[] = [];
  let hasErrors = false;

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
    const chunks = buildTranslationChunks(textsToFetch);

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const normalizedInputs = chunk.map((t) => t.replace(/\r?\n+/g, " ").trim());
      const joinedTexts = normalizedInputs.join("\n");

      const fullTranslated = await fetchGoogleTranslation(joinedTexts, targetLang);

      if (fullTranslated !== null) {
        const translatedLines = fullTranslated.split("\n");

        if (translatedLines.length === chunk.length) {
          chunk.forEach((orig, idx) => {
            const trans = (translatedLines[idx] ?? "").trim();
            if (trans) {
              translationMap[orig] = trans;
              translationMemoryCache.set(`${targetLang}:${orig}`, trans);
            } else {
              hasErrors = true;
              translationMap[orig] = orig;
            }
          });
        } else {
          // Line-count mismatch (e.g. API inserted/dropped a newline): translate items individually
          for (let j = 0; j < chunk.length; j++) {
            const orig = chunk[j];
            const single = await fetchGoogleTranslation(normalizedInputs[j], targetLang);
            if (single !== null && single.trim()) {
              const trans = single.trim();
              translationMap[orig] = trans;
              translationMemoryCache.set(`${targetLang}:${orig}`, trans);
            } else {
              hasErrors = true;
              translationMap[orig] = orig;
            }
            if (j < chunk.length - 1) {
              await sleep(120);
            }
          }
        }
      } else {
        hasErrors = true;
        chunk.forEach((orig) => {
          translationMap[orig] = orig;
        });
      }

      // Pace requests to avoid triggering 429 rate limits
      if (i < chunks.length - 1) {
        await sleep(220);
      }
    }
  }

  const translations = texts.map((t) => {
    const trimmed = t.trim();
    if (!trimmed) return "";
    let trans = translationMap[trimmed] || t;
    if (targetLang === "hi") {
      trans = simplifyHindiText(trans);
    }
    return trans;
  });

  return { translations, hasErrors };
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
  const [translationError, setTranslationError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [translationState, setTranslationState] = useState<{
    key: string;
    sections: ParsedSection[] | null;
    flashcards: Flashcard[] | null;
  }>({ key: "", sections: null, flashcards: null });

  const retryTranslation = useCallback(() => {
    setTranslationError(false);
    setRetryCount((c) => c + 1);
  }, []);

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
      setTranslationError(false);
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
      setTranslationError(false);
      try {
        const contentHash = hashContent(`${htmlContent ?? ""}::${JSON.stringify(rawFlashcards)}`);
        const cacheKey = `lucid_module_unified_trans_v7_${moduleId}_${targetLang}_${contentHash}`;
        const cached = await AsyncStorage.getItem(cacheKey);

        if (cached && isCurrent) {
          const { sections, flashcards } = JSON.parse(cached);
          console.log("[Unified Translation] Loaded cached translation from AsyncStorage for lang:", targetLang);
          setTranslationState({ key: currentKey, sections, flashcards });
          setTranslationError(false);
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

        // 2. Translate unique strings in character-budgeted batches
        const uniqueStrings = Array.from(new Set(stringsToTranslate.map(s => s.trim()).filter(Boolean)));
        
        console.log(`[Unified Translation] Translating ${uniqueStrings.length} unique strings to ${targetLang}...`);
        const { translations: translatedStrings, hasErrors } = await translateTextBatch(uniqueStrings, targetLang);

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
          setTranslationError(hasErrors);
          
          if (!hasErrors) {
            await AsyncStorage.setItem(
              cacheKey,
              JSON.stringify({ sections: newSections, flashcards: newFlashcards }),
            );
            console.log(`[Unified Translation] Persisted translation cache for ${targetLang} under key: ${cacheKey}`);
          } else {
            console.warn(`[Unified Translation] Skipped persisting cache for ${targetLang} due to partial/failed translation`);
          }
        }
      } catch (err: any) {
        console.error("[Unified Translation] Failed:", err);
        if (isCurrent) {
          setTranslationError(true);
        }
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
  }, [moduleId, htmlContent, JSON.stringify(flashcardData), targetLang, retryCount]);

  const isKeyMatch = translationState.key === currentKey;

  return {
    isTranslating,
    translationError,
    retryTranslation,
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
