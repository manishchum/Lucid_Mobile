import { createAudioPlayer, AudioPlayer } from "expo-audio";
import * as FileSystem from "expo-file-system/legacy";
import { pcm16ChunksToWavBase64 } from "./audioPcm";
import { logger } from "./UnifiedLogger";

/**
 * Streaming-style playback for realtime bot audio (PCM16, 24 kHz, mono).
 *
 * expo-audio cannot play a raw PCM stream, so incoming chunks are grouped into short WAV
 * segments and played back-to-back.
 *
 * Native players are expensive and scarce on Android: every `createAudioPlayer` builds an
 * ExoPlayer *and* a system MediaSession, and the OS caps sessions per app. Creating one player
 * per segment (and "removing" it, which on Android does not free it) exhausted that cap after a
 * few turns: `createAudioPlayer` then failed with a NullPointerException in
 * `ISession.getController()`, every segment was dropped, and the AI went silent while the
 * captions kept streaming. So the queue owns a tiny fixed pool of two players that are reused
 * for every segment (`replace()`), one playing and one preloaded with the next segment. The
 * pool is released only when the call ends.
 */

const SAMPLE_RATE = 24000;
const BYTES_PER_SEC = SAMPLE_RATE * 2;
// A small jitter buffer keeps speech smooth: the first segment waits for ~0.5 s of audio,
// later ones are ~1 s, so the next one is always loaded before the current one ends.
const FIRST_SEGMENT_SEC = 0.5;
const SEGMENT_SEC = 1.0;
/** Start the next segment this long before the current one ends, so there is no audible gap. */
const HANDOFF_LEAD_MS = 80;
/** Flush a partial segment if the stream stalls this long. */
const STALL_FLUSH_MS = 300;
/** Report "not speaking" this long after the queue drains with no new audio. */
const IDLE_AFTER_DRAIN_MS = 450;
/** One playing + one preloaded. Never create more. */
const MAX_POOL = 2;

type PoolEntry = {
  player: AudioPlayer;
  /** The segment currently loaded in this player (null when idle). */
  seg: Segment | null;
  subscription?: { remove: () => void };
};

type Segment = {
  uri: string;
  durationMs: number;
  entry?: PoolEntry;
  playCalledAt?: number;
  handoffTimer?: ReturnType<typeof setTimeout>;
  watchdogTimer?: ReturnType<typeof setTimeout>;
  startCheckTimer?: ReturnType<typeof setTimeout>;
  /** True once the native player reported that it is actually playing. */
  started?: boolean;
  lastStatus?: any;
  finish?: () => void;
};

type Options = {
  onSpeakingChange: (speaking: boolean) => void;
  onError?: (err: unknown) => void;
};

const base64ByteLength = (b64: string) =>
  Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);

export class BotAudioQueue {
  private readonly opts: Options;
  private pending: string[] = [];
  private pendingBytes = 0;
  private segmentsThisBurst = 0;
  private preparing = 0;
  private prepChain: Promise<void> = Promise.resolve();
  private ready: Segment[] = [];
  private current: Segment | null = null;
  /** Segments that are audible right now (two overlap briefly during a handoff). */
  private playing = new Set<Segment>();
  private pool: PoolEntry[] = [];
  private speaking = false;
  private generation = 0;
  private seq = 0;
  private disposed = false;
  private stallTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(opts: Options) {
    this.opts = opts;
  }

  /** Add one base64 PCM16 chunk from the realtime socket. */
  push(chunkB64: string) {
    if (this.disposed || !chunkB64) return;
    this.cancelIdle();
    if (!this.speaking) logger.info("[BotAudio] first chunk of a turn received");
    this.setSpeaking(true);

    this.pending.push(chunkB64);
    this.pendingBytes += base64ByteLength(chunkB64);

    const target =
      (this.segmentsThisBurst === 0 ? FIRST_SEGMENT_SEC : SEGMENT_SEC) * BYTES_PER_SEC;
    if (this.pendingBytes >= target) {
      this.cut();
    } else {
      this.armStallFlush();
    }
  }

  /** The AI finished its turn: flush whatever is left right away. */
  endTurn() {
    if (this.disposed) return;
    this.cut();
    this.maybeIdle();
  }

  /** Barge-in / error: drop everything that has not been heard yet. The pool is kept. */
  clear() {
    this.generation++;
    this.pending = [];
    this.pendingBytes = 0;
    this.segmentsThisBurst = 0;
    this.clearTimers();
    for (const seg of this.ready) this.disposeSegment(seg);
    this.ready = [];
    for (const seg of Array.from(this.playing)) this.disposeSegment(seg);
    this.playing.clear();
    this.current = null;
    this.setSpeaking(false);
  }

