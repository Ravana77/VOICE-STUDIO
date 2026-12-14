import * as SQLite from "expo-sqlite";
import { migrate, type Db, type Param } from "./db";

export async function openDb(name = "voice-studio.db"): Promise<Db> {
  const sql = await SQLite.openDatabaseAsync(name);
  await sql.execAsync("PRAGMA journal_mode = WAL");
  const db: Db = {
    exec: (s) => sql.execAsync(s),
    run: async (s, p: Param[] = []) => ({ changes: (await sql.runAsync(s, p)).changes }),
    all: (s, p: Param[] = []) => sql.getAllAsync(s, p),
    get: async (s, p: Param[] = []) => (await sql.getFirstAsync(s, p)) ?? null,
    transaction: (fn) => sql.withTransactionAsync(fn),
  };
  await migrate(db);
  return db;
}
