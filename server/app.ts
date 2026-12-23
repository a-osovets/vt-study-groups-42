import type { DatabaseSync, SQLInputValue, SQLOutputValue } from 'node:sqlite';
import type { Request, Response, NextFunction } from 'express';
import type { Profile, User } from './models.ts';
import { randomBytes } from 'node:crypto';
import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { credentials, groupSchema, joinSchema, schemas, signup } from './schemas.ts';
import { monitor } from './metrics.ts';
import { documentation } from './docs.ts';
import { calendar } from './calendar.ts';

interface AppOptions {
  db: DatabaseSync;
  secret: string;
  allowedOrigins?: string[];
  publicDir?: string;
  logger?: (entry: { time: string; event: string } & Record<string, unknown>) => void;
}

declare module 'express-serve-static-core' {
  interface Locals {
    userId: number;
    user: Profile;
  }
}

const userRow = z.object({
  id: z.number(), name: z.string(), email: z.string(), role: z.enum(['admin', 'user']),
});
const sessionRow = userRow.extend({
  blocked: z.number(), tokenVersion: z.number(), reminderMinutes: z.number(),
});
const loginRow = sessionRow.extend({ passwordHash: z.string() });
type DbRow = Record<string, SQLOutputValue>;
type Fields = Record<string, string | boolean | number | null | undefined>;

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const notFound = () => new HttpError(404, 'Запись не найдена');
const idSchema = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const querySchema = z.object({
  groupId: idSchema.optional(), q: z.string().trim().max(120).default(''),
  limit: z.coerce.number().int().min(1).max(100).default(20), offset: z.coerce.number().int().min(0).default(0),
  upcoming: z.enum(['true', 'false']).optional(),
});

function parse<T>(schema: z.ZodType<T>, value: unknown, status = 422) {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(status, result.error.issues.map(({ path, message }) =>
      [path.join('.'), message].filter(Boolean).join(': ')).join('. '));
  }
  return result.data;
}

function publicRow(row: DbRow) {
  const keys = { id: Number(row.id), groupId: Number(row.groupId) };
  if ('done' in row) return { ...row, ...keys, done: Boolean(row.done) };
  return { ...row, ...keys };
}

