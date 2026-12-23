import type { Page, Resource, ResourceMap } from '../server/models.ts';

export interface RequestOptions {
  token?: string;
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  raw?: boolean;
}

export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export type Api = <T>(path: string, options?: RequestOptions) => Promise<T>;

export async function request<T>(path: string, { token, method = 'GET', body, raw = false, signal }: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api' + path, { method, headers, body: JSON.stringify(body), signal });
  if (!response.ok) {
    const data: unknown = await response.json().catch(() => null);
    const message = data && typeof data === 'object' && 'message' in data && typeof data.message === 'string'
      ? data.message : 'Ошибка HTTP ' + response.status;
    throw new ApiError(message, response.status);
  }
  const value: unknown = response.status === 204 ? null : raw ? await response.blob() : await response.json();
  return value as T;
}

export async function listAll<K extends Resource>(api: Api, resource: K, groupId: number, options?: RequestOptions) {
  const items: ResourceMap[K][] = [];
  for (;;) {
    const page = await api<Page<ResourceMap[K]>>(`/${resource}?groupId=${groupId}&limit=100&offset=${items.length}`, options);
    items.push(...page.items);
    if (!page.items.length || items.length >= page.total) return items;
  }
}
