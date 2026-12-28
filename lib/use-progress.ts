"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchRow, saveRow, NotConfiguredError } from "./remote";
import { generateSyncId, isValidSyncId } from "./sync-id";
import {
  readStoredProgress,
  writeStoredProgress,
  readStoredSyncId,
  writeStoredSyncId,
} from "./storage";
import type { Progress, HistoryEntry, RewatchEntry } from "./types";
import { TOTAL_EPISODES } from "./seasons";

const DEBOUNCE_MS = 700;
const POLL_MS = 15_000;

export type SyncStatus = "local" | "syncing" | "synced" | "offline" | "error";

function emptyProgress(syncId: string): Progress {
  return {
    syncId,
    currentEpisode: 0,
    targetPace: 2,
    history: [],
    rewatches: [],
    updatedAt: new Date(0).toISOString(),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rowToProgress(row: any): Progress {
  return {
    syncId: row.sync_id,
    currentEpisode: row.current_episode ?? 0,
    targetPace: Number(row.target_pace ?? 2),
    history: (row.history as HistoryEntry[]) ?? [],
    rewatches: (row.rewatches as RewatchEntry[]) ?? [],
    updatedAt: row.updated_at ?? new Date().toISOString(),
  };
}

function progressToRow(p: Progress) {
  return {
    sync_id: p.syncId,
    current_episode: p.currentEpisode,
    target_pace: p.targetPace,
    history: p.history,
    rewatches: p.rewatches,
    updated_at: p.updatedAt,
  };
}

function resolveInitialSyncId(): { syncId: string; isNew: boolean } {
  const url = new URL(window.location.href);
  const fromUrl = url.searchParams.get("sync");
  if (fromUrl && isValidSyncId(fromUrl)) {
    return { syncId: fromUrl, isNew: false };
  }
  const stored = readStoredSyncId();
  if (stored && isValidSyncId(stored)) {
    return { syncId: stored, isNew: false };
  }
  return { syncId: generateSyncId(), isNew: true };
}

export function useProgress() {
  const [syncId, setSyncId] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [status, setStatus] = useState<SyncStatus>("local");
  const [isOnline, setIsOnline] = useState(true);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progressRef = useRef<Progress | null>(null);

  progressRef.current = progress;

  // --- bootstrap: resolve syncId, load local cache, sync URL/localStorage ---
  useEffect(() => {
    const { syncId: resolved } = resolveInitialSyncId();
    writeStoredSyncId(resolved);

    const url = new URL(window.location.href);
    if (url.searchParams.get("sync") !== resolved) {
      url.searchParams.set("sync", resolved);
      window.history.replaceState({}, "", url.toString());
    }

    setSyncId(resolved);
    const cached = readStoredProgress(resolved);
    setProgress(cached ?? emptyProgress(resolved));
    setIsOnline(navigator.onLine);
  }, []);

  // --- fetch remote on load, on focus and every POLL_MS while visible ---
  useEffect(() => {
    if (!syncId) return;
    const id = syncId;
    let cancelled = false;
    let configured = true;

    async function pullRemote(initial: boolean) {
      if (!configured || !navigator.onLine) {
        if (initial) setStatus("offline");
        return;
      }
      if (initial) setStatus("syncing");
      try {
        const row = await fetchRow(id);
        if (cancelled) return;
        const local = progressRef.current;
        if (row) {
          const remote = rowToProgress(row);
          if (!local || new Date(remote.updatedAt) > new Date(local.updatedAt)) {
            setProgress(remote);
            writeStoredProgress(remote);
          } else if (initial && new Date(remote.updatedAt) < new Date(local.updatedAt)) {
            // this device has newer changes that never reached the server
            await saveRow(progressToRow(local));
          }
        } else if (local) {
          // first time this syncId is seen remotely — seed the row
          await saveRow(progressToRow(local));
        }
        if (!cancelled) setStatus("synced");
      } catch (error) {
        if (cancelled) return;
        if (error instanceof NotConfiguredError) configured = false;
        setStatus(error instanceof NotConfiguredError ? "offline" : "error");
      }
    }

    pullRemote(true);

    function pullIfVisible() {
      if (document.visibilityState === "visible") pullRemote(false);
    }
    const timer = setInterval(pullIfVisible, POLL_MS);
    document.addEventListener("visibilitychange", pullIfVisible);

    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", pullIfVisible);
    };
  }, [syncId]);

  // --- online/offline tracking, flush on reconnect ---
  useEffect(() => {
    function handleOnline() {
      setIsOnline(true);
      const current = progressRef.current;
      if (current) pushRemote(current);
    }
    function handleOffline() {
      setIsOnline(false);
    }
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pushRemote = useCallback(async (next: Progress) => {
    if (!navigator.onLine) {
      setStatus("offline");
      return;
    }
    setStatus("syncing");
    try {
      await saveRow(progressToRow(next));
      setStatus("synced");
    } catch (error) {
      setStatus(error instanceof NotConfiguredError ? "offline" : "error");
    }
  }, []);

  const commit = useCallback(
    (next: Progress) => {
      setProgress(next);
      writeStoredProgress(next);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => pushRemote(next), DEBOUNCE_MS);
    },
    [pushRemote],
  );

  const setEpisode = useCallback(
    (episode: number) => {
      const current = progressRef.current;
      if (!current) return;
      const clamped = Math.max(0, Math.min(TOTAL_EPISODES, episode));
      if (clamped === current.currentEpisode) return;
      const now = new Date().toISOString();
      const nextHistory = [...current.history, { date: now, episode: clamped }].slice(-500);
      commit({ ...current, currentEpisode: clamped, history: nextHistory, updatedAt: now });
    },
    [commit],
  );

  const nudgeEpisode = useCallback(
    (delta: number) => {
      const current = progressRef.current;
      if (!current) return;
      setEpisode(current.currentEpisode + delta);
    },
    [setEpisode],
  );

  const setTargetPace = useCallback(
    (pace: number) => {
      const current = progressRef.current;
      if (!current) return;
      const now = new Date().toISOString();
      commit({ ...current, targetPace: Math.max(0.5, pace), updatedAt: now });
    },
    [commit],
  );

  const startRewatch = useCallback(() => {
    const current = progressRef.current;
    if (!current) return;
    const now = new Date().toISOString();
    const startedAt = current.history[0]?.date ?? current.updatedAt;
    const archived: RewatchEntry = {
      id: `${Date.now()}`,
      startedAt,
      completedAt: now,
      finalEpisode: current.currentEpisode,
      history: current.history,
    };
    commit({
      ...current,
      currentEpisode: 0,
      history: [],
      rewatches: [...current.rewatches, archived],
      updatedAt: now,
    });
  }, [commit]);

  const applyImportedProgress = useCallback(
    (imported: Partial<Progress>) => {
      const current = progressRef.current;
      if (!current) return;
      const now = new Date().toISOString();
      commit({
        syncId: current.syncId,
        currentEpisode: imported.currentEpisode ?? current.currentEpisode,
        targetPace: imported.targetPace ?? current.targetPace,
        history: imported.history ?? current.history,
        rewatches: imported.rewatches ?? current.rewatches,
        updatedAt: now,
      });
    },
    [commit],
  );

  return {
    syncId,
    progress,
    status,
    isOnline,
    setEpisode,
    nudgeEpisode,
    setTargetPace,
    startRewatch,
    applyImportedProgress,
  };
}