export function createApp({ db, secret, publicDir, allowedOrigins = [], logger }: AppOptions) {
  const app = express();
  const origins = new Set(allowedOrigins);
  const publicUser = 'id, name, email, role, blocked';
  const findUser = db.prepare(`SELECT ${publicUser} FROM users WHERE id = ?`);
  const findSessionUser = db.prepare(`SELECT ${publicUser}, reminderMinutes, tokenVersion FROM users WHERE id = ?`);
  const log = (event: string, details: Record<string, unknown>) => logger?.({ time: new Date().toISOString(), event, ...details });
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
    });
    const origin = req.get('Origin');
    res.vary('Origin');
    if (origin && origins.has(origin)) {
      res.set({
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      });
      if (req.method === 'OPTIONS' && req.get('Access-Control-Request-Method')) return res.status(204).end();
    }
    next();
  });
  monitor(app);
  documentation(app);
  app.use(express.json({ limit: '64kb' }));
  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

  function signIn(res: Response, user: User & { tokenVersion?: number }, status = 200) {
    const token = jwt.sign({ version: user.tokenVersion ?? 0 }, secret, { subject: String(user.id), expiresIn: '8h', algorithm: 'HS256' });
    res.set('Cache-Control', 'no-store').status(status).json({
      token, user: { id: user.id, name: user.name, email: user.email, role: user.role },
    });
  }

  app.post(['/api/auth/register', '/api/auth/signup'], async (req, res) => {
    const { name, email, password } = parse(signup, req.body);
    const passwordHash = await bcrypt.hash(password, 10);
    const user = db.prepare(`
      INSERT INTO users (name, email, passwordHash) VALUES (?,?,?)
      ON CONFLICT(email) DO NOTHING RETURNING id, name, email, role
    `).get(name, email, passwordHash);
    if (!user) throw new HttpError(409, 'Такой email уже зарегистрирован');
    log('account.registered', { userId: user.id });
    signIn(res, userRow.parse(user), 201);
  });

  app.post('/api/auth/login', async (req, res) => {
    const { email, password } = parse(credentials, req.body);
    const user = loginRow.optional().parse(db.prepare('SELECT * FROM users WHERE email = ?').get(email));
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      log('account.login_failed', {});
      throw new HttpError(401, 'Неверный email или пароль');
    }
    if (user.blocked) throw new HttpError(403, 'Аккаунт заблокирован');
    log('account.logged_in', { userId: user.id });
    signIn(res, user);
  });

  const api = express.Router();
  app.use('/api', api);
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const raw = req.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    if (!raw) throw new HttpError(401, 'Войдите в аккаунт');
    let version;
    try {
      const { sub, version: tokenVersion } = z.object({ sub: z.string(), version: z.number().int().default(0) })
        .parse(jwt.verify(raw, secret, { algorithms: ['HS256'] }));
      res.locals.userId = idSchema.parse(sub);
      version = tokenVersion;
    } catch {
      throw new HttpError(401, 'Сессия истекла. Войдите снова');
    }
    const user = sessionRow.optional().parse(findSessionUser.get(res.locals.userId));
    if (!user || user.blocked || user.tokenVersion !== version) throw new HttpError(401, 'Сессия недоступна. Войдите снова');
    const { tokenVersion: _tokenVersion, blocked: _blocked, ...profile } = user;
    res.locals.user = profile;
    next();
  });

  api.get('/auth/me', (_req, res) => res.json(res.locals.user));
  api.patch('/auth/me', (req, res) => {
    const { reminderMinutes } = parse(z.strictObject({
      reminderMinutes: z.union([0, 15, 30, 60, 1440].map((n) => z.literal(n))),
    }), req.body);
    db.prepare('UPDATE users SET reminderMinutes = ? WHERE id = ?').run(reminderMinutes, res.locals.userId);
    res.json({ ...res.locals.user, reminderMinutes });
  });
  api.get('/reminders', (_req, res) => {
    const { id, reminderMinutes } = res.locals.user;
    if (!reminderMinutes) return res.json([]);
    const now = Date.now();
    const rows = db.prepare(`
      SELECT r.id, r.title, r.groupId, g.name AS groupName, r.place, r.date
      FROM meetings r JOIN memberships m ON r.groupId = m.groupId
      JOIN groups g ON r.groupId = g.id
      WHERE m.userId = ? AND r.done = 0 AND r.date > ? AND r.date <= ?
      ORDER BY r.date, r.id
    `).all(id, new Date(now).toISOString(), new Date(now + reminderMinutes * 60000).toISOString());
    res.json(rows);
  });
  api.use('/admin', (_req, res, next) => {
    if (res.locals.user.role !== 'admin') throw new HttpError(403, 'Требуются права администратора');
    next();
  });
  api.get('/admin/users', (req, res) => {
    const { limit, offset } = parse(querySchema.pick({ limit: true, offset: true }), req.query, 400);
    const total = db.prepare('SELECT COUNT(*) AS count FROM users').get()!.count;
    const items = db.prepare(`SELECT ${publicUser} FROM users ORDER BY id LIMIT ? OFFSET ?`).all(limit, offset);
    res.json({ items: items.map((item) => ({ ...item, blocked: Boolean(item.blocked) })), total });
  });
  api.patch('/admin/users/:id', (req, res) => {
    const id = parse(idSchema, req.params.id, 400);
    const { blocked } = parse(z.strictObject({ blocked: z.boolean() }), req.body, 400);
    const target = findUser.get(id);
    if (!target) throw notFound();
    if (target.role === 'admin') throw new HttpError(403, 'Администратора нельзя заблокировать');
    if (Boolean(target.blocked) !== blocked) {
      db.prepare('UPDATE users SET blocked = ?, tokenVersion = tokenVersion + ? WHERE id = ?')
        .run(Number(blocked), Number(blocked), id);
    }
    log(blocked ? 'account.blocked' : 'account.unblocked', { userId: id, actorId: res.locals.userId });
    res.json({ ...target, blocked });
  });

  function membership(userId: number, groupId: number) {
    const member = db.prepare('SELECT role FROM memberships WHERE userId = ? AND groupId = ?').get(userId, groupId);
    if (!member) throw notFound();
    return member.role;
  }

  const groupSelect = `
    SELECT g.*, mine.role,
      (SELECT COUNT(*) FROM memberships WHERE groupId = g.id) AS memberCount,
      (SELECT COUNT(*) FROM topics WHERE groupId = g.id) AS topicCount,
      (SELECT COUNT(*) FROM topics WHERE groupId = g.id AND done = 1) AS completedTopics
    FROM groups g JOIN memberships mine ON mine.groupId = g.id WHERE mine.userId = ?
  `;
  const group = (userId: number, id: number) => db.prepare(groupSelect + ' AND g.id = ?').get(userId, id);

  api.get('/groups', (_req, res) => {
    res.json(db.prepare(groupSelect + ' ORDER BY g.id DESC').all(res.locals.userId));
  });
  api.post('/groups', (req, res) => {
    const { name, description } = parse(groupSchema, req.body);
    const userId = res.locals.userId;
    db.exec('BEGIN');
    let id;
    try {
      const code = randomBytes(6).toString('hex');
      const inserted = db.prepare('INSERT INTO groups (name, description, code) VALUES (?, ?, ?) RETURNING id').get(name, description, code)!;
      id = idSchema.parse(inserted.id);
      db.prepare("INSERT INTO memberships (groupId, userId, role) VALUES (?, ?, 'owner')").run(id, userId);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    res.status(201).json(group(userId, id));
    log('group.created', { userId, groupId: id });
  });
  api.post('/groups/join', (req, res) => {
    const { code } = parse(joinSchema, req.body);
    const candidate = db.prepare('SELECT id FROM groups WHERE code = ?').get(code.toLowerCase());
    if (!candidate) throw new HttpError(404, 'Группа с таким кодом не найдена');
    db.prepare("INSERT INTO memberships (groupId, userId, role) VALUES (?, ?, 'member') ON CONFLICT DO NOTHING")
      .run(candidate.id, res.locals.userId);
    res.json(group(res.locals.userId, idSchema.parse(candidate.id)));
  });
  api.get('/groups/:id', (req, res) => {
    const result = group(res.locals.userId, parse(idSchema, req.params.id, 400));
    if (!result) throw notFound();
    res.json(result);
  });

  api.get('/meetings/calendar.ics', (req, res) => {
    const groupId = parse(idSchema, req.query.groupId, 400);
    membership(res.locals.userId, groupId);
    const rows = db.prepare('SELECT * FROM meetings WHERE groupId = ? ORDER BY date').all(groupId);
    const meetingRow = schemas.meetings.extend({ id: idSchema, groupId: idSchema, done: z.coerce.boolean() });
    const meetings = meetingRow.array().parse(rows);
    res.type('text/calendar').attachment('study-meetings.ics').send(calendar(meetings, res.locals.user.reminderMinutes));
  });

  for (const [table, schema] of Object.entries(schemas)) {
    const base = '/' + table;
    const path = base + '/:id';
    const order = table === 'meetings' ? 'r.date, r.id' : 'r.id DESC';
    const get = (id: number, userId: number) => {
      const row = db.prepare(`
        SELECT r.* FROM ${table} r JOIN memberships m ON m.groupId = r.groupId
        WHERE r.id = ? AND m.userId = ?
      `).get(id, userId);
      if (!row) throw notFound();
      return publicRow(row);
    };
    const values = (data: Fields, groupId: number): SQLInputValue[] => {
      if (typeof data.topicId === 'number' && !db.prepare('SELECT 1 FROM topics WHERE id = ? AND groupId = ?').get(data.topicId, groupId)) {
        throw new HttpError(422, 'Выберите тему из этой группы');
      }
      if (typeof data.date === 'string') data.date = new Date(data.date).toISOString();
      return Object.values(data).map((value) => typeof value === 'boolean' ? Number(value) : value ?? null);
    };
    api.get(base, (req, res) => {
      const { groupId, q, limit, offset, upcoming } = parse(querySchema, req.query, 400);
      if (groupId) membership(res.locals.userId, groupId);
      const search = q.toLocaleLowerCase('ru');
      const futureOnly = table === 'meetings' && upcoming === 'true';
      const dateFilter = futureOnly ? ' AND r.done = 0 AND r.date >= ?' : '';
      const params: SQLInputValue[] = [res.locals.userId, groupId ?? null, groupId ?? null];
      if (futureOnly) params.push(new Date().toISOString());
      const matches = db.prepare(`
        SELECT r.* FROM ${table} r JOIN memberships m ON m.groupId = r.groupId
        WHERE m.userId = ? AND (? IS NULL OR r.groupId = ?)${dateFilter} ORDER BY ${order}
      `).all(...params)
        .filter((row) => String(row.title).toLocaleLowerCase('ru').includes(search));
      res.json({ items: matches.slice(offset, offset + limit).map(publicRow), total: matches.length });
    });
    api.get(path, (req, res) => res.json(get(parse(idSchema, req.params.id, 400), res.locals.userId)));
    api.post(base, (req, res) => {
      const createSchema = schema.extend({ groupId: z.number().int().positive() });
      const { groupId, ...data } = parse<Fields & { groupId: number }>(createSchema, req.body);
      membership(res.locals.userId, groupId);
      const params = values(data, groupId);
      const fields = Object.keys(data).join(', ');
      const placeholders = params.map(() => '?').join(', ');
      const row = db.prepare(`INSERT INTO ${table} (groupId, ${fields}) VALUES (?, ${placeholders}) RETURNING *`)
        .get(groupId, ...params)!;
      res.status(201).location('/api' + base + '/' + row.id).json(publicRow(row));
    });
    function update(req: Request, res: Response, partial: boolean) {
      const id = parse(idSchema, req.params.id, 400);
      const old = get(id, res.locals.userId);
      const data: Fields = parse(partial ? schema.partial() : schema, req.body);
      if (partial) {
        for (const field of Object.keys(data)) {
          if (!Object.hasOwn(req.body, field)) delete data[field];
        }
      }
      if (!Object.keys(data).length) throw new HttpError(422, 'Передайте хотя бы одно поле');
      const params = values(data, old.groupId);
      const setters = Object.keys(data).map((field) => field + ' = ?').join(', ');
      const row = db.prepare(`UPDATE ${table} SET ${setters} WHERE id = ? RETURNING *`).get(...params, id)!;
      res.json(publicRow(row));
    }
    api.put(path, (req, res) => update(req, res, false));
    api.patch(path, (req, res) => update(req, res, true));
    api.delete(path, (req, res) => {
      const item = get(parse(idSchema, req.params.id, 400), res.locals.userId);
      db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(item.id);
      res.status(204).end();
    });
  }

  api.use((_req, _res, next) => next(notFound()));
  if (publicDir) {
    app.use(express.static(publicDir));
    app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: publicDir }));
  }
  app.use((_req, _res, next) => next(notFound()));
  app.use((error: Error & { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
    const status = error instanceof HttpError ? error.status : error.status === 413 ? 413 : error.type === 'entity.parse.failed' ? 400 : 500;
    if (status === 500) console.error(error);
    const errors: Record<number, string> = { 400: error instanceof HttpError ? error.message : 'Некорректный JSON', 413: 'Запрос слишком большой', 500: 'Ошибка сервера' };
    const message = errors[status] ?? error.message;
    res.status(status).json({ message });
  });
  return app;
}
