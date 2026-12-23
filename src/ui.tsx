import type { UseQueryResult } from '@tanstack/react-query';

export function QueryStatus({ query }: { query: UseQueryResult<unknown, Error> }) {
  if (query.isPending) return <p role="status" className="panel">Загрузка…</p>;
  if (query.isError) return <div className="panel" role="alert"><p className="error">{query.error.message}</p><button onClick={() => query.refetch()}>Повторить</button></div>;
  return null;
}

export function formatDate(value: string) {
  return new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export function localInputDate(iso?: string) {
  if (!iso) return '';
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
