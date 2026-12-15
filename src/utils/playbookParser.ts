// Shared Playbook HTML parser and media source resolver
// Mirrors the Web implementation in Lucid_Prototype/Frontend

export interface MediaItem {
  id: string;
  type: "video" | "audio" | "image";
  src: string;
  title: string;
  description: string;
}

export interface TableData {
  headers: string[];
  rows: string[][];
  numericCols?: boolean[];
}

export type ContentBlock =
  | { type: "media"; media: MediaItem }
  | { type: "paragraph"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "table"; table: TableData }
  | { type: "blockquote"; text: string }
  | { type: "figcaption"; text: string };

export interface SubHeading {
  title: string;
  blocks: ContentBlock[];
  // Legacy fields retained for backward compatibility with cached translations
  paragraphs: string[];
  listItems: string[];
  orderedItems: string[];
  tableData: TableData | null;
  blockquote: string | null;
  figcaption: string | null;
  media: MediaItem[];
}

export interface ParsedSection {
  id: string;
  heading: string;
  displayLabel: string;
  sectionClass: string;
  subHeadings: SubHeading[];
  rawBullets: string[];
}

export type MediaSourceKind = "direct" | "youtube" | "google-drive" | "link";

export interface ResolvedMediaSource {
  kind: MediaSourceKind;
  url: string;
  embedUrl?: string;
}

export function rewriteSupabaseSignedUrlsToPublic(html: string): string {
  if (!html) return html;
  return html.replace(
    /https?:\/\/([^.]+)\.supabase\.co\/storage\/v1\/object\/sign\/([^?"'<\s]+)(\?[^"'<>]*)?/gi,
    (_match, project, assetPath) =>
      `https://${project}.supabase.co/storage/v1/object/public/${assetPath}`,
  );
}

export function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&deg;/g, "°")
    .replace(/&#8211;/g, "–")
    .replace(/&#8212;/g, "—")
    .replace(/&nbsp;/g, " ");
}

export function stripTags(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<strong[^>]*>/gi, "")
      .replace(/<\/strong>/gi, "")
      .replace(/<em[^>]*>/gi, "")
      .replace(/<\/em>/gi, "")
      .replace(/<b[^>]*>/gi, "")
      .replace(/<\/b>/gi, "")
      .replace(/<i[^>]*>/gi, "")
      .replace(/<\/i>/gi, "")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function getAttrValue(attrs: string, attrName: string): string {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matcher = new RegExp(`${escaped}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i");
  const match = attrs.match(matcher);
  if (!match) return "";
  return decodeHtmlEntities((match[2] ?? match[3] ?? "").trim());
}

function sanitizeMediaUrl(url: string): string {
  if (!url) return "";
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return rewriteSupabaseSignedUrlsToPublic(trimmed);
  }
  return "";
}

function getYouTubeVideoId(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();

    if (host === "youtu.be") {
      const videoId = parsed.pathname.split("/").filter(Boolean)[0];
      return videoId || null;
    }

    if (
      host === "youtube.com" ||
      host === "m.youtube.com" ||
      host === "music.youtube.com" ||
      host === "youtube-nocookie.com"
    ) {
      const searchId = parsed.searchParams.get("v");
      if (searchId) return searchId;

      const pathParts = parsed.pathname.split("/").filter(Boolean);
      if (pathParts[0] === "embed" || pathParts[0] === "shorts") {
        return pathParts[1] || null;
      }
    }

    return null;
  } catch {
    return null;
  }
}

function getGoogleDriveFileId(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
    if (host !== "drive.google.com") return null;

    const pathParts = parsed.pathname.split("/").filter(Boolean);
    const fileIndex = pathParts.indexOf("file");
    const dIndex = pathParts.indexOf("d");

    if (fileIndex >= 0 && pathParts[fileIndex + 1] === "d") {
      return pathParts[fileIndex + 2] || null;
    }
    if (dIndex >= 0) {
      return pathParts[dIndex + 1] || null;
    }

    return parsed.searchParams.get("id") || null;
  } catch {
    return null;
  }
}

export function resolveMediaSource(
  url: string,
  type: "image" | "video" | "audio",
): ResolvedMediaSource {
  const safeUrl = sanitizeMediaUrl(url);
  if (!safeUrl) {
    return { kind: "link", url: "" };
  }

  const cleanPath = safeUrl.split(/[?#]/)[0];
  const directPatterns: Record<"image" | "video" | "audio", RegExp> = {
    image: /\.(png|jpe?g|gif|webp|bmp|svg)$/i,
    video: /\.(mp4|mov|webm|m4v|avi)$/i,
    audio: /\.(mp3|wav|m4a|aac|ogg|flac)$/i,
  };

  if (directPatterns[type].test(cleanPath)) {
    return { kind: "direct", url: safeUrl };
  }

  if (type === "video") {
    const youtubeId = getYouTubeVideoId(safeUrl);
    if (youtubeId) {
      return {
        kind: "youtube",
        url: safeUrl,
        embedUrl: `https://www.youtube.com/embed/${youtubeId}?playsinline=1&rel=0`,
      };
    }

    const driveId = getGoogleDriveFileId(safeUrl);
    if (driveId) {
      return {
        kind: "google-drive",
        url: safeUrl,
        embedUrl: `https://drive.google.com/file/d/${driveId}/preview`,
      };
    }
  }

  if (type === "audio") {
    const driveId = getGoogleDriveFileId(safeUrl);
    if (driveId) {
      return {
        kind: "google-drive",
        url: safeUrl,
        embedUrl: `https://drive.google.com/file/d/${driveId}/preview`,
      };
    }
  }

  // Supabase / CDN image URLs without file extension should still render as direct images
  if (type === "image") {
    return { kind: "direct", url: safeUrl };
  }

  return { kind: "link", url: safeUrl };
}

