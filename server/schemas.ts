import { z } from 'zod';

z.config(z.locales.ru());

const id = z.number().int().positive();
const title = z.string().trim().min(1).max(120);
const description = z.string().trim().max(1000);
const topicId = id.nullable().default(null);
const done = z.boolean().default(false);
const date = z.iso.datetime({ offset: true });

export const credentials = z.strictObject({
  email: z.email().max(120).transform((email) => email.toLowerCase()),
  password: z.string().min(8).refine((value) => Buffer.byteLength(value) <= 72, 'Пароль слишком длинный'),
});
export const signup = credentials.extend({ name: title });
export const groupSchema = z.strictObject({ name: title, description: description.default('') });
export const joinSchema = z.strictObject({ code: z.string().trim().regex(/^[a-f0-9]{12}$/i) });
export const schemas = {
  topics: z.strictObject({ title, done }),
  meetings: z.strictObject({
    title, topicId, date, place: title, durationMin: z.number().int().min(15).max(480).default(60),
    description: description.default(''), done,
  }),
  materials: z.strictObject({
    title, topicId, url: z.url({ protocol: /^https?$/ }).max(2048),
  }),
  tasks: z.strictObject({ title, topicId, due: z.union([z.iso.date(), z.literal('')]).default(''), done }),
};
