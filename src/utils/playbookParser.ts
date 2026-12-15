import { parseFragment } from "parse5";
import { adapter as domAdapter } from "parse5-htmlparser2-tree-adapter";
import type { ChildNode, Document, Element, Text } from "domhandler";

// Shared Playbook HTML parser and media source resolver
// Mirrors the Web implementation in Lucid_Prototype/Frontend.
// HTML is parsed into a real DOM and walked in document order, so the
// block order always matches what the web renders.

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

export interface InlineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  href?: string;
}

export type CalloutVariant = "info" | "warning" | "tip" | "definition";

export type ContentBlock =
  | { type: "media"; media: MediaItem }
  | { type: "heading"; level: 1 | 2 | 3 | 4; text: string; runs?: InlineRun[] }
  | { type: "paragraph"; text: string; runs?: InlineRun[] }
  | {
      type: "ul";
      items: string[];
      itemRuns?: (InlineRun[] | undefined)[];
      itemDepths?: number[];
    }
  | {
      type: "ol";
      items: string[];
      itemRuns?: (InlineRun[] | undefined)[];
      itemDepths?: number[];
      itemNumbers?: number[];
    }
  | { type: "table"; table: TableData }
  | { type: "blockquote"; text: string; runs?: InlineRun[] }
  | { type: "callout"; variant: CalloutVariant; text: string; runs?: InlineRun[] }
  | { type: "code"; text: string }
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

// ─── DOM helpers ──────────────────────────────────────────────────────────────

/**
 * Parses HTML with a WHATWG-compliant parser (the same tree-building rules a
 * browser uses), so misnested markup is restructured exactly like on the web
 * (stray content in tables, implied <p> closing, list nesting, …).
 */
function parseDom(html: string): Document {
  return parseFragment(html, { treeAdapter: domAdapter }) as unknown as Document;
}

// TEMP diagnostics (dev only): remove once playbook media issues are resolved.
function dbg(...args: unknown[]) {
  if (typeof __DEV__ !== "undefined" && __DEV__) {
    // eslint-disable-next-line no-console
    console.log("[PlaybookParser]", ...args);
  }
}

function snippet(el: Element, max = 400): string {
  const attrs = Object.entries(el.attribs || {})
    .map(([k, v]) => `${k}="${String(v).slice(0, 160)}"`)
    .join(" ");
  return `<${el.name} ${attrs}>`.slice(0, max);
}

function isEl(node: ChildNode | null | undefined): node is Element {
  return !!node && node.type === "tag";
}

function isTextNode(node: ChildNode | null | undefined): node is Text {
  return !!node && node.type === "text";
}

function attr(el: Element, name: string): string {
  return (el.attribs?.[name] ?? "").trim();
}

function classOf(el: Element): string {
  return attr(el, "class").toLowerCase();
}

const SKIP_TAGS = new Set(["script", "style", "head", "template", "noscript", "svg"]);
const MEDIA_TAGS = new Set(["img", "audio", "video", "iframe"]);
const HEADING_TAGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);
const BLOCK_TAGS = new Set([
  "p", "div", "section", "article", "main", "header", "footer", "aside", "nav",
  "ul", "ol", "li", "dl", "dt", "dd", "table", "blockquote", "pre", "figure",
  "figcaption", "hr", "details", "summary", "form", "fieldset", "center",
  ...HEADING_TAGS,
]);

function findDescendant(
  nodes: ChildNode[],
  predicate: (el: Element) => boolean,
): Element | null {
  for (const node of nodes) {
    if (!isEl(node)) continue;
    if (predicate(node)) return node;
    const inner = findDescendant(node.children as ChildNode[], predicate);
    if (inner) return inner;
  }
  return null;
}

/** Media nodes inside `el` in document order; a <figure> counts as one unit. */
function collectMediaNodes(nodes: ChildNode[], out: ChildNode[] = []): ChildNode[] {
  for (const node of nodes) {
    if (!isEl(node)) continue;
    if (node.name === "figure" || MEDIA_TAGS.has(node.name)) {
      out.push(node);
    } else {
      collectMediaNodes(node.children as ChildNode[], out);
    }
  }
  return out;
}

function hasBlockOrMedia(el: Element): boolean {
  return !!findDescendant(
    el.children as ChildNode[],
    (e) => BLOCK_TAGS.has(e.name) || MEDIA_TAGS.has(e.name),
  );
}

function rawText(nodes: ChildNode[]): string {
  let out = "";
  for (const node of nodes) {
    if (isTextNode(node)) out += node.data;
    else if (isEl(node)) {
      if (SKIP_TAGS.has(node.name)) continue;
      if (node.name === "br") out += "\n";
      else out += rawText(node.children as ChildNode[]);
    }
  }
  return out;
}

// ─── Inline runs ──────────────────────────────────────────────────────────────

interface RunState {
  bold: boolean;
  italic: boolean;
  code: boolean;
  href?: string;
}