  /** The call is over: stop everything and free the native players. The queue can be reused. */
  release() {
    this.clear();
    for (const entry of this.pool) this.releaseEntry(entry);
    this.pool = [];
  }

  dispose() {
    this.release();
    this.disposed = true;
  }

  // ── internals ────────────────────────────────────────────────────────────

  private setSpeaking(next: boolean) {
    if (this.speaking === next) return;
    this.speaking = next;
    this.opts.onSpeakingChange(next);
  }

  private clearTimers() {
    if (this.stallTimer) clearTimeout(this.stallTimer);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.stallTimer = this.idleTimer = null;
  }

  private cancelIdle() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private armStallFlush() {
    if (this.stallTimer) clearTimeout(this.stallTimer);
    this.stallTimer = setTimeout(() => {
      this.stallTimer = null;
      this.cut();
    }, STALL_FLUSH_MS);
  }

  /** Turn the pending chunks into one WAV segment (written + loaded async, in order). */
  private cut() {
    if (this.stallTimer) {
      clearTimeout(this.stallTimer);
      this.stallTimer = null;
    }
    if (this.pending.length === 0) return;

    const chunks = this.pending;
    this.pending = [];
    this.pendingBytes = 0;
    this.segmentsThisBurst++;

    const gen = this.generation;
    const id = ++this.seq;
    this.preparing++;

    this.prepChain = this.prepChain
      .then(async () => {
        if (gen !== this.generation || this.disposed) return;
        const wav = pcm16ChunksToWavBase64(chunks, SAMPLE_RATE, 1);
        if (!wav) return;
        const uri = `${FileSystem.cacheDirectory}bot_seg_${Date.now()}_${id}.wav`;
        await FileSystem.writeAsStringAsync(uri, wav, {
          encoding: FileSystem.EncodingType.Base64,
        });
        if (gen !== this.generation || this.disposed) {
          FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
          return;
        }
        logger.info(`[BotAudio] segment ${id} written (${chunks.length} chunks)`);
        const dataBytes = chunks.reduce((n, c) => n + base64ByteLength(c), 0);
        this.ready.push({ uri, durationMs: (dataBytes / BYTES_PER_SEC) * 1000 });
        this.pump();
        this.preloadNext();
      })
      .catch((err) => this.opts.onError?.(err))
      .finally(() => {
        this.preparing--;
        this.maybeIdle();
      });
  }

  private pump() {
    if (this.current || this.ready.length === 0) return;
    this.startSegment(this.ready.shift()!);
  }

  // ── player pool ──────────────────────────────────────────────────────────

  /** Route status events to whichever segment is currently loaded in this player. */
  private onStatus(entry: PoolEntry, status: any) {
    const seg = entry.seg;
    if (!seg) return;
    seg.lastStatus = status;
    if (status?.playing && !seg.started) {
      seg.started = true;
      if (seg.startCheckTimer) clearTimeout(seg.startCheckTimer);
    }
    if (status?.didJustFinish) {
      // A finish event left over from the previous clip can arrive just after replace(), or
      // while this segment is only preloaded. Only trust it once this segment has really played.
      if (!seg.playCalledAt) return;
      if (Date.now() - seg.playCalledAt >= seg.durationMs * 0.5) seg.finish?.();
    }
  }

  private createEntry(uri: string): PoolEntry | null {
    try {
      // Keep the OS audio session / focus active across segments and silent gaps while the
      // user speaks: on iOS, expo-audio deactivates AVAudioSession when a player finishes if
      // keepAudioSessionActive is false, which suspends the concurrent AudioStream mic tap
      // because AudioStream is not tracked in expo-audio's session-in-use check.
      // release() frees the pooled players and releases the session when the call ends.
      const player = createAudioPlayer({ uri }, { keepAudioSessionActive: true });
      player.volume = 1;
      const entry: PoolEntry = { player, seg: null };
      entry.subscription = player.addListener("playbackStatusUpdate", (s: any) => this.onStatus(entry, s)) as any;
      this.pool.push(entry);
      return entry;
    } catch (err) {
      logger.error("[BotAudio] could not create player:", err);
      this.opts.onError?.(err);
      return null;
    }
  }

