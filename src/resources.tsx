import type { Resource, Item, Topic, Meeting, Material, Task, StudyGroup, Page } from '../server/models.ts';
import React, { useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { listAll } from './api.ts';
import { useSession } from './main.tsx';
import { formatDate, localInputDate, QueryStatus } from './ui.tsx';

type FormFields = Omit<Meeting, 'id'> & Pick<Task, 'due'> & Pick<Material, 'url'>;

type Change = {
  resource: Resource;
  item?: Item | null;
  method: 'PATCH' | 'POST' | 'DELETE';
  body?: Partial<FormFields>;
};

interface FormProps {
  resource: Resource;
  item?: Item | null;
  topics: Topic[];
  save: ReturnType<typeof useSave>;
  groupId: number;
  onSaved: (item: Item) => void;
  onCancel: () => void;
}

const config = {
  meetings: { title: 'План встреч', add: 'Запланировать встречу', empty: 'Встреч пока нет.' },
  tasks: { title: 'Задачи', add: 'Добавить задачу', empty: 'Задач пока нет.' },
  topics: { title: 'Темы подготовки', add: 'Добавить тему', empty: 'Тем пока нет.' },
  materials: { title: 'Материалы', add: 'Добавить материал', empty: 'Материалов пока нет.' },
};
const pageSize = 10;

function useTopicOptions(groupId: number, enabled = true) {
  const { api } = useSession();
  return useQuery({
    queryKey: ['topics-options', groupId],
    queryFn: ({ signal }) => listAll(api, 'topics', groupId, { signal }),
    enabled,
  });
}

function useSave(groupId: number) {
  const { api } = useSession();
  const cache = useQueryClient();
  return useMutation({
    mutationFn: ({ resource, item, method, body }: Change) => api<Item | null>('/' + resource + (item ? '/' + item.id : ''), { method, body }),
    onSuccess: (_data, { resource }) => {
      cache.invalidateQueries({ queryKey: ['resource', resource, groupId] });
      if (resource === "meetings") cache.invalidateQueries({ queryKey: ["reminders"] });
      if (resource === 'topics') {
        cache.invalidateQueries({ queryKey: ['topics-options', groupId] });
        cache.invalidateQueries({ queryKey: ['group', String(groupId)] });
        cache.invalidateQueries({ queryKey: ['groups'] });
        for (const name of ['meetings', 'tasks', 'materials']) cache.invalidateQueries({ queryKey: ['resource', name, groupId] });
      }
    },
  });
}

function TopicField({ topics, initial }: { topics: Topic[]; initial?: number | null }) {
  return <label>Тема<select name="topicId" defaultValue={initial ?? ''}>
    <option value="">Без отдельной темы</option>
    {topics.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
  </select></label>;
}

function ItemForm({ resource, item, topics, save, groupId, onSaved, onCancel }: FormProps) {
  const meeting = item && 'date' in item ? item : undefined;
  function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const form = Object.fromEntries(Array.from(data, ([key, value]) => [key, String(value)] as const));
    const body: Change['body'] = { title: form.title };
    if ('topicId' in form) body.topicId = form.topicId ? Number(form.topicId) : null;
    if (resource === 'meetings') {
      body.date = new Date(form.date).toISOString();
      body.place = form.place;
      body.description = form.description;
      body.durationMin = Number(form.durationMin);
    }
    if (resource === 'materials') body.url = form.url;
    if (resource === 'tasks') body.due = form.due;
    if (!item) body.groupId = groupId;
    save.mutate({ resource, item, method: item ? 'PATCH' : 'POST', body }, { onSuccess: result => { if (result) onSaved(result); } });
  }
  return <form className="panel form stack" onSubmit={submit}>
    <label>Название<input name="title" defaultValue={item?.title} maxLength={120} required /></label>
    {resource !== 'topics' && <TopicField topics={topics} initial={item && 'topicId' in item ? item.topicId : null} />}
    {resource === 'meetings' && <>
      <label>Дата и время<input name="date" type="datetime-local" defaultValue={localInputDate(meeting?.date)} required /></label>
      <label>Место или ссылка<input name="place" defaultValue={meeting?.place} maxLength={120} required /></label>
      <label>Длительность, мин<input name="durationMin" type="number" defaultValue={meeting?.durationMin ?? 60} min={15} max={480} required /></label>
      <label>Описание<textarea name="description" rows={3} defaultValue={meeting?.description} maxLength={1000} /></label>
    </>}
    {resource === 'materials' && <label>Ссылка на материал<input name="url" type="url" defaultValue={item && 'url' in item ? item.url : ''} placeholder="https://…" required maxLength={2048} /></label>}
    {resource === 'tasks' && <label>Срок<input name="due" type="date" defaultValue={item && 'due' in item ? item.due : ''} /></label>}
    {save.isError && <p className="error" role="alert">{save.error.message}</p>}
    <div className="actions"><button className="primary" disabled={save.isPending}>Сохранить</button>
      <button type="button" disabled={save.isPending} onClick={onCancel}>Отмена</button>
    </div>
  </form>;
}

export function ResourceList({ resource }: { resource: Resource }) {
  const group = useOutletContext<StudyGroup>();
  const { api } = useSession();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<Item | 'new' | null>(null);
  const [message, setMessage] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const save = useSave(group.id);
  const isMeeting = resource === 'meetings';
  const topics = useTopicOptions(group.id, resource !== 'topics');
  const query = useQuery({
    queryKey: ['resource', resource, group.id, search, page],
    queryFn: ({ signal }) => api<Page<Item>>(`/${resource}?groupId=${group.id}&q=${encodeURIComponent(search)}&limit=${pageSize}&offset=${page * pageSize}`, { signal }),
  });
  const section = config[resource];
  const root = '/groups/' + group.id + '/' + resource;
  const items = query.data?.items;
  const pageCount = Math.max(1, Math.ceil((query.data?.total ?? 0) / pageSize));

  function edit(item: Item | 'new' | null) {
    save.reset();
    setEditing(item);
  }
  function change(item: Item, method: 'DELETE' | 'PATCH', body?: { done: boolean }) {
    if (method === 'DELETE' && !window.confirm('Удалить «' + item.title + '»?')) return;
    setMessage('');
    save.mutate({ resource, item, method, body }, { onSuccess: () => {
      if (method === 'DELETE' && items?.length === 1 && page > 0) setPage(page - 1);
      setMessage(method === 'DELETE' ? 'Запись удалена' : 'Статус обновлён');
    } });
  }
  async function download() {
    setDownloadError('');
    try {
      const file = await api<Blob>('/meetings/calendar.ics?groupId=' + group.id, { raw: true });
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'study-meetings.ics';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : 'Не удалось скачать календарь');
    }
  }
  return <>
    <div className="section-head"><h2>{section.title}</h2><div className="actions">
      {isMeeting
        ? <><button onClick={download}>Скачать календарь</button><Link className="button primary" to="new">{section.add}</Link></>
        : <button className="primary" disabled={save.isPending} onClick={() => edit('new')}>{section.add}</button>}
    </div></div>
    {downloadError && <p className="error" role="alert">{downloadError}</p>}
    {message && <p className="notice" role="status">{message}</p>}
    {save.isError && !editing && <p className="error" role="alert">{save.error.message}</p>}
    {editing && <>
      {resource !== 'topics' && <QueryStatus query={topics} />}
      {(resource === 'topics' || topics.isSuccess) && <ItemForm key={editing === 'new' ? 'new' : editing.id} resource={resource} item={editing === 'new' ? null : editing} groupId={group.id} topics={topics.data ?? []} save={save}
        onCancel={() => edit(null)} onSaved={() => { edit(null); setPage(0); setSearch(''); setMessage('Запись сохранена'); }} />}
    </>}
    <label className="search">Поиск<input type="search" value={search} maxLength={120} onChange={(event) => { setSearch(event.target.value); setPage(0); }} /></label>
    <QueryStatus query={query} />
    {items?.length === 0 && <p className="panel">{search ? 'Ничего не найдено.' : section.empty}</p>}
    {items && items.length > 0 && <ul className="records">
      {items.map((item) => {
        const topic = topics.data?.find(({ id }) => 'topicId' in item && id === item.topicId)?.title;
        return <li className="panel record" key={item.id}>
          <div className="record-content">
            {isMeeting
              ? <Link className="record-title" to={root + '/' + item.id}>{item.title}</Link>
              : <h3>{item.title}</h3>}
            {isMeeting && 'date' in item && <p>{formatDate(item.date)} · {item.place}{item.done ? ' · Проведена' : ''}</p>}
            {resource === 'materials' && 'url' in item && <p><a href={item.url} target="_blank" rel="noreferrer">Открыть материал ↗</a></p>}
            {resource === 'tasks' && 'due' in item && item.due && <p>Срок · {item.due.split('-').reverse().join('.')}</p>}
            {topic && <span className="tag">{topic}</span>}
          </div>
          {!isMeeting && <div className="actions">
            {'done' in item && <label className="check"><input type="checkbox" checked={item.done} disabled={save.isPending} onChange={() => change(item, 'PATCH', { done: !item.done })} />{resource === 'topics' ? 'Изучена' : 'Выполнена'}</label>}
            <button disabled={save.isPending} onClick={() => edit(item)}>Изменить</button>
            <button className="danger" disabled={save.isPending} onClick={() => { edit(null); change(item, 'DELETE'); }}>Удалить</button>
          </div>}
        </li>;
      })}
    </ul>}
    {(pageCount > 1 || page > 0) && <div className="actions pagination">
      <button disabled={page === 0} onClick={() => setPage(page - 1)}>Назад</button>
      <span>{page + 1} / {pageCount}</span>
      <button disabled={page + 1 >= pageCount} onClick={() => setPage(page + 1)}>Далее</button>
    </div>}
  </>;
}