export function parseTable(tableHtml: string): TableData {
  const headers: string[] = [];
  const rows: string[][] = [];

  const theadMatch = tableHtml.match(/<thead[^>]*>([\s\S]*?)<\/thead>/i);
  if (theadMatch) {
    const thMatches = theadMatch[1].match(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi) ?? [];
    thMatches.forEach((th) => headers.push(stripTags(th)));
  } else {
    const firstRowMatch = tableHtml.match(/<tr[^>]*>([\s\S]*?)<\/tr>/i);
    if (firstRowMatch && /<th[\s>]/i.test(firstRowMatch[1])) {
      const thMatches = firstRowMatch[1].match(/<th[^>]*>([\s\S]*?)<\/th>/gi) ?? [];
      thMatches.forEach((th) => headers.push(stripTags(th)));
    }
  }

  const tbodyMatch = tableHtml.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
  const bodySource = tbodyMatch ? tbodyMatch[1] : tableHtml;
  const trMatches = bodySource.match(/<tr[^>]*>([\s\S]*?)<\/tr>/gi) ?? [];

  trMatches.forEach((tr) => {
    const cells = tr.match(/<td[^>]*>([\s\S]*?)<\/td>/gi) ?? [];
    if (cells.length > 0) {
      rows.push(cells.map((td) => stripTags(td)));
    }
  });

  const numCols = Math.max(headers.length, rows[0]?.length || 0);
  const numericCols: boolean[] = Array.from({ length: numCols }, (_, colIdx) => {
    const colTexts = rows
      .map((r) => (r[colIdx] || "").trim())
      .filter((t) => t.length > 0 && t !== "-" && t !== "—" && t !== "N/A");
    if (colTexts.length === 0) return false;
    return colTexts.every((t) =>
      /^[-+$₹€£]?\s*\d[\d,]*(?:\.\d+)?\s*%?$/.test(t),
    );
  });

  return { headers, rows, numericCols };
}

function isMeaningfulTitle(title: string): boolean {
  const trimmed = title.trim();
  return Boolean(trimmed) && !/^\d+$/.test(trimmed);
}

