import * as SQLite from "expo-sqlite";

const DB_NAME = "bubble_ai_v1.db";

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * Opens and initializes the on-device SQLite database.
 * Local source of truth. Only eligible accounts with active backup upload a filtered snapshot.
 */
export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = initDatabase();
  }
  return dbPromise;
}

async function initDatabase(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  await db.execAsync(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS backup_state (
      uid TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 0,
      snapshot TEXT, synced_at TEXT
    );
    CREATE TABLE IF NOT EXISTS parked_tasks (
      uid TEXT NOT NULL, id TEXT NOT NULL, task TEXT NOT NULL, PRIMARY KEY(uid, id)
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'in_progress', 'completed')),
      due TEXT,
      priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
      category TEXT NOT NULL DEFAULT 'personal',
      recurrence TEXT NOT NULL DEFAULT 'none',
      notes TEXT,
      raw_transcript TEXT,
      needs_review INTEGER NOT NULL DEFAULT 0,
      notification_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      completed_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
    CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due);
    -- Keep legacy text on the device as ordinary tasks. Never resubmit on reconnect.
    UPDATE tasks SET needs_review = 0 WHERE needs_review = 1;

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    );

    -- An empty database after reinstall is not a request to erase a backup.
    -- Both the app and the Android overlay delete through this table. Parking
    -- tasks on sign-out must never count as deleting the last task.
    CREATE TRIGGER IF NOT EXISTS track_last_task_delete AFTER DELETE ON tasks
    WHEN NOT EXISTS (SELECT 1 FROM tasks)
    BEGIN
      INSERT OR REPLACE INTO settings(key,value)
        SELECT 'emptyByDelete:' || value, '1' FROM settings
        WHERE key='taskOwner' AND value <> ''
          AND NOT EXISTS (SELECT 1 FROM parked_tasks WHERE uid=settings.value);
    END;
    CREATE TRIGGER IF NOT EXISTS clear_last_task_delete AFTER INSERT ON tasks
    BEGIN
      DELETE FROM settings WHERE key='emptyByDelete:' || (SELECT value FROM settings WHERE key='taskOwner');
    END;

    -- On-device tester metrics ONLY (never uploaded automatically)
    CREATE TABLE IF NOT EXISTS tester_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      duration_ms INTEGER,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tester_events_type ON tester_events(event_type);
  `);

  // Safe, idempotent migration for existing installs upgrading to category + recurrence
  const columns = await db.getAllAsync<{ name: string }>("PRAGMA table_info(tasks)");
  const colNames = new Set(columns.map((c) => c.name));
  if (!colNames.has("alert_mode")) {
    await db.execAsync("ALTER TABLE tasks ADD COLUMN alert_mode TEXT;");
  }
  if (!colNames.has("reminder_minutes_before")) {
    await db.execAsync("ALTER TABLE tasks ADD COLUMN reminder_minutes_before INTEGER;");
  }
  if (!colNames.has("category")) {
    await db.execAsync(
      "ALTER TABLE tasks ADD COLUMN category TEXT NOT NULL DEFAULT 'personal';"
    );
  }
  if (!colNames.has("recurrence")) {
    await db.execAsync(
      "ALTER TABLE tasks ADD COLUMN recurrence TEXT NOT NULL DEFAULT 'none';"
    );
  }

  return db;
}
