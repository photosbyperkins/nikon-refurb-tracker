import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api, type WatchlistInput } from "../api/client";
import type {
  AlertEvent,
  Snooze,
  ThisComputer,
  TrackerStatus,
  WatchlistResponse,
} from "../api/types";
import { formatNumber, plural } from "../lib/format";
import { listenForEvents, type TrackerEvent } from "./events";
import { useToasts } from "./toasts";

const FALLBACK_REFRESH_MS = 10_000;
const HIGHLIGHT_MS = 8000;
const UPDATE_LOOK_MS = 10 * 60_000;

interface Tracker {
  status: TrackerStatus | null;
  /** Whether the live event stream is open. */
  connected: boolean;
  /** Goes up whenever prices, stock or the watchlist may have changed. Pages reload on it. */
  revision: number;
  /** SKUs the last check changed, for a few seconds. */
  changedSkus: ReadonlySet<string>;
  watchlist: WatchlistResponse | null;
  watchedSkus: ReadonlySet<string>;
  alerts: AlertEvent[] | null;
  snoozes: Snooze[];
  /** A newer version of the tracker, once it’s known. */
  update: ThisComputer["update"];
  checking: boolean;

  checkNow: () => Promise<void>;
  setPaused: (paused: boolean) => Promise<void>;
  setMuted: (muted: boolean) => Promise<void>;
  /** Reloads the status, watchlist and alerts, and tells pages to reload. */
  refresh: () => Promise<void>;
  refreshWatchlist: () => Promise<void>;
  refreshAlerts: () => Promise<void>;
  watch: (entry: WatchlistInput) => Promise<void>;
  unwatch: (sku: string) => Promise<void>;
}

const TrackerContext = createContext<Tracker | null>(null);

export function useTracker(): Tracker {
  const tracker = useContext(TrackerContext);
  if (!tracker) throw new Error("useTracker needs a TrackerProvider above it");
  return tracker;
}