function parseFigureBlock(figureHtml: string, indexRef: { count: number }): ContentBlock | null {
  const openingMatch = figureHtml.match(/^<figure\b([^>]*)>/i);
  const attrs = openingMatch?.[1] ?? "";
  const mediaType = getAttrValue(attrs, "data-media-type").toLowerCase();
  const mediaSrc = sanitizeMediaUrl(getAttrValue(attrs, "data-media-src"));

  const captionMatch = figureHtml.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/i);
  const caption = captionMatch ? stripTags(captionMatch[1]) : "";

  if (
    mediaSrc &&
    (mediaType === "image" || mediaType === "video" || mediaType === "audio")
  ) {
    const id = getAttrValue(attrs, "data-media-id") || `media-${indexRef.count++}`;
    const rawTitle = getAttrValue(attrs, "data-media-title");
    const title = isMeaningfulTitle(rawTitle)
      ? rawTitle.trim()
      : isMeaningfulTitle(caption)
        ? caption
        : "";
    const rawDesc = getAttrValue(attrs, "data-media-description");
    const description = isMeaningfulTitle(rawDesc) ? rawDesc.trim() : "";
    return {
      type: "media",
      media: { id, type: mediaType, src: mediaSrc, title, description },
    };
  }

  // Fallback: <figure> wrapping a plain <img>, <video>, or <iframe>
  const imgMatch = figureHtml.match(/<img\b([^>]*)>/i);
  if (imgMatch) {
    const src = sanitizeMediaUrl(getAttrValue(imgMatch[1], "src"));
    if (src) {
      const alt = getAttrValue(imgMatch[1], "alt");
      const title = isMeaningfulTitle(caption)
        ? caption
        : isMeaningfulTitle(alt)
          ? alt.trim()
          : "";
      return {
        type: "media",
        media: {
          id: `media-${indexRef.count++}`,
          type: "image",
          src,
          title,
          description: "",
        },
      };
    }
  }

  const videoMatch = figureHtml.match(/<video\b([^>]*)>([\s\S]*?)<\/video>/i);
  if (videoMatch) {
    const srcAttr = getAttrValue(videoMatch[1], "src");
    const sourceMatch = videoMatch[2].match(/<source\b([^>]*)>/i);
    const src = sanitizeMediaUrl(
      srcAttr || (sourceMatch ? getAttrValue(sourceMatch[1], "src") : ""),
    );
    if (src) {
      return {
        type: "media",
        media: {
          id: `media-${indexRef.count++}`,
          type: "video",
          src,
          title: caption,
          description: "",
        },
      };
    }
  }

  const iframeMatch = figureHtml.match(/<iframe\b([^>]*)>/i);
  if (iframeMatch) {
    const src = sanitizeMediaUrl(getAttrValue(iframeMatch[1], "src"));
    if (src) {
      return {
        type: "media",
        media: {
          id: `media-${indexRef.count++}`,
          type: "video",
          src,
          title: caption || getAttrValue(iframeMatch[1], "title"),
          description: "",
        },
      };
    }
  }

  if (caption) {
    return { type: "figcaption", text: caption };
  }

  return null;
}

function parseListItems(listInnerHtml: string): string[] {
  const liMatches = listInnerHtml.match(/<li[^>]*>([\s\S]*?)<\/li>/gi) ?? [];
  return liMatches.map((li) => stripTags(li)).filter(Boolean);
}

