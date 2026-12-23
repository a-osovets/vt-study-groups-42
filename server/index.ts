import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createApp } from './app.ts';
import { openDatabase } from './db.ts';

const filename = resolve(process.env.DATABASE_PATH || 'data/study-groups.db');
mkdirSync(dirname(filename), { recursive: true });

function getSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  const keyPath = filename + '.key';
  try {
    writeFileSync(keyPath, randomBytes(48).toString('hex'), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
  }
  return readFileSync(keyPath, 'utf8');
}

const secret = getSecret();
if (secret.length < 32) throw new Error('JWT_SECRET должен содержать не менее 32 символов');
const db = openDatabase(filename);
const port = Number(process.env.PORT || 3010);
const host = process.env.HOST || '127.0.0.1';
const publicDir = existsSync('dist/index.html') ? resolve('dist') : undefined;
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? 'http://127.0.0.1:5180,http://localhost:5180')
  .split(',').map((origin) => origin.trim()).filter(Boolean);
const logger = (entry: object) => console.log(JSON.stringify(entry));
const server = createApp({ db, secret, publicDir, allowedOrigins, logger }).listen(port, host, () => {
  console.log(`Study Groups: http://${host}:${port}`);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => db.close()));
}