function collectRuns(
  nodes: ChildNode[],
  state: RunState,
  out: InlineRun[],
  flags: { formatted: boolean },
): void {
  for (const node of nodes) {
    if (isTextNode(node)) {
      const text = node.data.replace(/[\s ]+/g, " ");
      if (!text) continue;
      const run: InlineRun = { text };
      if (state.bold) run.bold = true;
      if (state.italic) run.italic = true;
      if (state.code) run.code = true;
      if (state.href) run.href = state.href;
      out.push(run);
      continue;
    }
    if (!isEl(node) || SKIP_TAGS.has(node.name) || MEDIA_TAGS.has(node.name)) continue;

    const tag = node.name;
    if (tag === "br") {
      out.push({ text: "\n" });
      continue;
    }

    const next: RunState = { ...state };
    if (tag === "strong" || tag === "b") {
      next.bold = true;
      flags.formatted = true;
    } else if (tag === "em" || tag === "i" || tag === "cite") {
      next.italic = true;
      flags.formatted = true;
    } else if (tag === "code" || tag === "kbd" || tag === "samp") {
      next.code = true;
      flags.formatted = true;
    } else if (tag === "a") {
      const href = sanitizeMediaUrl(attr(node, "href"));
      if (href) {
        next.href = href;
        flags.formatted = true;
      }
    }

    const isBlockish = BLOCK_TAGS.has(tag) && tag !== "li";
    if (isBlockish && out.length > 0 && !out[out.length - 1].text.endsWith("\n")) {
      out.push({ text: "\n" });
    }
    collectRuns(node.children as ChildNode[], next, out, flags);
    if (isBlockish && out.length > 0 && !out[out.length - 1].text.endsWith("\n")) {
      out.push({ text: "\n" });
    }
  }
}

function finalizeRuns(
  rawRuns: InlineRun[],
  formatted: boolean,
): { text: string; runs?: InlineRun[] } {
  // Merge neighbours with identical styling
  const merged: InlineRun[] = [];
  for (const run of rawRuns) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      Boolean(prev.bold) === Boolean(run.bold) &&
      Boolean(prev.italic) === Boolean(run.italic) &&
      Boolean(prev.code) === Boolean(run.code) &&
      prev.href === run.href
    ) {
      prev.text += run.text;
    } else {
      merged.push({ ...run });
    }
  }

  // Tidy whitespace around line breaks and collapse blank lines
  merged.forEach((r) => {
    r.text = r.text.replace(/[ ]*\n[ ]*/g, "\n").replace(/\n{3,}/g, "\n\n");
  });
  if (merged.length === 0) return { text: "" };
  merged[0].text = merged[0].text.replace(/^\s+/, "");
  merged[merged.length - 1].text = merged[merged.length - 1].text.replace(/\s+$/, "");
  // Collapse double spaces that appear at style boundaries
  for (let i = 1; i < merged.length; i++) {
    if (/\s$/.test(merged[i - 1].text) && /^ /.test(merged[i].text)) {
      merged[i].text = merged[i].text.replace(/^ +/, "");
    }
  }
  const runs = merged.filter((r) => r.text.length > 0);
  const text = runs.map((r) => r.text).join("").trim();
  if (!text) return { text: "" };
  if (!formatted) return { text };
  return { text, runs };
}

function inlineFromNodes(nodes: ChildNode[]): { text: string; runs?: InlineRun[] } {
  const out: InlineRun[] = [];
  const flags = { formatted: false };
  collectRuns(nodes, { bold: false, italic: false, code: false }, out, flags);
  return finalizeRuns(out, flags.formatted);
}

export function parseInlineRuns(html: string): {
  text: string;
  runs?: InlineRun[];
} {
  if (!html) return { text: "" };
  return inlineFromNodes(parseDom(html).children as ChildNode[]);
}

const DEFAULT_WEB_ORIGIN = "https://api.workfloww.ai";

function sanitizeMediaUrl(url: string): string {
  if (!url) return "";
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return rewriteSupabaseSignedUrlsToPublic(trimmed);
  }
  if (/^data:(image|audio|video)\//i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith("//")) {
    return rewriteSupabaseSignedUrlsToPublic(`https:${trimmed}`);
  }
  if (trimmed.startsWith("/")) {
    return rewriteSupabaseSignedUrlsToPublic(
      `${DEFAULT_WEB_ORIGIN.replace(/\/+$/, "")}${trimmed}`,
    );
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
    // Treat non-Drive audio URLs (e.g. Supabase/CDN/proxy URLs without file extension)
    // as direct playable audio so the native audio player is always shown.
    return { kind: "direct", url: safeUrl };
  }

  // Supabase / CDN image URLs without file extension should still render as direct images
  if (type === "image") {
    return { kind: "direct", url: safeUrl };
  }

  return { kind: "link", url: safeUrl };
}

// ─── Tables ───────────────────────────────────────────────────────────────────

function collectRows(nodes: ChildNode[], out: Element[]): void {
  for (const node of nodes) {
    if (!isEl(node)) continue;
    if (node.name === "tr") out.push(node);
    else if (node.name === "thead" || node.name === "tbody" || node.name === "tfoot") {
      collectRows(node.children as ChildNode[], out);
    }
  }
}

function cellText(cell: Element): string {
  return inlineFromNodes(cell.children as ChildNode[]).text;
}