export function parseOrderedBlocks(
  html: string,
  indexRef: { count: number } = { count: 0 },
): ContentBlock[] {
  if (!html) return [];

  const blocks: ContentBlock[] = [];
  const blockRegex =
    /<figure\b[^>]*>[\s\S]*?<\/figure>|<table\b[^>]*>[\s\S]*?<\/table>|<ul\b[^>]*>[\s\S]*?<\/ul>|<ol\b[^>]*>[\s\S]*?<\/ol>|<blockquote\b[^>]*>[\s\S]*?<\/blockquote>|<figcaption\b[^>]*>[\s\S]*?<\/figcaption>|<p\b[^>]*>[\s\S]*?<\/p>|<video\b[^>]*>[\s\S]*?<\/video>|<iframe\b[^>]*>[\s\S]*?<\/iframe>|<img\b[^>]*>/gi;

  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(html)) !== null) {
    const token = match[0];

    if (/^<figure\b/i.test(token)) {
      const block = parseFigureBlock(token, indexRef);
      if (block) blocks.push(block);
    } else if (/^<figcaption\b/i.test(token)) {
      const text = stripTags(token);
      const prev = blocks[blocks.length - 1];
      if (text && prev && prev.type === "media" && !prev.media.title) {
        prev.media.title = text;
      } else if (text) {
        blocks.push({ type: "figcaption", text });
      }
    } else if (/^<table\b/i.test(token)) {
      const table = parseTable(token);
      if (table.rows.length > 0 || table.headers.length > 0) {
        blocks.push({ type: "table", table });
      }
    } else if (/^<ul\b/i.test(token)) {
      const items = parseListItems(token);
      if (items.length > 0) blocks.push({ type: "ul", items });
    } else if (/^<ol\b/i.test(token)) {
      const items = parseListItems(token);
      if (items.length > 0) blocks.push({ type: "ol", items });
    } else if (/^<blockquote\b/i.test(token)) {
      const text = stripTags(token);
      if (text) blocks.push({ type: "blockquote", text });
    } else if (/^<p\b/i.test(token)) {
      // A <p> may wrap inline <img> tags; extract images and any remaining text
      const imgMatches = [...token.matchAll(/<img\b([^>]*)>/gi)];
      imgMatches.forEach((im) => {
        const src = sanitizeMediaUrl(getAttrValue(im[1], "src"));
        if (src) {
          const alt = getAttrValue(im[1], "alt");
          blocks.push({
            type: "media",
            media: {
              id: `media-${indexRef.count++}`,
              type: "image",
              src,
              title: isMeaningfulTitle(alt) ? alt.trim() : "",
              description: "",
            },
          });
        }
      });
      const text = stripTags(token.replace(/<img\b[^>]*>/gi, ""));
      if (text) {
        const prev = blocks[blocks.length - 1];
        const looksLikeCaption =
          text.length <= 120 &&
          !text.includes("\n") &&
          !/[.?!:]$/.test(text) &&
          !text.includes(". ");
        if (
          prev &&
          prev.type === "media" &&
          !prev.media.title &&
          looksLikeCaption
        ) {
          prev.media.title = text;
        } else {
          blocks.push({ type: "paragraph", text });
        }
      }
    } else if (/^<img\b/i.test(token)) {
      const attrsMatch = token.match(/^<img\b([^>]*)>/i);
      const src = attrsMatch
        ? sanitizeMediaUrl(getAttrValue(attrsMatch[1], "src"))
        : "";
      if (src) {
        blocks.push({
          type: "media",
          media: {
            id: `media-${indexRef.count++}`,
            type: "image",
            src,
            title: attrsMatch ? getAttrValue(attrsMatch[1], "alt") : "",
            description: "",
          },
        });
      }
    } else if (/^<video\b/i.test(token)) {
      const attrsMatch = token.match(/^<video\b([^>]*)>([\s\S]*?)<\/video>/i);
      if (attrsMatch) {
        const srcAttr = getAttrValue(attrsMatch[1], "src");
        const sourceMatch = attrsMatch[2].match(/<source\b([^>]*)>/i);
        const src = sanitizeMediaUrl(
          srcAttr || (sourceMatch ? getAttrValue(sourceMatch[1], "src") : ""),
        );
        if (src) {
          blocks.push({
            type: "media",
            media: {
              id: `media-${indexRef.count++}`,
              type: "video",
              src,
              title: getAttrValue(attrsMatch[1], "title"),
              description: "",
            },
          });
        }
      }
    } else if (/^<iframe\b/i.test(token)) {
      const attrsMatch = token.match(/^<iframe\b([^>]*)>/i);
      const src = attrsMatch
        ? sanitizeMediaUrl(getAttrValue(attrsMatch[1], "src"))
        : "";
      if (src) {
        blocks.push({
          type: "media",
          media: {
            id: `media-${indexRef.count++}`,
            type: "video",
            src,
            title: attrsMatch ? getAttrValue(attrsMatch[1], "title") : "",
            description: "",
          },
        });
      }
    }
  }

  return blocks;
}

function buildSubHeading(title: string, blocks: ContentBlock[]): SubHeading {
  const paragraphs: string[] = [];
  const listItems: string[] = [];
  const orderedItems: string[] = [];
  let tableData: TableData | null = null;
  let blockquote: string | null = null;
  let figcaption: string | null = null;
  const media: MediaItem[] = [];

  for (const b of blocks) {
    if (b.type === "paragraph") paragraphs.push(b.text);
    else if (b.type === "ul") listItems.push(...b.items);
    else if (b.type === "ol") orderedItems.push(...b.items);
    else if (b.type === "table" && !tableData) tableData = b.table;
    else if (b.type === "blockquote" && !blockquote) blockquote = b.text;
    else if (b.type === "figcaption" && !figcaption) figcaption = b.text;
    else if (b.type === "media") media.push(b.media);
  }

  return {
    title,
    blocks,
    paragraphs,
    listItems,
    orderedItems,
    tableData,
    blockquote,
    figcaption,
    media,
  };
}

