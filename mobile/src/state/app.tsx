// App-wide state: the phone's database and files, preferences, the linked computer and the clip queue.
import { AppState } from "react-native";
import { fetch as expoFetch } from "expo/fetch";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Db } from "../db/db";
import * as repo from "../db/repo";
import type { FileStore } from "../files/store";
import { LinkClient, type FetchLike } from "../link/client";
import { keyFromText, useRandomSource } from "../link/crypto";
import { processQueue, type QueueResult } from "../link/queue";

useRandomSource((n) => Crypto.getRandomBytes(n));

export const newId = () => Crypto.randomUUID().replace(/-/g, "").slice(0, 24);

const keyName = (computerId: string) => `link-key-${computerId}`;

export async function storeLinkKey(computerId: string, key: string) {
  // Kept in the Android Keystore / iOS Keychain, never in the database or logs.
  await SecureStore.setItemAsync(keyName(computerId), key, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
}

export async function deleteLinkKey(computerId: string) {
  await SecureStore.deleteItemAsync(keyName(computerId));
}

const linkFetch: FetchLike = async (url, init) => {
  // Send a plain ArrayBuffer copy: every fetch implementation accepts that as a body.
  const body = init.body ? (init.body.slice().buffer as ArrayBuffer) : undefined;
  const res = await expoFetch(url, { method: init.method, headers: init.headers, body, signal: init.signal });
  return { status: res.status, arrayBuffer: () => res.arrayBuffer() };
};

export function makeClient(computer: repo.Computer, key: string) {
  return new LinkClient({ deviceId: computer.id, key: keyFromText(key), hosts: computer.hosts, port: computer.port, lastHost: computer.last_host }, linkFetch);
}

export interface Connection {
  state: "none" | "checking" | "online" | "offline" | "refused";
  message: string | null;
  checkedAt: number | null;
}

interface AppValue {
  db: Db;
  files: FileStore;
  prefs: repo.AppPrefs;
  setPrefs: (p: Partial<repo.AppPrefs>) => Promise<void>;
  computer: repo.Computer | null;
  client: LinkClient | null;
  connection: Connection;
  /** Bumped whenever library data changes, so screens reload. */
  version: number;
  changed: () => void;
  reloadComputer: () => Promise<void>;
  runQueue: () => Promise<QueueResult | null>;
}

const AppContext = createContext<AppValue | null>(null);

export function useApp(): AppValue {
  const v = useContext(AppContext);
  if (!v) throw new Error("useApp outside AppProvider");
  return v;
}

export function AppProvider({ db, files, initialPrefs, children }: { db: Db; files: FileStore; initialPrefs: repo.AppPrefs; children: ReactNode }) {
  const [prefs, setPrefsState] = useState(initialPrefs);
  const [computer, setComputer] = useState<repo.Computer | null>(null);
  const [client, setClient] = useState<LinkClient | null>(null);
  const [connection, setConnection] = useState<Connection>({ state: "none", message: null, checkedAt: null });
  const [version, setVersion] = useState(0);
  const changed = useCallback(() => setVersion((v) => v + 1), []);
  const running = useRef(false);

  const reloadComputer = useCallback(async () => {
    const c = await repo.getComputer(db);
    setComputer(c);
    if (!c) {
      setClient(null);
      setConnection({ state: "none", message: null, checkedAt: null });
      return;
    }
    const key = await SecureStore.getItemAsync(keyName(c.id));
    if (!key) {
      setClient(null);
      setConnection({ state: "refused", message: "This phone's link key is missing. Pair it with your computer again.", checkedAt: Date.now() });
      return;
    }
    setClient(makeClient(c, key));
  }, [db]);

  useEffect(() => {
    reloadComputer();
  }, [reloadComputer]);

  const runQueue = useCallback(async () => {
    if (!client || !computer || running.current) return null;
    running.current = true;
    setConnection((c) => ({ ...c, state: c.state === "online" ? "online" : "checking" }));
    try {
      const result = await processQueue({ db, files, client, computerId: computer.id, newId });
      if (result.reachable) {
        setConnection({ state: "online", message: result.problem, checkedAt: Date.now() });
        if (client.lastHost) await repo.markComputerSeen(db, computer.id, client.lastHost);
      } else {
        const refused = /didn't accept|clock/.test(result.problem ?? "");
        setConnection({ state: refused ? "refused" : "offline", message: result.problem, checkedAt: Date.now() });
      }
      changed();
      return result;
    } finally {
      running.current = false;
    }
  }, [client, computer, db, files, changed]);

  // Work the queue while the app is open: right away, whenever it comes back to the foreground,
  // and every few seconds while clips are open. Nothing runs in the background.
  useEffect(() => {
    if (!client) return;
    let active = AppState.currentState === "active";
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      if (!active) return;
      await runQueue();
      const open = (await repo.listClips(db, { status: repo.OPEN_STATUSES, limit: 1 })).length > 0;
      timer = setTimeout(tick, open ? 3000 : 30000);
    };
    tick();
    const sub = AppState.addEventListener("change", (s) => {
      const nowActive = s === "active";
      if (nowActive && !active) {
        active = true;
        if (timer) clearTimeout(timer);
        tick();
      } else if (!nowActive) {
        active = false;
        if (timer) clearTimeout(timer);
      }
    });
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      sub.remove();
    };
  }, [client, db, runQueue]);

  const setPrefs = useCallback(async (p: Partial<repo.AppPrefs>) => {
    setPrefsState(await repo.setPrefs(db, p));
  }, [db]);

  const value = useMemo<AppValue>(() => ({
    db, files, prefs, setPrefs, computer, client, connection, version, changed, reloadComputer, runQueue,
  }), [db, files, prefs, setPrefs, computer, client, connection, version, changed, reloadComputer, runQueue]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

/** Loads data and reloads it whenever the library changes. */
export function useData<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const { version } = useApp();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(() => {
    setLoading(true);
    load().then((d) => {
      setData(d);
      setError(null);
    }, (e) => setError(e instanceof Error ? e.message : String(e))).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    reload();
  }, [reload, version]);
  return { data, error, loading, reload };
}
