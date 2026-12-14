// A small async database interface. The app uses expo-sqlite; the tests use Node's built-in SQLite,
// so the same queries and migrations are tested on a real SQLite engine.

export type Param = string | number | null;

export interface Db {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: Param[]): Promise<{ changes: number }>;
  all<T>(sql: string, params?: Param[]): Promise<T[]>;
  get<T>(sql: string, params?: Param[]): Promise<T | null>;
  transaction(fn: () => Promise<void>): Promise<void>;
}

export const SCHEMA_VERSION = 1;

const MIGRATIONS: Record<number, string> = {
  1: `
    CREATE TABLE IF NOT EXISTS voices (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      language TEXT NOT NULL DEFAULT 'en',
      accent TEXT NOT NULL DEFAULT '',
      gender_label TEXT NOT NULL DEFAULT '',
      ref_text TEXT NOT NULL DEFAULT '',
      consent_confirmed_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      sample_file TEXT,
      sample_seconds REAL,
      sample_bytes INTEGER
    );
    CREATE TABLE IF NOT EXISTS collections (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS voice_collections (
      voice_id TEXT NOT NULL REFERENCES voices(id) ON DELETE CASCADE,
      collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
      PRIMARY KEY (voice_id, collection_id)
    );
    CREATE TABLE IF NOT EXISTS clips (
      id TEXT PRIMARY KEY,
      voice_id TEXT REFERENCES voices(id) ON DELETE SET NULL,
      voice_name TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL,
      language TEXT NOT NULL,
      engine_id TEXT NOT NULL,
      settings_json TEXT NOT NULL DEFAULT '{}',
      format TEXT NOT NULL DEFAULT 'wav',
      title TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      progress REAL NOT NULL DEFAULT 0,
      error TEXT,
      note TEXT,
      file TEXT,
      duration_s REAL,
      remote_id TEXT,
      computer_id TEXT,
      origin TEXT NOT NULL DEFAULT 'phone',
      created_at TEXT NOT NULL,
      finished_at TEXT
    );
    CREATE INDEX IF NOT EXISTS clips_status ON clips(status);
    CREATE TABLE IF NOT EXISTS remote_voices (
      voice_id TEXT NOT NULL REFERENCES voices(id) ON DELETE CASCADE,
      computer_id TEXT NOT NULL,
      remote_voice_id TEXT NOT NULL,
      PRIMARY KEY (voice_id, computer_id)
    );
    CREATE TABLE IF NOT EXISTS computers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      hosts_json TEXT NOT NULL,
      port INTEGER NOT NULL,
      paired_at TEXT NOT NULL,
      last_ok_at TEXT,
      last_host TEXT
    );
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `,
};

export async function migrate(db: Db): Promise<void> {
  await db.exec("PRAGMA foreign_keys = ON");
  const row = await db.get<{ user_version: number }>("PRAGMA user_version");
  let version = row?.user_version ?? 0;
  if (version > SCHEMA_VERSION) {
    throw new Error("This library was made by a newer Voice Studio. Please update the app.");
  }
  while (version < SCHEMA_VERSION) {
    version++;
    const sql = MIGRATIONS[version];
    await db.transaction(async () => {
      await db.exec(sql);
      await db.exec(`PRAGMA user_version = ${version}`);
    });
  }
  // Clips that were mid-send when the app closed go back to waiting; nothing is lost.
  await db.run("UPDATE clips SET status = 'waiting' WHERE status = 'sending'");
}
