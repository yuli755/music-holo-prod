import type { RawPlatformTrack } from "@/types/music";
import type { PlayMode } from "@/lib/platforms";
import { needsTailPrefetch, pickNativeNextIndices } from "./nativeQueue.ts";
import { pickFreshTracks } from "./queueUtils.ts";

export interface NativeQueueItem {
  key: string;
  url: string;
  title?: string;
  artist?: string;
  artwork?: string;
}

export interface NativePrefetchSnapshot {
  queue: RawPlatformTrack[];
  currentKey: string;
  mode: PlayMode;
  autoContinue: boolean;
  depth: number;
  quality: string;
  strategy: "single" | "auto";
  sourceId: number | null;
  publicFallback: boolean;
}

interface PrefetchEvent { reason: string; count?: number }
interface PrefetchPorts {
  current: () => NativePrefetchSnapshot;
  cancelled: () => boolean;
  resolve: (raw: RawPlatformTrack, snapshot: NativePrefetchSnapshot) => Promise<NativeQueueItem | null>;
  similar: (raw: RawPlatformTrack, limit: number) => Promise<RawPlatformTrack[]>;
  commit: (items: NativeQueueItem[], additions: RawPlatformTrack[]) => Promise<void>;
  report: (event: PrefetchEvent) => void;
}
interface PrefetchOptions { timeoutMs?: number; requestTimeoutMs?: number }
type PrefetchResult = "skipped" | "stale" | "empty" | "applied" | "bridge-failed";

const MAX_DEPTH = 10;
const MAX_CANDIDATES = 20;
const TOTAL_TIMEOUT_MS = 45_000;
const REQUEST_TIMEOUT_MS = 8_000;
const keyOf = (raw: RawPlatformTrack) => `${raw.platformId}:${raw.id}`;

/** Include settings and queue order, not only the currently playing title. */
export function nativePrefetchIdentity(snapshot: NativePrefetchSnapshot): string {
  return JSON.stringify([
    snapshot.currentKey, snapshot.mode, snapshot.autoContinue, snapshot.depth,
    snapshot.quality, snapshot.strategy, snapshot.sourceId, snapshot.publicFallback,
    snapshot.queue.map(keyOf),
  ]);
}

async function bounded<T>(
  operation: () => Promise<T>,
  timeoutMs: number,
  reason: string,
  report: PrefetchPorts["report"],
): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(operation).catch(() => { report({ reason: `${reason}-failed` }); return null; }),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => { report({ reason: `${reason}-timeout` }); resolve(null); }, Math.max(1, timeoutMs));
      }),
    ]);
  } finally { if (timer) clearTimeout(timer); }
}

/** Resolve a bounded batch while keeping the old native buffer until the commit. */
export async function runNativePrefetch(
  snapshot: NativePrefetchSnapshot,
  ports: PrefetchPorts,
  options: PrefetchOptions = {},
): Promise<PrefetchResult> {
  const index = snapshot.queue.findIndex((raw) => keyOf(raw) === snapshot.currentKey);
  const depth = Math.max(0, Math.min(MAX_DEPTH, Math.floor(snapshot.depth)));
  if (index < 0 || depth === 0 || snapshot.mode === "single") return "skipped";
  const identity = nativePrefetchIdentity(snapshot);
  const current = () => !ports.cancelled() && nativePrefetchIdentity(ports.current()) === identity;
  const deadline = Date.now() + (options.timeoutMs ?? TOTAL_TIMEOUT_MS);
  const remaining = () => Math.max(0, deadline - Date.now());
  const requestBudget = () => Math.min(options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS, remaining());
  const input = { mode: snapshot.mode, index, length: snapshot.queue.length, autoContinue: snapshot.autoContinue };
  const items: NativeQueueItem[] = [];
  const additions: RawPlatformTrack[] = [];
  const resolve = (raw: RawPlatformTrack) => bounded(
    () => ports.resolve(raw, snapshot), requestBudget(), "resolve", ports.report,
  );

  for (const next of pickNativeNextIndices(input, depth)) {
    if (!current()) return "stale";
    if (!remaining()) break;
    const item = await resolve(snapshot.queue[next]);
    if (!current()) return "stale";
    if (item) items.push(item);
  }

  if (current() && remaining() && needsTailPrefetch(input, depth)) {
    const candidates = await bounded(
      () => ports.similar(snapshot.queue[index], MAX_CANDIDATES), requestBudget(), "similar", ports.report,
    );
    if (!current()) return "stale";
    for (const raw of pickFreshTracks(candidates ?? [], snapshot.queue, MAX_CANDIDATES)) {
      if (!current()) return "stale";
      if (!remaining() || items.length >= depth) break;
      const item = await resolve(raw);
      if (!current()) return "stale";
      if (!item) continue;
      items.push(item);
      additions.push(raw);
    }
  }

  if (!current()) return "stale";
  if (!items.length) { ports.report({ reason: "empty" }); return "empty"; }
  try {
    await ports.commit(items, additions);
    ports.report({ reason: "applied", count: items.length });
    return "applied";
  } catch {
    ports.report({ reason: "bridge-failed" });
    return "bridge-failed";
  }
}