function useMeeting(groupId: number, id?: string) {
  const { api } = useSession();
  return useQuery({
    queryKey: ['resource', 'meetings', groupId, 'detail', id],
    queryFn: async ({ signal }) => {
      const item = await api<Meeting>('/meetings/' + id, { signal });
      if (item.groupId !== groupId) throw new Error('Встреча не найдена в этой группе');
      return item;
    },
    enabled: Boolean(id),
  });
}

export function MeetingDetail() {
  const group = useOutletContext<StudyGroup>();
  const { id } = useParams();
  const navigate = useNavigate();
  const query = useMeeting(group.id, id);
  const topics = useTopicOptions(group.id);
  const save = useSave(group.id);
  const root = '/groups/' + group.id + '/meetings';
  const item = query.data;
  return <><Link className="back" to={root}>← К плану встреч</Link><QueryStatus query={query} />
    {item && <section className="panel stack">
      <h2>{item.title}</h2>
      <p>{formatDate(item.date)} · {item.durationMin} мин · {item.place}</p>
      <p>{topics.data?.find(({ id }) => 'topicId' in item && id === item.topicId)?.title}</p>
      {item.description && <p className="description">{item.description}</p>}
      <span className="tag">{item.done ? 'Проведена' : 'Запланирована'}</span>
      {save.isError && <p className="error" role="alert">{save.error.message}</p>}
      <div className="actions">
        <Link className="button" to="edit" relative="path">Редактировать</Link>
        <button disabled={save.isPending} onClick={() => save.mutate({ resource: 'meetings', item, method: 'PATCH', body: { done: !item.done } })}>{item.done ? 'Вернуть в план' : 'Отметить проведённой'}</button>
        <button className="danger" disabled={save.isPending} onClick={() => {
          if (window.confirm('Удалить встречу?')) save.mutate({ resource: 'meetings', item, method: 'DELETE' }, { onSuccess: () => navigate(root) });
        }}>Удалить</button>
      </div>
    </section>}
  </>;
}

export function MeetingEditor() {
  const group = useOutletContext<StudyGroup>();
  const { id } = useParams();
  const navigate = useNavigate();
  const query = useMeeting(group.id, id);
  const topics = useTopicOptions(group.id);
  const save = useSave(group.id);
  const root = '/groups/' + group.id + '/meetings';
  return <>
    <Link className="back" to={root}>← К плану встреч</Link>
    <h2>{id ? 'Редактировать встречу' : 'Новая встреча'}</h2>
    {id && <QueryStatus query={query} />}<QueryStatus query={topics} />
    {(!id || query.isSuccess) && topics.isSuccess && <ItemForm resource="meetings" item={query.data} groupId={group.id} topics={topics.data} save={save}
      onCancel={() => navigate(id ? root + '/' + id : root)}
      onSaved={(item) => navigate(root + '/' + item.id)} />}
  </>;
}