  private releaseEntry(entry: PoolEntry) {
    entry.seg = null;
    try {
      entry.subscription?.remove();
    } catch {}
    try {
      entry.player.pause();
    } catch {}
    try {
      // Android: drops the player from expo-audio's lookup table only.
      entry.player.remove();
    } catch {}
    try {
      // Frees the native ExoPlayer + MediaSession for real.
      entry.player.release();
    } catch {}
  }

  /** Load a segment into an idle pooled player (or create one while the pool is small). */
  private ensurePlayer(seg: Segment): boolean {
    if (seg.entry) return true;
    const idle = this.pool.find((e) => e.seg === null);
    if (idle) {
      try {
        idle.player.replace({ uri: seg.uri });
        idle.seg = seg;
        seg.entry = idle;
        return true;
      } catch (err) {
        logger.error("[BotAudio] could not load segment into player:", err);
        this.opts.onError?.(err);
        return false;
      }
    }
    if (this.pool.length < MAX_POOL) {
      const entry = this.createEntry(seg.uri);
      if (!entry) return false;
      entry.seg = seg;
      seg.entry = entry;
      return true;
    }
    return false; // both players busy: the caller waits for one to free up
  }

  private preloadNext() {
    const next = this.ready[0];
    if (next && !next.entry) this.ensurePlayer(next);
  }

  private startSegment(seg: Segment) {
    if (!this.ensurePlayer(seg)) {
      if (this.pool.length >= MAX_POOL) {
        // Both players are busy: keep the segment queued; it starts when one frees up.
        this.ready.unshift(seg);
      } else {
        this.disposeSegment(seg); // could not create a player at all: drop this segment
        this.pump();
        this.maybeIdle();
      }
      return;
    }
    const entry = seg.entry!;
    this.current = seg;
    this.playing.add(seg);

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (this.current === seg) this.current = null;
      this.playing.delete(seg);
      this.disposeSegment(seg);
      this.pump();
      this.preloadNext();
      this.maybeIdle();
    };
    seg.finish = finish;

    try {
      seg.playCalledAt = Date.now();
      entry.player.play();
      logger.info("[BotAudio] playing segment");
    } catch (err) {
      this.opts.onError?.(err);
      finish();
      return;
    }

    // Gapless handoff: begin the next (already loaded) segment just before this one ends.
    seg.handoffTimer = setTimeout(() => {
      if (finished || this.current !== seg || this.ready.length === 0) return;
      this.startSegment(this.ready.shift()!);
    }, Math.max(0, seg.durationMs - HANDOFF_LEAD_MS));

    // play() can be a silent no-op on the native side (audio focus lost, player not prepared...).
    // If nothing is playing shortly after, say so in the log and try once more.
    seg.startCheckTimer = setTimeout(() => {
      if (finished || seg.started) return;
      logger.warn(
        `[BotAudio] segment not playing 1.5s after play(); state=${seg.lastStatus?.playbackState} ` +
          `loaded=${seg.lastStatus?.isLoaded} reason=${seg.lastStatus?.reasonForWaitingToPlay}. Retrying.`
      );
      try {
        entry.player.play();
      } catch (err) {
        this.opts.onError?.(err);
      }
    }, 1500);

    // Never let a stuck player freeze the conversation.
    seg.watchdogTimer = setTimeout(finish, seg.durationMs + 2000);
    this.preloadNext();
  }

  private maybeIdle() {
    if (
      this.current ||
      this.ready.length > 0 ||
      this.preparing > 0 ||
      this.pending.length > 0 ||
      this.idleTimer
    ) {
      return;
    }
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (
        !this.current &&
        this.ready.length === 0 &&
        this.preparing === 0 &&
        this.pending.length === 0
      ) {
        this.segmentsThisBurst = 0;
        this.setSpeaking(false);
      }
    }, IDLE_AFTER_DRAIN_MS);
  }

  /** Stop a segment, hand its player back to the pool and delete its file. */
  private disposeSegment(seg: Segment) {
    if (seg.handoffTimer) clearTimeout(seg.handoffTimer);
    if (seg.watchdogTimer) clearTimeout(seg.watchdogTimer);
    if (seg.startCheckTimer) clearTimeout(seg.startCheckTimer);
    seg.finish = undefined;
    const entry = seg.entry;
    if (entry) {
      try {
        entry.player.pause();
      } catch {}
      if (entry.seg === seg) entry.seg = null; // idle again, reused by the next segment
      seg.entry = undefined;
    }
    FileSystem.deleteAsync(seg.uri, { idempotent: true }).catch(() => {});
  }
}
