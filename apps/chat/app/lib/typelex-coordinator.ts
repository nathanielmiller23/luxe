import { analyze, analyzeCompact, type CompactResult, type EmotionResult } from "@luxe/typelex";

/**
 * The app-layer Typelex coordinator (directive Slice 4, R4).
 *
 * It owns every engine call the chat app makes, so there is one place that decides how often
 * analysis runs:
 * - Message badges use `analyzeCompact`, once per message. Results are cached by message id and
 *   reused only while the text is identical. A new array, a room switch, or a re-delivered frame
 *   costs nothing, and one append costs one analysis.
 * - The full trace (`analyze`) runs only for the message the inspector shows.
 * - The draft's compact and full results are memoized on the last text.
 *
 * Framework-free and injectable, so tests count calls without React. Results never leave
 * this module's callers: transport, storage, and logs don't import it (see boundaries.test.ts).
 */
export interface AnalysisEngine {
  analyzeCompact(text: string): CompactResult;
  analyze(text: string): EmotionResult;
}

export interface CoordinatorOptions {
  readonly engine?: AnalysisEngine;
  /** Compact message results kept (LRU). Default 2,000. */
  readonly maxMessages?: number;
  /** Full message results kept for the inspector (LRU). Default 4. */
  readonly maxFull?: number;
}

export interface CoordinatorStats {
  readonly compactCalls: number;
  readonly fullCalls: number;
  readonly hits: number;
  readonly evictions: number;
  readonly cachedMessages: number;
}

export interface TypelexCoordinator {
  /** The compact reading of a message, analyzed at most once per (id, text). */
  compactFor(id: string, text: string): CompactResult;
  /** The full reading of a message, for the inspector. */
  fullFor(id: string, text: string): EmotionResult;
  /** The draft's compact reading (memoized on the last text). */
  draftCompact(text: string): CompactResult;
  /** The draft's full reading (memoized on the last text). */
  draftFull(text: string): EmotionResult;
  stats(): CoordinatorStats;
  clear(): void;
}

const DEFAULT_ENGINE: AnalysisEngine = { analyze, analyzeCompact };

interface Entry<T> {
  readonly text: string;
  readonly result: T;
}

/** A Map in insertion order doubles as an LRU: a hit is deleted and re-inserted at the end. */
class Lru<T> {
  private readonly map = new Map<string, Entry<T>>();
  evictions = 0;
  constructor(private readonly max: number) {}
  get size() {
    return this.map.size;
  }
  get(key: string, text: string): T | undefined {
    const entry = this.map.get(key);
    if (!entry || entry.text !== text) return undefined;
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.result;
  }
  set(key: string, text: string, result: T) {
    this.map.delete(key);
    this.map.set(key, { text, result });
    while (this.map.size > this.max) {
      this.map.delete(this.map.keys().next().value!);
      this.evictions++;
    }
  }
  clear() {
    this.map.clear();
  }
}

export function createTypelexCoordinator({ engine = DEFAULT_ENGINE, maxMessages = 2000, maxFull = 4 }: CoordinatorOptions = {}): TypelexCoordinator {
  const compact = new Lru<CompactResult>(Math.max(1, maxMessages));
  const full = new Lru<EmotionResult>(Math.max(1, maxFull));
  let compactCalls = 0;
  let fullCalls = 0;
  let hits = 0;
  let draftC: Entry<CompactResult> | null = null;
  let draftF: Entry<EmotionResult> | null = null;

  return {
    compactFor(id, text) {
      const cached = compact.get(id, text);
      if (cached) {
        hits++;
        return cached;
      }
      compactCalls++;
      const result = engine.analyzeCompact(text);
      compact.set(id, text, result);
      return result;
    },
    fullFor(id, text) {
      const cached = full.get(id, text);
      if (cached) {
        hits++;
        return cached;
      }
      fullCalls++;
      const result = engine.analyze(text);
      full.set(id, text, result);
      return result;
    },
    draftCompact(text) {
      if (draftC?.text === text) {
        hits++;
        return draftC.result;
      }
      compactCalls++;
      draftC = { text, result: engine.analyzeCompact(text) };
      return draftC.result;
    },
    draftFull(text) {
      if (draftF?.text === text) {
        hits++;
        return draftF.result;
      }
      fullCalls++;
      draftF = { text, result: engine.analyze(text) };
      return draftF.result;
    },
    stats: () => ({ compactCalls, fullCalls, hits, evictions: compact.evictions + full.evictions, cachedMessages: compact.size }),
    clear() {
      compact.clear();
      full.clear();
      draftC = null;
      draftF = null;
    },
  };
}
