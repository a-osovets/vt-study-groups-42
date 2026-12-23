import type { TestContext } from 'node:test';
import type { DatabaseSync } from 'node:sqlite';
import type { Server } from 'node:http';
import type { Session, AdminUser, StudyGroup, Profile, Meeting, Task, Material, Page, Reminder, ResourceMap } from './models.ts';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from './app.ts';
import { openDatabase } from './db.ts';

interface Options {
  token?: string;
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  checkHeaders?: (headers: Headers) => void;
}

function portOf(server: Server) {
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  return addr.port;
}

async function fixture(t: TestContext, filename = ':memory:', configure?: (db: DatabaseSync) => void) {
  const db = openDatabase(filename);
  configure?.(db);
  const server = createApp({ db, secret: 'integration-tests-only-secret-from-fixture', allowedOrigins: ['http://localhost:5180'] }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve) => server.close(() => { db.close(); resolve(); })));
  return async <T = unknown>(path: string, status: number, { token, method = 'GET', body, headers = {}, checkHeaders }: Options = {}): Promise<T> => {
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(`http://127.0.0.1:${portOf(server)}/api${path}`, { method, headers, body: JSON.stringify(body) });
    const kind = response.headers.get('content-type') ?? '';
    const data = kind.includes('json') ? await response.json() : await response.text();
    assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(data)}`);
    checkHeaders?.(response.headers);
    return data as T;
  };
}

type TestApi = Awaited<ReturnType<typeof fixture>>;
const signup = (api: TestApi, email: string, name: string) => api<Session>('/auth/register', 201, { method: 'POST', body: { email, name, password: 'course-group-demo' } });
type Created = ResourceMap & { groups: StudyGroup };
const post = <K extends keyof Created>(api: TestApi, path: `/${K}`, token: string, body: object) =>
  api<Created[K]>(path, 201, { method: 'POST', token, body });

test('приёмка: группа, план встреч, задачи и сохранение в SQLite', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'study-groups-test-'));
  try {
    const filename = join(directory, 'test.sqlite');
    let meetingId: number;
    let taskId: number;
    await t.test('создание и обновление', async (phase) => {
      const api = await fixture(phase, filename);
      const { token } = await signup(api, 'owner@example.test', 'Анна');
      const group = await post(api, '/groups', token, { name: 'Веб-технологии' });
      assert.equal(group.memberCount, 1);
      assert.equal(group.role, 'owner');
      const topic = await post(api, '/topics', token, { groupId: group.id, title: 'REST API' });
      const event = await post(api, '/meetings', token, {
        groupId: group.id, topicId: topic.id, title: 'Разбор билетов', date: '2035-02-20T18:00:00+03:00', place: 'Ауд. 215', durationMin: 90,
      });
      meetingId = event.id;
      assert.equal(event.date, '2035-02-20T15:00:00.000Z');
      const task = await post(api, '/tasks', token, { groupId: group.id, topicId: topic.id, title: 'Решить задачи', due: '2035-02-20' });
      taskId = task.id;
      const completed = await api<Task>('/tasks/' + task.id, 200, { method: 'PATCH', token, body: { done: true } });
      assert.equal(completed.done, true);
      assert.equal(completed.topicId, topic.id);
      assert.equal(completed.due, '2035-02-20');
      const match = await api<Page<Meeting>>('/meetings?q=' + encodeURIComponent('БИЛЕТОВ') + '&limit=1', 200, { token });
      assert.equal(match.total, 1);
      assert.equal(match.items[0].id, event.id);
      const exported = await api<string>('/meetings/calendar.ics?groupId=' + group.id, 200, { token });
      assert.match(exported, /DTSTART:20350220T150000Z/);
      assert.match(exported, /DTEND:20350220T163000Z/);
    });
    await t.test('данные после перезапуска', async (phase) => {
      const api = await fixture(phase, filename);
      const { token } = await api<Session>('/auth/login', 200, { method: 'POST', body: {
        email: 'owner@example.test', password: 'course-group-demo',
      } });
      assert.equal((await api<Meeting>('/meetings/' + meetingId, 200, { token })).title, 'Разбор билетов');
      assert.equal((await api<Task>('/tasks/' + taskId, 200, { token })).done, true);
      await api<Meeting>('/meetings/' + meetingId, 204, { method: 'DELETE', token });
      await api<Meeting>('/meetings/' + meetingId, 404, { token });
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('членство, материалы и прогресс тем', async (t) => {
  const api = await fixture(t);
  await api('/groups', 401);
  const { token: owner } = await signup(api, 'owner@example.test', 'Аня');
  const { token: member } = await signup(api, 'member@example.test', 'Борис');
  const group = await post(api, '/groups', owner, { name: 'Подготовка к экзамену' });
  assert.deepEqual(await api('/groups', 200, { token: member }), []);
  await api<StudyGroup>('/groups/' + group.id, 404, { token: member });
  const joined = await api<StudyGroup>('/groups/join', 200, { method: 'POST', token: member, body: { code: group.code } });
  assert.equal(joined.role, 'member');
  assert.equal(joined.memberCount, 2);
  const topic = await post(api, '/topics', member, { groupId: group.id, title: 'SQLite' });
  const material = await post(api, '/materials', owner, {
    groupId: group.id, topicId: topic.id, title: 'Документация', url: 'https://sqlite.org/docs.html',
  });
  assert.equal((await api<Material>('/materials/' + material.id, 200, { token: member })).title, 'Документация');
  await api('/topics/' + topic.id, 200, { method: 'PATCH', token: member, body: { done: true } });
  assert.equal((await api<StudyGroup>('/groups/' + group.id, 200, { token: owner })).completedTopics, 1);
  await api('/topics/' + topic.id, 204, { method: 'DELETE', token: member });
  assert.equal((await api<Material>('/materials/' + material.id, 200, { token: owner })).topicId, null);
});

test('профиль, права администратора и отзыв сессии после блокировки', async (t) => {
  let db!: DatabaseSync;
  const api = await fixture(t, ':memory:', (connection) => { db = connection; });
  const student = await signup(api, 'student@example.test', 'Студент');
  const admin = await signup(api, 'admin@example.test', 'Администратор');
  db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(admin.user.id);
  assert.equal((await api<Profile>('/auth/me', 200, { token: student.token })).role, 'user');
  await api<Page<AdminUser>>('/admin/users', 403, { token: student.token });
  await api('/admin/users/' + admin.user.id, 403, { token: student.token, method: 'PATCH', body: { blocked: true } });
  const users = await api<Page<AdminUser>>('/admin/users', 200, { token: admin.token });
  assert.equal(users.total, 2);
  assert.ok(users.items.every((user) => !('passwordHash' in user)));
  await api('/admin/users/' + admin.user.id, 403, { token: admin.token, method: 'PATCH', body: { blocked: true } });
  const path = '/admin/users/' + student.user.id;
  const credentials = { email: student.user.email, password: 'course-group-demo' };
  await api<Session>('/auth/login', 401, { method: 'POST', body: { ...credentials, password: 'wrong-password' } });
  await api(path, 200, { token: admin.token, method: 'PATCH', body: { blocked: true } });
  await api<Profile>('/auth/me', 401, { token: student.token });
  await api<Session>('/auth/login', 403, { method: 'POST', body: credentials });
  await api(path, 200, { token: admin.token, method: 'PATCH', body: { blocked: false } });
  await api<Profile>('/auth/me', 401, { token: student.token });
  const login = await api<Session>('/auth/login', 200, { method: 'POST', body: credentials });
  await api<Profile>('/auth/me', 200, { token: login.token });
});

test('защитные заголовки и разрешённые источники CORS', async (t) => {
  const api = await fixture(t);
  await api('/health', 200, {
    headers: { Origin: 'https://other.example' },
    checkHeaders: (headers) => {
      assert.equal(headers.get('access-control-allow-origin'), null);
      assert.equal(headers.get('x-content-type-options'), 'nosniff');
      assert.match(headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
    },
  });
  await api<Profile>('/auth/me', 204, {
    method: 'OPTIONS',
    headers: { Origin: 'http://localhost:5180', 'Access-Control-Request-Method': 'GET' },
    checkHeaders: (headers) => assert.equal(headers.get('access-control-allow-origin'), 'http://localhost:5180'),
  });
});

test('напоминания учитывают членство, время, статус, личную настройку и экспорт', async (t) => {
  const api = await fixture(t);
  const { token } = await signup(api, 'a@example.test', 'Анна');
  const { token: other } = await signup(api, 'b@example.test', 'Иван');
  const group = await post(api, '/groups', token, { name: 'Проект' });
  const upcoming = (min: number, done = false) => post(api, '/meetings', token, {
    title: 'Проверка', groupId: group.id, date: new Date(Date.now() + min * 60000).toISOString(), done, place: '215',
  });
  const soon = await upcoming(20);
  await upcoming(-10);
  await upcoming(40);
  await upcoming(5, true);
  const get = () => api<Reminder[]>('/reminders', 200, { token });
  const calendar = () => api<string>('/meetings/calendar.ics?groupId=' + group.id, 200, { token });
  const set = (reminderMinutes: number, status = 200) => api<Profile>('/auth/me', status, { token, method: 'PATCH', body: { reminderMinutes } });
  assert.deepEqual((await get()).map(item => item.id), [soon.id]);
  assert.deepEqual(await api<Reminder[]>('/reminders', 200, { token: other }), []);
  await api<Reminder[]>('/reminders', 401);
  assert.equal((await calendar()).split('TRIGGER:-PT30M').length - 1, 2);
  await set(999, 422);
  await api<Profile>('/auth/me', 422, { token, method: 'PATCH', body: { role: 'admin', reminderMinutes: 0 } });
  await set(15);
  assert.deepEqual(await get(), []);
  await set(60);
  assert.equal((await get()).length, 2);
  await set(0);
  assert.deepEqual(await get(), []);
  assert.doesNotMatch(await calendar(), /VALARM/);
  assert.equal((await api<Profile>('/auth/me', 200, { token: other })).reminderMinutes, 30);
});

test('метрики Prometheus не раскрывают идентификаторы, поисковые строки и токены', async (t) => {
  const db = openDatabase(':memory:');
  const server = createApp({ db, secret: 'integration-tests-only-secret-from-fixture' }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); db.close(); });
  const base = 'http://127.0.0.1:' + portOf(server);
  const reg = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Test', email: 'metrics@example.test', password: 'testing-only-pass' }) });
  const { token } = await reg.json() as Session;
  const reply = await fetch(base + '/api/meetings/768473?q=privateSearch', { headers: { Authorization: 'Bearer ' + token } });
  assert.equal(reply.status, 404);
  const text = await (await fetch(base + '/metrics')).text();
  assert.match(text, /study_http_requests_total.*meetings\/:id.*404/);
  assert.match(text, /study_http_request_duration_seconds_bucket/);
  assert.match(text, /study_http_in_flight 0/);
  for (const value of ['768473', 'privateSearch', 'metrics@example.test', token]) assert.ok(!text.includes(value));
});
