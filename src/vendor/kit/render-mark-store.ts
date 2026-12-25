// vendored from code-kit@0.145.0, src/ts/web/render-mark-store.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Durable store of the crash marks (`pure/render-marks`, watchdog `web/render-guard`): IndexedDB with `put` and `commit()`, plus a copy in memory.
 *
 *  Why not `localStorage`: Chromium writes it with a rate limit (only the first write of a session is on disk after 5 s, later ones take up to about 60 s,
 *  measured: 5.1 / 53.7 / 59.0 / 59.0 s), so `kill -9` or "force quit" during the hang loses the mark. Why not a file in the plugin folder: the write is
 *  asynchronous and its continuations need the hanging main thread, and the folder syncs (a mark belongs to the device). IndexedDB with `put` and `commit()`
 *  survives `kill -9` even 0.3 s into a 30 s hang (measured; `commit()` carries it: `strict` without `commit()` lost the mark 3 of 3 times, `commit()` alone
 *  kept it 3 of 3 times), is device-local and a web standard. Where `commit()` is missing the protection is limited to the session (caught, not measured).
 *  Reading is synchronous (from memory), writing happens when the mark is set, BEFORE the drawing. Without IndexedDB (private mode, quota) the store works
 *  in memory only, without a flood of errors. After a failed or overdue read it stays in memory too: writing would replace the stored marks, which were
 *  never seen, with the few of this session.
 *
 *  Origin: svg-studio `obsidian/mark-store.ts` (obsidian-kit `src/apps/svg-studio`, Welle 48 E23). `openMarkStore` takes the database name instead of the
 *  app. Fixed against the source: an open that succeeded after the timeout left its connection open for the life of the window; a read that never answered
 *  hung the start; a failed read was followed by overwriting the store; a database without the object store failed on every write. */
import { parseMarks, type Mark } from "./render-marks";

export interface MarkStore {
  /** The marks, synchronous (from memory). */
  read(): Mark[];
  /** Replaces the list; persisting runs in the background and never throws. */
  write(marks: Mark[]): void;
  /** Closes the connection to the durable store (the plugin unloads). */
  close(): void;
}

/** What the durable part has to do: read once (at start), write without waiting. */
export interface DurablePort {
  read(): Promise<unknown>;
  write(marks: Mark[]): void;
  close?(): void;
}

/** Memory plus (if present) a durable port. Reads the port once; after an error there the port is closed and the store works in memory only. */
export async function createMarkStore(port: DurablePort | null): Promise<MarkStore> {
  let mem: Mark[] = [];
  let durable = port;
  const shut = (): void => {
    try { durable?.close?.(); } catch { /* already closed */ }
  };
  if (durable !== null) {
    try {
      mem = parseMarks(await durable.read());
    } catch (e) {
      console.warn("render-mark-store: the stored marks could not be read, working in memory only", e);
      shut();
      durable = null;
    }
  }
  return {
    read: () => mem,
    write(marks) {
      mem = marks;
      try { durable?.write(marks); } catch { /* without the durable store the protection holds in this session only */ }
    },
    close: shut,
  };
}

const STORE_NAME = "marks";
const KEY = "list";

/** So long the start waits for IndexedDB, open and first read together; then the store works in memory only (a blocked open sends no event, a read waits
 *  behind a `readwrite` transaction of another connection, and the host loads plugins one by one). */
export const OPEN_TIMEOUT_MS = 1500;

/** IndexedDB as durable port; `null` if it is missing, cannot be opened, lacks the object store or does not answer within `OPEN_TIMEOUT_MS`. The same
 *  deadline covers the first `read()`, which rejects when it passes. */
export function openIdbPort(name: string): Promise<DurablePort | null> {
  return new Promise((resolve) => {
    let settled = false;
    let overdue = false;
    let failRead: (() => void) | null = null;
    const done = (port: DurablePort | null): void => {
      settled = true;
      if (port === null) window.clearTimeout(timer);
      resolve(port);
    };
    const timer = window.setTimeout(() => {
      overdue = true;
      if (!settled) done(null);
      else failRead?.();
    }, OPEN_TIMEOUT_MS);
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(name, 1);
    } catch {
      done(null);
      return;
    }
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE_NAME); };
    req.onerror = () => { done(null); };
    req.onblocked = () => { done(null); };
    req.onsuccess = () => {
      const db = req.result;
      // Too late (timeout or `blocked`): nobody would ever close this connection.
      if (settled) { db.close(); return; }
      // Same name and version from somewhere else, without our store: every transaction would throw.
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        console.warn(`render-mark-store: database "${name}" has no object store "${STORE_NAME}", working in memory only`);
        db.close();
        done(null);
        return;
      }
      // A later schema version or a `deleteDatabase` must not hang on our open connection.
      db.onversionchange = () => { db.close(); };
      done({
        close: () => { window.clearTimeout(timer); db.close(); },
        read: () => new Promise((res, rej) => {
          const finish = (): void => { failRead = null; window.clearTimeout(timer); };
          const fail = (error: unknown): void => { finish(); rej(error instanceof Error ? error : new Error("indexeddb read")); };
          if (overdue) { fail(new Error("indexeddb read timeout")); return; }
          failRead = () => { fail(new Error("indexeddb read timeout")); };
          try {
            const get = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(KEY);
            get.onsuccess = () => { finish(); res(get.result); };
            get.onerror = () => { fail(get.error); };
          } catch (e) {
            fail(e);
          }
        }),
        write(marks) {
          // `strict`: the data is on disk when the transaction completes; `commit()` starts that at once, even if the main thread hangs afterwards (measured).
          const tx = db.transaction(STORE_NAME, "readwrite", { durability: "strict" });
          tx.objectStore(STORE_NAME).put(marks, KEY);
          tx.commit();
        },
      });
    };
  });
}

/** The consumer's store: IndexedDB under `dbName` (one per vault: put the app id into the name), otherwise memory. */
export async function openMarkStore(dbName: string): Promise<MarkStore> {
  return createMarkStore(await openIdbPort(dbName));
}
