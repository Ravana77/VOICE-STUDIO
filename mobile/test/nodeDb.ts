// Real SQLite for tests, through Node's built-in module, behind the same Db interface the app uses.
import { DatabaseSync } from "node:sqlite";
import { migrate, type Db } from "../src/db/db";

export async function memoryDb(): Promise<Db> {
  const sql = new DatabaseSync(":memory:");
  let depth = 0;
  const db: Db = {
    exec: async (s) => {
      sql.exec(s);
    },
    run: async (s, p = []) => ({ changes: Number(sql.prepare(s).run(...p).changes) }),
    all: async <T,>(s: string, p: (string | number | null)[] = []) => sql.prepare(s).all(...p) as T[],
    get: async <T,>(s: string, p: (string | number | null)[] = []) => (sql.prepare(s).get(...p) as T | undefined) ?? null,
    transaction: async (fn) => {
      if (depth > 0) return fn();
      depth++;
      sql.exec("BEGIN");
      try {
        await fn();
        sql.exec("COMMIT");
      } catch (e) {
        sql.exec("ROLLBACK");
        throw e;
      } finally {
        depth--;
      }
    },
  };
  await migrate(db);
  return db;
}

export function memoryFiles(free = 10 * 1024 ** 3) {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    write: async (n: string, d: Uint8Array) => void files.set(n, d),
    read: async (n: string) => {
      const d = files.get(n);
      if (!d) throw new Error(`no file ${n}`);
      return d;
    },
    importFrom: async (uri: string, n: string) => {
      const d = files.get(uri) ?? new Uint8Array(10);
      files.set(n, d);
      return d.length;
    },
    remove: async (n: string) => void files.delete(n),
    exists: (n: string) => files.has(n),
    uri: (n: string) => `memory://${n}`,
    size: (n: string) => files.get(n)?.length ?? 0,
    freeBytes: () => free,
  };
}

let counter = 0;
export const newId = () => `id${String(++counter).padStart(6, "0")}`;