function parseTableElement(table: Element): TableData {
  const headers: string[] = [];
  const rows: string[][] = [];

  const thead = (table.children as ChildNode[]).find(
    (c): c is Element => isEl(c) && c.name === "thead",
  );
  const headRows: Element[] = [];
  if (thead) collectRows(thead.children as ChildNode[], headRows);

  const bodyRows: Element[] = [];
  collectRows(
    (table.children as ChildNode[]).filter((c) => !(isEl(c) && c.name === "thead")),
    bodyRows,
  );

  const cellsOf = (tr: Element) =>
    (tr.children as ChildNode[]).filter(
      (c): c is Element => isEl(c) && (c.name === "td" || c.name === "th"),
    );

  if (headRows.length > 0) {
    cellsOf(headRows[0]).forEach((c) => headers.push(cellText(c)));
  } else if (bodyRows.length > 0) {
    const firstCells = cellsOf(bodyRows[0]);
    if (firstCells.length > 0 && firstCells.every((c) => c.name === "th")) {
      firstCells.forEach((c) => headers.push(cellText(c)));
      bodyRows.shift();
    }
  }

  bodyRows.forEach((tr) => {
    const cells = cellsOf(tr);
    if (cells.length > 0) rows.push(cells.map(cellText));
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

export function parseTable(tableHtml: string): TableData {
  const doc = parseDom(tableHtml);
  const table = findDescendant(doc.children as ChildNode[], (e) => e.name === "table");
  if (!table) return { headers: [], rows: [], numericCols: [] };
  return parseTableElement(table);
}

// ─── Media ────────────────────────────────────────────────────────────────────

function isMeaningfulTitle(title: string): boolean {
  const trimmed = title.trim();
  return Boolean(trimmed) && !/^\d+$/.test(trimmed);
}

type BlockCtx = {
  indexRef: { count: number };
  skip: Set<Element>;
};

function mediaFromElement(
  el: Element,
  ctx: BlockCtx,
  caption = "",
): ContentBlock | null {
  const nextId = () => `media-${ctx.indexRef.count++}`;
  const tag = el.name;

  if (tag === "img") {
    const src = sanitizeMediaUrl(attr(el, "src") || attr(el, "data-src"));
    if (!src) {
      dbg("DROPPED img (no usable src):", snippet(el));
      return null;
    }
    const alt = attr(el, "alt");
    const title = isMeaningfulTitle(caption)
      ? caption.trim()
      : isMeaningfulTitle(alt)
        ? alt
        : "";
    return {
      type: "media",
      media: { id: nextId(), type: "image", src, title, description: "" },
    };
  }

  if (tag === "video" || tag === "audio") {
    const sourceEl = findDescendant(
      el.children as ChildNode[],
      (e) => e.name === "source" && !!attr(e, "src"),
    );
    const src = sanitizeMediaUrl(attr(el, "src") || (sourceEl ? attr(sourceEl, "src") : ""));
    if (!src) {
      dbg(`DROPPED ${tag} (no usable src):`, snippet(el));
      return null;
    }
    const title =
      caption || attr(el, "title") || attr(el, "aria-label") || (tag === "audio" ? "Audio" : "");
    return {
      type: "media",
      media: { id: nextId(), type: tag, src, title, description: "" },
    };
  }

  if (tag === "iframe") {
    const src = sanitizeMediaUrl(attr(el, "src"));
    if (!src) {
      dbg("DROPPED iframe (no usable src):", snippet(el));
      return null;
    }
    return {
      type: "media",
      media: {
        id: nextId(),
        type: "video",
        src,
        title: caption || attr(el, "title"),
        description: "",
      },
    };
  }

  return null;
}

function parseFigure(el: Element, ctx: BlockCtx): ContentBlock | null {
  const captionEl = findDescendant(el.children as ChildNode[], (e) => e.name === "figcaption");
  const caption = captionEl ? inlineFromNodes(captionEl.children as ChildNode[]).text : "";

  const mediaType = attr(el, "data-media-type").toLowerCase();
  const mediaSrc = sanitizeMediaUrl(attr(el, "data-media-src"));
  if (mediaSrc && (mediaType === "image" || mediaType === "video" || mediaType === "audio")) {
    const id = attr(el, "data-media-id") || `media-${ctx.indexRef.count++}`;
    const rawTitle = attr(el, "data-media-title");
    const title = isMeaningfulTitle(rawTitle)
      ? rawTitle
      : isMeaningfulTitle(caption)
        ? caption
        : "";
    const rawDesc = attr(el, "data-media-description");
    const description = isMeaningfulTitle(rawDesc) ? rawDesc : "";
    return { type: "media", media: { id, type: mediaType, src: mediaSrc, title, description } };
  }

  const inner = findDescendant(el.children as ChildNode[], (e) => MEDIA_TAGS.has(e.name));
  if (inner) {
    const block = mediaFromElement(inner, ctx, caption);
    if (block) return block;
  }

  dbg(
    "FIGURE produced no media (caption only):",
    snippet(el),
    "| data-media-src raw =",
    JSON.stringify(attr(el, "data-media-src").slice(0, 200)),
    "| sanitized =",
    JSON.stringify(mediaSrc),
  );
  return caption ? { type: "figcaption", text: caption } : null;
}

// ─── Lists ────────────────────────────────────────────────────────────────────

function containsMedia(node: ChildNode): boolean {
  if (!isEl(node)) return false;
  if (MEDIA_TAGS.has(node.name) || node.name === "figure") return true;
  return !!findDescendant(
    node.children as ChildNode[],
    (e) => MEDIA_TAGS.has(e.name) || e.name === "figure",
  );
}

/**
 * Parses a <ul>/<ol> into one or more blocks. Media (figures, audio, video,
 * images) nested inside an <li> is emitted right after that item, and the
 * list continues afterwards, so document order is preserved.
 */
function parseListBlocks(list: Element, ctx: BlockCtx): ContentBlock[] {
  // The web converts every <ul> into a numbered <ol>; mirror that.
  const ordered = true;
  const out: ContentBlock[] = [];

  let items: string[] = [];
  let itemRuns: (InlineRun[] | undefined)[] = [];
  let itemDepths: number[] = [];
  let itemNumbers: number[] = [];

  const flush = () => {
    if (items.length === 0) return;
    const hasRuns = itemRuns.some(Boolean);
    const hasNesting = itemDepths.some((d) => d > 0);
    const numbered = ordered && (hasNesting || itemNumbers[0] !== 1);
    out.push({
      type: ordered ? "ol" : "ul",
      items,
      itemRuns: hasRuns ? itemRuns : undefined,
      itemDepths: hasNesting ? itemDepths : undefined,
      itemNumbers: numbered ? itemNumbers : undefined,
    } as ContentBlock);
    items = [];
    itemRuns = [];
    itemDepths = [];
    itemNumbers = [];
  };

  // Numbering continues across segments split by media
  const counters: number[] = [];

  const walk = (listEl: Element, depth: number) => {
    const startAttr = parseInt(attr(listEl, "start"), 10);
    counters[depth] = Number.isNaN(startAttr) ? 0 : startAttr - 1;

    (listEl.children as ChildNode[]).forEach((child) => {
      if (!isEl(child) || child.name !== "li") return;

      // Walk the <li> children strictly in source order. The first run of text
      // becomes the bullet; media and nested lists are emitted where they occur;
      // any later run of text becomes a plain paragraph so nothing is reordered.
      let usedBullet = false;
      let pending: ChildNode[] = [];

      const flushText = () => {
        if (pending.length === 0) return;
        const parsed = inlineFromNodes(pending);
        pending = [];
        if (!parsed.text) return;
        if (!usedBullet) {
          usedBullet = true;
          counters[depth] += 1;
          items.push(parsed.text);
          itemRuns.push(parsed.runs);
          itemDepths.push(depth);
          itemNumbers.push(counters[depth]);
        } else {
          flush();
          out.push({ type: "paragraph", text: parsed.text, runs: parsed.runs });
        }
      };

      (child.children as ChildNode[]).forEach((c) => {
        if (isEl(c) && (c.name === "ul" || c.name === "ol")) {
          flushText();
          walk(c, depth + 1);
        } else if (containsMedia(c)) {
          flushText();
          flush();
          walkNodes([c], out, ctx);
        } else {
          pending.push(c);
        }
      });
      flushText();
    });
  };
  walk(list, 0);
  flush();
  return out;
}

// ─── Ordered block walker ─────────────────────────────────────────────────────

function looksLikeCaption(text: string): boolean {
  return (
    text.length <= 120 &&
    !text.includes("\n") &&
    !/[.?!:]$/.test(text) &&
    !text.includes(". ")
  );
}

function walkNodes(nodes: ChildNode[], blocks: ContentBlock[], ctx: BlockCtx): void {
  let inline: ChildNode[] = [];

  const flush = () => {
    if (inline.length === 0) return;
    const parsed = inlineFromNodes(inline);
    inline = [];
    if (!parsed.text) return;
    const prev = blocks[blocks.length - 1];
    if (
      prev &&
      prev.type === "media" &&
      !prev.media.title &&
      looksLikeCaption(parsed.text)
    ) {
      prev.media.title = parsed.text;
      return;
    }
    blocks.push({ type: "paragraph", text: parsed.text, runs: parsed.runs });
  };

  for (const node of nodes) {
    if (isTextNode(node)) {
      inline.push(node);
      continue;
    }
    if (!isEl(node) || SKIP_TAGS.has(node.name) || ctx.skip.has(node)) continue;

    const tag = node.name;

    if (tag === "br") {
      inline.push(node);
      continue;
    }

    if (MEDIA_TAGS.has(tag)) {
      flush();
      const block = mediaFromElement(node, ctx);
      if (block) blocks.push(block);
      continue;
    }

    if (BLOCK_TAGS.has(tag)) {
      flush();
      handleBlock(node, blocks, ctx);
      continue;
    }

    // Inline element: keep inline unless it wraps blocks or media (e.g. <a><img/></a>)
    if (hasBlockOrMedia(node)) {
      flush();
      walkNodes(node.children as ChildNode[], blocks, ctx);
    } else {
      inline.push(node);
    }
  }
  flush();
}

function handleBlock(el: Element, blocks: ContentBlock[], ctx: BlockCtx): void {
  const tag = el.name;
  const children = el.children as ChildNode[];

  if (HEADING_TAGS.has(tag)) {
    const level = Math.min(4, Number(tag[1])) as 1 | 2 | 3 | 4;
    const parsed = inlineFromNodes(children);
    if (parsed.text) blocks.push({ type: "heading", level, text: parsed.text, runs: parsed.runs });
    walkNodes(collectMediaNodes(children), blocks, ctx);
    return;
  }

  switch (tag) {
    case "ul":
    case "ol": {
      blocks.push(...parseListBlocks(el, ctx));
      return;
    }
    case "table": {
      const table = parseTableElement(el);
      if (table.rows.length > 0 || table.headers.length > 0) {
        blocks.push({ type: "table", table });
      }
      // Images/audio placed inside table cells must still be shown
      walkNodes(collectMediaNodes(children), blocks, ctx);
      return;
    }
    case "blockquote": {
      if (findDescendant(children, (e) => MEDIA_TAGS.has(e.name) || e.name === "table")) {
        walkNodes(children, blocks, ctx);
        return;
      }
      const parsed = inlineFromNodes(children);
      if (parsed.text) blocks.push({ type: "blockquote", text: parsed.text, runs: parsed.runs });
      return;
    }
    case "pre": {
      const text = rawText(children).replace(/^\n+|\s+$/g, "");
      if (text) blocks.push({ type: "code", text });
      return;
    }
    case "figure": {
      const block = parseFigure(el, ctx);
      if (block) blocks.push(block);
      return;
    }
    case "figcaption": {
      const text = inlineFromNodes(children).text;
      const prev = blocks[blocks.length - 1];
      if (text && prev && prev.type === "media" && !prev.media.title) {
        prev.media.title = text;
      } else if (text) {
        blocks.push({ type: "figcaption", text });
      }
      return;
    }
    case "hr":
      return;
    case "div": {
      const cls = classOf(el);
      if (/\bcallout\b/.test(cls)) {
        const variant: CalloutVariant = cls.includes("warning")
          ? "warning"
          : cls.includes("tip")
            ? "tip"
            : cls.includes("definition")
              ? "definition"
              : "info";
        const parsed = inlineFromNodes(children);
        if (parsed.text) {
          blocks.push({ type: "callout", variant, text: parsed.text, runs: parsed.runs });
        }
        // Media placed inside a callout must still be shown
        walkNodes(collectMediaNodes(children), blocks, ctx);
        return;
      }
      walkNodes(children, blocks, ctx);
      return;
    }
    default:
      // p, section, article, li, details, …: render children in document order
      walkNodes(children, blocks, ctx);
  }
}

export function parseOrderedBlocks(
  html: string,
  indexRef: { count: number } = { count: 0 },
): ContentBlock[] {
  if (!html) return [];
  const doc = parseDom(html);
  const blocks: ContentBlock[] = [];
  walkNodes(doc.children as ChildNode[], blocks, { indexRef, skip: new Set() });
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

function markdownToHtml(md: string): string {
  let cleaned = md
    .replace(/\s*\([CS|CR|AS|AR|cs|cr|as|ar|,\s]+\)/gi, "")
    .replace(/\b(CS|CR|AS|AR)\b(?=\W|$)/g, "")
    .replace(/^\s*[_\-—–=]{3,}\s*$/gm, "");

  // Convert fenced code blocks first
  cleaned = cleaned.replace(/```([\s\S]*?)```/g, (_m, code) => `<pre><code>${code.trim()}</code></pre>`);

  const inlineFormat = (s: string) =>
    s
      .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
      .replace(/__(.*?)__/g, "<strong>$1</strong>")
      .replace(/\*(.*?)\*/g, "<em>$1</em>")
      .replace(/_(.*?)_/g, "<em>$1</em>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");

  const lines = cleaned.split("\n");
  const sections: Array<{ cls: string; title: string; body: string }> = [];
  let current: { cls: string; title: string; body: string } | null = null;
  let listBuf: { type: "ul" | "ol"; items: string[] } | null = null;

  const flushList = () => {
    if (listBuf && current) {
      const tag = listBuf.type;
      current.body += `<${tag}>${listBuf.items.map((it) => `<li>${inlineFormat(it)}</li>`).join("")}</${tag}>`;
      listBuf = null;
    }
  };

  const startSection = (cls: string, title: string) => {
    flushList();
    if (current) sections.push(current);
    current = { cls, title, body: "" };
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (/^Learning Objectives?:/i.test(line)) {
      startSection("learning-objectives", "Learning Objectives");
      continue;
    }
    if (/^Section\s+\d+\s*:/i.test(line)) {
      startSection("module-section", line);
      continue;
    }
    if (/^Activity\s+\d+\s*:/i.test(line)) {
      startSection("activity", line);
      continue;
    }
    if (/^Module Summary:/i.test(line)) {
      startSection("module-summary", "Module Summary");
      continue;
    }
    if (/^Discussion Prompts?:/i.test(line)) {
      startSection("discussion", "Discussion Prompts");
      continue;
    }

    if (!current) current = { cls: "intro", title: "Overview", body: "" };

    const hMatch = line.match(/^(#{1,4})\s+(.*)$/);
    if (hMatch) {
      flushList();
      const lvl = hMatch[1].length;
      current.body += `<h${lvl}>${inlineFormat(hMatch[2])}</h${lvl}>`;
      continue;
    }

    const bulletMatch = line.match(/^[-\*•]\s+(.*)$/);
    const numMatch = line.match(/^(\d+)\.\s+(.*)$/);
    if (bulletMatch || numMatch) {
      const type = bulletMatch ? "ul" : "ol";
      const itemText = (bulletMatch ? bulletMatch[1] : numMatch?.[2] || "").trim();
      if (!listBuf || listBuf.type !== type) {
        flushList();
        listBuf = { type, items: [] };
      }
      if (itemText) listBuf.items.push(itemText);
      continue;
    }

    flushList();
    if (/^<pre>/.test(line)) {
      current.body += line;
    } else {
      current.body += `<p>${inlineFormat(line)}</p>`;
    }
  }

  flushList();
  if (current && current.body.trim()) sections.push(current);

  if (sections.length === 0) {
    return `<p>${inlineFormat(cleaned)}</p>`;
  }

  return sections
    .map(
      (sec) =>
        `<section class="${sec.cls}"><h2>${sec.title}</h2>${sec.body}</section>`,
    )
    .join("\n");
}

const PARSED_HTML_CACHE_LIMIT = 30;
const parsedHtmlCache = new Map<string, ParsedSection[]>();

function cacheResult(key: string, value: ParsedSection[]): ParsedSection[] {
  if (parsedHtmlCache.size >= PARSED_HTML_CACHE_LIMIT) {
    const oldestKey = parsedHtmlCache.keys().next().value;
    if (oldestKey !== undefined) parsedHtmlCache.delete(oldestKey);
  }
  parsedHtmlCache.set(key, value);
  return value;
}

/**
 * Turns an ordered block list into sub-headings. Content before the first
 * h3 becomes an untitled sub-heading; every h3 starts a new titled one.
 * Order is never rearranged.
 */
function splitIntoSubHeadings(blocks: ContentBlock[]): SubHeading[] {
  const subs: SubHeading[] = [];
  let title = "";
  let current: ContentBlock[] = [];
  let started = false;

  const push = () => {
    if (current.length > 0 || (started && title)) {
      subs.push(buildSubHeading(title, current));
    }
  };

  for (const block of blocks) {
    if (block.type === "heading" && block.level === 3) {
      push();
      title = block.text;
      current = [];
      started = true;
    } else {
      current.push(block);
    }
  }
  push();
  return subs;
}

function buildSection(
  idx: number,
  id: string,
  heading: string,
  sectionClass: string,
  blocks: ContentBlock[],
  liftBullets = true,
): ParsedSection {
  // A leading list (learning objectives / summary bullets) is shown as
  // numbered badges, but only when it is truly the first thing in the section.
  const rawBullets: string[] = [];
  let body = blocks;
  const first = blocks[0];
  if (liftBullets && first && (first.type === "ol" || first.type === "ul")) {
    rawBullets.push(...first.items);
    body = blocks.slice(1);
  }

  return {
    id,
    heading,
    displayLabel: deriveTabLabel(heading, sectionClass, idx),
    sectionClass,
    subHeadings: splitIntoSubHeadings(body),
    rawBullets,
  };
}


// TEMP diagnostics (dev only): verifies that the parsed blocks keep the exact
// document order of the source HTML and reports the first divergences.
function verifyDocumentOrder(doc: Document, sections: ParsedSection[]) {
  try {
    const collapse = (t: string) => t.replace(/[\s\u00a0]+/g, " ");
    let stream = "";
    const mediaToken = (src: string) => `\u2039${sanitizeMediaUrl(src)}\u203a`;
    const walk = (nodes: ChildNode[]) => {
      for (const n of nodes) {
        if (isTextNode(n)) {
          stream += collapse(n.data);
          continue;
        }
        if (!isEl(n) || SKIP_TAGS.has(n.name)) continue;
        if (n.name === "figure" && attr(n, "data-media-src")) {
          stream += mediaToken(attr(n, "data-media-src"));
          continue;
        }
        if (n.name === "img") {
          stream += mediaToken(attr(n, "src") || attr(n, "data-src"));
          continue;
        }
        if (n.name === "audio" || n.name === "video") {
          const so = findDescendant(n.children as ChildNode[], (e) => e.name === "source");
          stream += mediaToken(attr(n, "src") || (so ? attr(so, "src") : ""));
          continue;
        }
        if (n.name === "iframe") {
          stream += mediaToken(attr(n, "src"));
          continue;
        }
        walk(n.children as ChildNode[]);
      }
    };
    walk(doc.children as ChildNode[]);
    stream = collapse(stream);

    const probes: string[] = [];
    const t = (x?: string) => {
      const v = collapse(x ?? "").trim().slice(0, 28);
      if (v.length >= 4) probes.push(v);
    };
    sections.forEach((sec) => {
      sec.rawBullets.forEach(t);
      sec.subHeadings.forEach((sub) => {
        t(sub.title);
        sub.blocks.forEach((b) => {
          switch (b.type) {
            case "media":
              probes.push(mediaToken(b.media.src));
              break;
            case "ul":
            case "ol":
              b.items.forEach(t);
              break;
            case "table":
              b.table.headers.forEach(t);
              b.table.rows.forEach((r) => r.forEach(t));
              break;
            default:
              if ("text" in b) t((b as { text: string }).text);
          }
        });
      });
    });

    let cursor = 0;
    let prevProbe = "";
    let violations = 0;
    let matched = 0;
    for (const probe of probes) {
      const fwd = stream.indexOf(probe, cursor);
      if (fwd >= 0) {
        cursor = fwd + probe.length;
        prevProbe = probe;
        matched++;
        continue;
      }
      const anywhere = stream.indexOf(probe);
      if (anywhere >= 0 && violations < 6) {
        violations++;
        dbg(
          "ORDER VIOLATION:",
          JSON.stringify(probe),
          "is in the source BEFORE",
          JSON.stringify(prevProbe),
          "but the parser placed it AFTER. Source context:",
          JSON.stringify(stream.slice(Math.max(0, anywhere - 60), anywhere + 90)),
        );
      }
    }
    dbg(`ORDER CHECK: ${matched}/${probes.length} probes in order, ${violations} violation(s)`);
  } catch (e) {
    dbg("order check failed", String(e));
  }
}

/**
 * Web parity: an `activity` section is not its own tab. It is appended, as an
 * extra titled block, to the end of the last `module-section` (or to the first
 * section when there is none).
 */
function mergeActivitySections(sections: ParsedSection[]): ParsedSection[] {
  const isActivity = (s: ParsedSection) =>
    s.sectionClass.split(/\s+/).includes("activity");
  const isModuleSection = (s: ParsedSection) =>
    s.sectionClass.split(/\s+/).includes("module-section");

  if (!sections.some(isActivity)) return sections;

  const out: ParsedSection[] = [];
  let hostIdx = -1;

  for (const sec of sections) {
    if (!isActivity(sec)) {
      out.push(sec);
      if (isModuleSection(sec)) hostIdx = out.length - 1;
      continue;
    }

    const subs = sec.subHeadings.slice();
    // A bare "Section 5" style heading carries no information, so skip it
    const meaningfulHeading = !/^\s*section\s+\d+\s*[:.\-–]?\s*$/i.test(sec.heading);
    if (meaningfulHeading) {
      if (subs.length > 0 && !subs[0].title) {
        subs[0] = { ...subs[0], title: sec.heading };
      } else {
        subs.unshift(buildSubHeading(sec.heading, []));
      }
    }

    const target = hostIdx >= 0 ? hostIdx : 0;
    if (out.length === 0) {
      // Activity is the only section: keep it as is
      out.push(sec);
      continue;
    }
    out[target] = {
      ...out[target],
      subHeadings: [...out[target].subHeadings, ...subs],
    };
  }
  return out;
}

export function parseHtmlContent(rawHtml: string): ParsedSection[] {
  if (!rawHtml) return [];
  const cached = parsedHtmlCache.get(rawHtml);
  if (cached) return cached;

  const isHtml = /<[a-z][\s\S]*>/i.test(rawHtml);
  dbg("signed-url count in RAW html:", (rawHtml.match(/\/object\/sign\//g) || []).length);
  {
    const ai = rawHtml.search(/<audio\b/i);
    if (ai >= 0) {
      const before = rawHtml.slice(0, ai);
      const depth =
        (before.match(/<section\b/gi) || []).length -
        (before.match(/<\/section>/gi) || []).length;
      dbg("AUDIO at char", ai, "of", rawHtml.length, "| section depth:", depth);
      dbg("AUDIO context:", rawHtml.slice(Math.max(0, ai - 350), ai + 450));
    }
    const di = rawHtml.search(/data-media-type=["']audio["']/i);
    if (di >= 0) dbg("AUDIO figure context:", rawHtml.slice(Math.max(0, di - 200), di + 500));
  }
  const prepared = isHtml ? rawHtml : markdownToHtml(rawHtml);
  const html = rewriteSupabaseSignedUrlsToPublic(prepared);
  const indexRef = { count: 0 };

  // Same as the web: cut the content into <section> blocks with a regex and
  // let the (browser-grade) HTML parser handle each one on its own, so broken
  // markup in one section can never spill into the next.
  const sectionMatches = [...html.matchAll(/<section\b([^>]*)>([\s\S]*?)<\/section>/gi)];
  const sectionFragments = sectionMatches.map((m) => parseDom(m[2]));
  const doc: Document =
    sectionMatches.length > 0
      ? ({
          children: sectionFragments.flatMap((f) => f.children as ChildNode[]),
        } as unknown as Document)
      : parseDom(html);

  dbg("raw HTML counts:", {
    length: html.length,
    figure: (html.match(/<figure\b/gi) || []).length,
    dataMediaSrc: (html.match(/data-media-src/gi) || []).length,
    audio: (html.match(/<audio\b/gi) || []).length,
    img: (html.match(/<img\b/gi) || []).length,
    video: (html.match(/<video\b/gi) || []).length,
    iframe: (html.match(/<iframe\b/gi) || []).length,
  });

  if (sectionMatches.length > 0) {
    const result = sectionMatches
      .map((match, idx) => {
        const frag = sectionFragments[idx];
        const sectionClass = (
          match[1].match(/\bclass\s*=\s*["']([^"']*)["']/i)?.[1] ?? ""
        ).trim();
        const h2 = findDescendant(
          frag.children as ChildNode[],
          (e) => e.name === "h2",
        );
        const heading = h2
          ? inlineFromNodes(h2.children as ChildNode[]).text || `Section ${idx + 1}`
          : `Section ${idx + 1}`;

        const blocks: ContentBlock[] = [];
        walkNodes(frag.children as ChildNode[], blocks, {
          indexRef,
          skip: new Set(h2 ? [h2] : []),
        });
        const isActivity = sectionClass.split(/\s+/).includes("activity");
        return buildSection(
          idx,
          `section-${idx}`,
          heading,
          sectionClass,
          blocks,
          !isActivity,
        );
      });

    const merged = mergeActivitySections(result);

    {
      const parsedSrcs = new Set<string>();
      merged.forEach((sec) =>
        sec.subHeadings.forEach((sub) =>
          sub.blocks.forEach((b) => {
            if (b.type === "media") parsedSrcs.add(b.media.src);
          }),
        ),
      );
      const chain = (el: Element): string => {
        const parts: string[] = [];
        let cur: Element | null = el.parent as Element | null;
        while (cur && cur.type === "tag") {
          parts.unshift(`${cur.name}${cur.attribs?.class ? "." + cur.attribs.class.split(/\s+/)[0] : ""}`);
          cur = cur.parent as Element | null;
        }
        return parts.join(" > ");
      };
      const walkAll = (nodes: ChildNode[]) => {
        for (const n of nodes) {
          if (!isEl(n)) continue;
          if (n.name === "img" || n.name === "audio" || n.name === "video") {
            const srcEl =
              n.name === "img"
                ? n
                : findDescendant(n.children as ChildNode[], (e) => e.name === "source") ?? n;
            const raw = sanitizeMediaUrl(attr(srcEl, "src") || attr(n, "src"));
            if (raw && !parsedSrcs.has(raw)) {
              dbg("LOST MEDIA", n.name, raw.slice(0, 110), "| inside:", chain(n));
            }
          }
          walkAll(n.children as ChildNode[]);
        }
      };
      walkAll(doc.children as ChildNode[]);
    }
    verifyDocumentOrder(doc, merged);
    merged.forEach((sec) => {
      const outline = sec.subHeadings
        .map((sub) =>
          [sub.title ? `<h3 ${sub.title.slice(0, 24)}>` : ""]
            .concat(
              sub.blocks.map((b) =>
                b.type === "media"
                  ? `[${b.media.type.toUpperCase()}]`
                  : b.type === "ul" || b.type === "ol"
                    ? `${b.type}(${b.items.length})`
                    : "text" in b
                      ? `${b.type}:${(b as { text: string }).text.slice(0, 18)}`
                      : b.type,
              ),
            )
            .filter(Boolean)
            .join(" "),
        )
        .join(" || ");
      dbg("OUTLINE", sec.heading.slice(0, 28), "=>", outline);
    });
    dbg(
      "sections:",
      merged.map((sec) => ({
        class: sec.sectionClass,
        heading: sec.heading,
        media: sec.subHeadings.reduce(
          (n, sub) => n + sub.blocks.filter((b) => b.type === "media").length,
          0,
        ),
      })),
    );
    dbg("parsed media blocks:", (() => {
      const all: string[] = [];
      merged.forEach((sec) =>
        sec.subHeadings.forEach((sub) =>
          sub.blocks.forEach((b) => {
            if (b.type === "media") all.push(`${b.media.type} ${b.media.src.slice(0, 140)}`);
          }),
        ),
      );
      return all;
    })());
    return cacheResult(rawHtml, merged);
  }

  // No <section> wrappers: split by top-level h1/h2 headings (like the web),
  // otherwise show everything as a single "Content" section.
  const blocks: ContentBlock[] = [];
  walkNodes(doc.children as ChildNode[], blocks, { indexRef, skip: new Set() });

  const hasSplitHeadings = blocks.some(
    (b) => b.type === "heading" && b.level <= 2,
  );

  if (!hasSplitHeadings) {
    return cacheResult(rawHtml, [
      buildSection(0, "main", "Content", "", blocks),
    ]);
  }

  const groups: { heading: string; blocks: ContentBlock[] }[] = [];
  let intro: ContentBlock[] = [];
  let current: { heading: string; blocks: ContentBlock[] } | null = null;
  for (const block of blocks) {
    if (block.type === "heading" && block.level <= 2) {
      current = { heading: block.text, blocks: [] };
      groups.push(current);
    } else if (current) {
      current.blocks.push(block);
    } else {
      intro.push(block);
    }
  }
  if (intro.length > 0) groups.unshift({ heading: "Overview", blocks: intro });

  const result = groups.map((g, idx) =>
    buildSection(idx, `section-${idx}`, g.heading, "", g.blocks),
  );
  return cacheResult(rawHtml, result);
}
