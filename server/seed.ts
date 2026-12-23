import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import bcrypt from 'bcryptjs';
import { openDatabase } from './db.ts';

const filename = resolve(process.env.DATABASE_PATH || 'data/study-groups.db');
mkdirSync(dirname(filename), { recursive: true });
const db = openDatabase(filename);
const accounts = [
  { role: 'admin', name: 'Администратор', email: 'admin@demo.example', password: randomBytes(15).toString('base64url') },
  { role: 'user', name: 'Участник группы', email: 'student@demo.example', password: randomBytes(15).toString('base64url') },
];

try {
  db.exec('BEGIN IMMEDIATE');
  db.exec('CREATE TABLE IF NOT EXISTS applied_seeds (name TEXT PRIMARY KEY)');
  if (db.prepare('SELECT 1 FROM applied_seeds WHERE name = ?').get('defense-demo-v1')) {
    db.exec('COMMIT');
    console.log('Демоданные уже созданы. Для новой пары аккаунтов укажите отдельный DATABASE_PATH.');
  } else {
    const insert = db.prepare('INSERT INTO users (role, name, email, passwordHash) VALUES (?,?,?,?) RETURNING id');
    const [, owner] = accounts.map(({ role, name, email, password }) => insert.get(role, name, email, bcrypt.hashSync(password, 10))!);
    const group = db.prepare('INSERT INTO groups (name, description, code) VALUES (?,?,?) RETURNING id')
      .get('Подготовка по веб-технологиям', 'Демонстрационная группа с темами, встречей и задачей.', randomBytes(6).toString('hex'))!;
    db.prepare("INSERT INTO memberships (groupId, userId, role) VALUES (?, ?, 'owner')").run(group.id, owner.id);
    const topic = db.prepare('INSERT INTO topics (groupId, title) VALUES (?,?) RETURNING id').get(group.id, 'REST API')!;
    const meeting = new Date(Date.now() + 2 * 86_400_000);
    meeting.setMinutes(0, 0, 0);
    db.prepare('INSERT INTO meetings (groupId, topicId, title, date, place, durationMin, description) VALUES (?,?,?,?,?,?,?)')
      .run(group.id, topic.id, 'Разбор экзаменационных вопросов', meeting.toISOString(), 'Аудитория 215', 60, 'Разобрать методы HTTP и статусы ответов.');
    db.prepare('INSERT INTO tasks (groupId, topicId, title, due) VALUES (?,?,?,?)')
      .run(group.id, topic.id, 'Подготовить примеры HTTP-запросов', meeting.toISOString().slice(0, 10));
    db.prepare('INSERT INTO materials (groupId, topicId, title, url) VALUES (?,?,?,?)')
      .run(group.id, topic.id, 'Справочник по HTTP', 'https://developer.mozilla.org/en-US/docs/Web/HTTP');
    db.prepare('INSERT INTO applied_seeds (name) VALUES (?)').run('defense-demo-v1');
    db.exec('COMMIT');
    for (const { role, email, password } of accounts) console.log(`${role}: ${email}   пароль: ${password}`);
  }
} catch (error) {
  if (db.isTransaction) db.exec('ROLLBACK');
  throw error;
} finally {
  db.close();
}
