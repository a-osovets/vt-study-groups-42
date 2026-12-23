import type { z } from 'zod';
import type { schemas, groupSchema } from './schemas.ts';

export interface User {
  id: number;
  name: string;
  email: string;
  role: 'user' | 'admin';
}
export type Session = { user: User; token: string };
export type Profile = User & { reminderMinutes: number };
export type AdminUser = User & { blocked: boolean };
export type StudyGroup = z.output<typeof groupSchema> & {
  id: number;
  code: string;
  role: 'owner' | 'member';
  memberCount: number;
  topicCount: number;
  completedTopics: number;
};
export type Page<T> = { items: T[]; total: number };
export type Resource = keyof typeof schemas;
export type ResourceMap = {
  [K in Resource]: z.output<(typeof schemas)[K]> & { id: number; groupId: number };
};
export type Topic = ResourceMap['topics'];
export type Meeting = ResourceMap['meetings'];
export type Task = ResourceMap['tasks'];
export type Material = ResourceMap['materials'];
export type Item = ResourceMap[Resource];
export type Reminder = Pick<Meeting, 'id' | 'title' | 'groupId' | 'date' | 'place'> & { groupName: string };
