import { DatabaseSync } from 'node:sqlite';

export function openDatabase(path: string) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
  `);
  if (db.prepare('PRAGMA user_version').get()?.user_version === 0) db.exec(`
    BEGIN;
    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
      passwordHash TEXT NOT NULL
    );
    CREATE TABLE groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE
    );
    CREATE TABLE memberships (
      groupId INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('owner', 'member')), PRIMARY KEY (groupId, userId)
    );
    CREATE INDEX memberships_by_user ON memberships(userId);
    CREATE TABLE topics (
      id INTEGER PRIMARY KEY AUTOINCREMENT, groupId INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      title TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE meetings (
      id INTEGER PRIMARY KEY AUTOINCREMENT, groupId INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      topicId INTEGER REFERENCES topics(id) ON DELETE SET NULL, title TEXT NOT NULL, date TEXT NOT NULL,
      place TEXT NOT NULL, durationMin INTEGER NOT NULL, description TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE materials (
      id INTEGER PRIMARY KEY AUTOINCREMENT, groupId INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      topicId INTEGER REFERENCES topics(id) ON DELETE SET NULL, title TEXT NOT NULL, url TEXT NOT NULL
    );
    CREATE TABLE tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT, groupId INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      topicId INTEGER REFERENCES topics(id) ON DELETE SET NULL, title TEXT NOT NULL,
      due TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX meetings_by_group_date ON meetings(groupId, date);
    CREATE INDEX topics_by_group ON topics(groupId);
    CREATE INDEX tasks_by_group ON tasks(groupId);
    CREATE INDEX materials_by_group ON materials(groupId);
    PRAGMA user_version = 1;
    COMMIT;
  `);
  if (db.prepare('PRAGMA user_version').get()?.user_version === 1) db.exec(`
    BEGIN;
    ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin'));
    ALTER TABLE users ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0 CHECK (blocked IN (0, 1));
    PRAGMA user_version = 2;
    COMMIT;
  `);
  if (db.prepare('PRAGMA user_version').get()?.user_version === 2) db.exec(`
    BEGIN;
    ALTER TABLE users ADD COLUMN tokenVersion INTEGER NOT NULL DEFAULT 0;
    PRAGMA user_version = 3;
    COMMIT;
  `);
  if (db.prepare('PRAGMA user_version').get()?.user_version === 3) db.exec(`
    BEGIN;
    ALTER TABLE users ADD COLUMN reminderMinutes INTEGER NOT NULL DEFAULT 30
      CHECK (reminderMinutes IN (0,15,30,60,1440));
    PRAGMA user_version = 4;
    COMMIT;
  `);
  return db;
}