export function deriveTabLabel(
  heading: string,
  sectionClass: string,
  sectionIndex: number,
): string {
  const cls = sectionClass.toLowerCase();
  const h = heading.toLowerCase();

  if (cls.includes("learning-objectives") || h.includes("learning objective"))
    return "Overview";
  if (cls.includes("module-summary") || h.includes("module summary"))
    return "Summary";
  if (cls.includes("activity") || h.includes("learning activity"))
    return "Activity";

  const sectionNumMatch = heading.match(/^section\s+(\d+)/i);
  if (sectionNumMatch) return `Section ${sectionNumMatch[1]}`;

  if (heading.length > 18) return heading.slice(0, 16) + "…";
  return heading || `Section ${sectionIndex + 1}`;
}

const PARSED_HTML_CACHE_LIMIT = 30;
const parsedHtmlCache = new Map<string, ParsedSection[]>();

export function parseHtmlContent(rawHtml: string): ParsedSection[] {
  if (!rawHtml) return [];
  const cached = parsedHtmlCache.get(rawHtml);
  if (cached) return cached;

  const html = rewriteSupabaseSignedUrlsToPublic(rawHtml);
  const indexRef = { count: 0 };

  const sectionRegex = /<section([^>]*)>([\s\S]*?)<\/section>/gi;
  const sectionMatches = [...html.matchAll(sectionRegex)];

  if (sectionMatches.length === 0) {
    const blocks = parseOrderedBlocks(html, indexRef);
    const result: ParsedSection[] = [
      {
        id: "main",
        heading: "Content",
        displayLabel: "Content",
        sectionClass: "",
        subHeadings: [buildSubHeading("", blocks)],
        rawBullets: [],
      },
    ];
    if (parsedHtmlCache.size >= PARSED_HTML_CACHE_LIMIT) {
      const oldestKey = parsedHtmlCache.keys().next().value;
      if (oldestKey !== undefined) parsedHtmlCache.delete(oldestKey);
    }
    parsedHtmlCache.set(rawHtml, result);
    return result;
  }

  const result = sectionMatches
    .map((match, idx) => {
      const sectionAttrs = match[1];
      const sectionHtml = match[2];

      const classMatch = sectionAttrs.match(/class=["']([^"']+)["']/);
      const sectionClass = classMatch ? classMatch[1] : "";

      const h2Match = sectionHtml.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
      const heading = h2Match ? stripTags(h2Match[1]) : `Section ${idx + 1}`;

      const displayLabel = deriveTabLabel(heading, sectionClass, idx);

      const preH3Content = sectionHtml.split(/<h3/i)[0] || "";
      let preH3Remaining = preH3Content.replace(/<h2[^>]*>[\s\S]*?<\/h2>/i, "");

      const rawBullets: string[] = [];
      const topOlMatch = preH3Remaining.match(/<ol[^>]*>([\s\S]*?)<\/ol>/i);
      if (topOlMatch) {
        rawBullets.push(...parseListItems(topOlMatch[1]));
        preH3Remaining = preH3Remaining.replace(topOlMatch[0], "");
      } else {
        const topUlMatch = preH3Remaining.match(/<ul[^>]*>([\s\S]*?)<\/ul>/i);
        if (topUlMatch) {
          rawBullets.push(...parseListItems(topUlMatch[1]));
          preH3Remaining = preH3Remaining.replace(topUlMatch[0], "");
        }
      }

      const subHeadings: SubHeading[] = [];

      // Preserve any media, paragraphs, or tables in preH3Content (e.g., Overview or Summary)
      const preBlocks = parseOrderedBlocks(preH3Remaining, indexRef);
      if (preBlocks.length > 0) {
        subHeadings.push(buildSubHeading("", preBlocks));
      }

      const h3Regex = /<h3[^>]*>([\s\S]*?)<\/h3>([\s\S]*?)(?=<h3|$)/gi;
      const h3Matches = [...sectionHtml.matchAll(h3Regex)];

      h3Matches.forEach((h3) => {
        const title = stripTags(h3[1]);
        const rawBody = h3[2] ?? "";
        const blocks = parseOrderedBlocks(rawBody, indexRef);
        subHeadings.push(buildSubHeading(title, blocks));
      });

      return {
        id: `section-${idx}`,
        heading,
        displayLabel,
        sectionClass,
        subHeadings,
        rawBullets,
      };
    })
    .filter((section) => section.sectionClass !== "activity");

  if (parsedHtmlCache.size >= PARSED_HTML_CACHE_LIMIT) {
    const oldestKey = parsedHtmlCache.keys().next().value;
    if (oldestKey !== undefined) parsedHtmlCache.delete(oldestKey);
  }
  parsedHtmlCache.set(rawHtml, result);
  return result;
}