export function TrackerProvider({ children }: { children: ReactNode }) {
  const { notify, notifyError } = useToasts();
  const [status, setStatus] = useState<TrackerStatus | null>(null);
  const [connected, setConnected] = useState(false);
  const [revision, setRevision] = useState(0);
  const [changedSkus, setChangedSkus] = useState<ReadonlySet<string>>(new Set());
  const [watchlist, setWatchlist] = useState<WatchlistResponse | null>(null);
  const [alerts, setAlerts] = useState<AlertEvent[] | null>(null);
  const [snoozes, setSnoozes] = useState<Snooze[]>([]);
  const [update, setUpdate] = useState<ThisComputer["update"]>(null);
  const [checking, setChecking] = useState(false);

  // A check started here reports its own result, so its event doesn't announce it again.
  // The event can come during the check or, on a slow connection, after it.
  const checkingHere = useRef(false);
  const announcedPoll = useRef<string | null>(null);
  const seenPoll = useRef<string | null>(null);

  const bump = useCallback(() => setRevision((current) => current + 1), []);

  /** Takes a new status, and reloads pages when a check has finished since the last one. */
  const applyStatus = useCallback(
    (next: TrackerStatus) => {
      setStatus(next);
      if (next.last_poll_at !== seenPoll.current) {
        seenPoll.current = next.last_poll_at;
        bump();
      }
    },
    [bump],
  );

  const refreshStatus = useCallback(async () => applyStatus(await api.status()), [applyStatus]);
  const refreshWatchlist = useCallback(async () => setWatchlist(await api.watchlist()), []);
  const refreshAlerts = useCallback(async () => {
    const response = await api.alerts();
    setAlerts(response.items);
    setSnoozes(response.snoozes);
  }, []);

  const refresh = useCallback(async () => {
    await Promise.all([refreshStatus(), refreshWatchlist(), refreshAlerts()]);
    bump();
  }, [bump, refreshAlerts, refreshStatus, refreshWatchlist]);

  const highlight = useCallback((skus: string[]) => {
    if (skus.length > 0) setChangedSkus(new Set(skus.map((sku) => sku.toUpperCase())));
  }, []);

  useEffect(() => {
    if (changedSkus.size === 0) return;
    const timer = window.setTimeout(() => setChangedSkus(new Set()), HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [changedSkus]);

  // The tracker looks for a newer version by itself, so asking it now and then is enough.
  useEffect(() => {
    const look = () =>
      void api.thisComputer().then(
        (computer) => setUpdate(computer.update),
        () => undefined,
      );
    look();
    const timer = window.setInterval(look, UPDATE_LOOK_MS);
    return () => window.clearInterval(timer);
  }, []);

  // The first load, then live events, with a slow poll for when the stream is down.
  useEffect(() => {
    const quietly = (work: Promise<unknown>) => void work.catch(() => undefined);
    let loaded = true;
    queueMicrotask(() => {
      refresh().catch(() => {
        loaded = false;
      });
    });

    let connectedBefore = false;
    const onEvent = (event: TrackerEvent) => {
      if (event.event === "poll_started") {
        setStatus((current) => current && { ...current, is_polling_now: true });
        return;
      }
      if (event.status) applyStatus(event.status);
      if (event.event === "connected") {
        // Back after a gap, or after a first load that failed: something may have been missed.
        if (connectedBefore || !loaded) quietly(refresh());
        connectedBefore = true;
      }
      if (event.event !== "poll_completed") return;

      highlight(event.changed_skus ?? []);
      quietly(refreshWatchlist());
      quietly(refreshAlerts()); // A check can also deliver an earlier alert that hadn’t got through.
      const triggered = event.triggered_alerts?.length ?? 0;
      if (triggered > 0) {
        const announced =
          checkingHere.current || event.status?.last_poll_at === announcedPoll.current;
        if (!announced) notify(plural(triggered, "new alert"));
      }
    };

    const stop = listenForEvents(onEvent, setConnected);
    const timer = window.setInterval(() => quietly(refreshStatus()), FALLBACK_REFRESH_MS);
    return () => {
      stop();
      window.clearInterval(timer);
    };
  }, [applyStatus, highlight, notify, refresh, refreshAlerts, refreshStatus, refreshWatchlist]);

  const checkNow = useCallback(async () => {
    checkingHere.current = true;
    setChecking(true);
    try {
      const result = await api.checkNow();
      highlight(result.changed_skus);
      notify(
        `Checked ${formatNumber(result.updated_count)} items. ` +
          `${plural(result.triggered_alerts.length, "new alert")}.`,
      );
    } catch (error) {
      notifyError(error);
    } finally {
      // After a failed check too: the status then says what went wrong.
      await refresh().catch(() => undefined);
      announcedPoll.current = seenPoll.current;
      checkingHere.current = false;
      setChecking(false);
    }
  }, [highlight, notify, notifyError, refresh]);

  const setPaused = useCallback(
    async (paused: boolean) => {
      try {
        applyStatus(await (paused ? api.pause() : api.resume()));
      } catch (error) {
        notifyError(error);
      }
    },
    [applyStatus, notifyError],
  );

  const setMuted = useCallback(
    async (muted: boolean) => {
      try {
        applyStatus(await api.setMuted(muted));
        notify(muted ? "Desktop alerts muted." : "Desktop alerts are back on.");
      } catch (error) {
        notifyError(error);
      }
    },
    [applyStatus, notify, notifyError],
  );

  // These two leave errors to their caller, which knows where to show them.
  const watch = useCallback(
    async (entry: WatchlistInput) => {
      await api.saveWatch(entry);
      await refresh();
    },
    [refresh],
  );
  const unwatch = useCallback(
    async (sku: string) => {
      await api.removeWatch(sku);
      await refresh();
    },
    [refresh],
  );

  const watchedSkus = useMemo(
    () => new Set(watchlist?.items.map((item) => item.sku.toUpperCase())),
    [watchlist],
  );

  const value: Tracker = {
    status,
    connected,
    revision,
    changedSkus,
    watchlist,
    watchedSkus,
    alerts,
    snoozes,
    update,
    checking,
    checkNow,
    setPaused,
    setMuted,
    refresh,
    refreshWatchlist,
    refreshAlerts,
    watch,
    unwatch,
  };
  return <TrackerContext value={value}>{children}</TrackerContext>;
}
