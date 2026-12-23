import type { StudyGroup, Meeting, Page } from '../server/models.ts';
import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from './main.tsx';
import { formatDate, QueryStatus } from './ui.tsx';

type Mode = 'join' | 'create';

export const tabs = [
  ['', 'Обзор'], ['meetings', 'Встречи'], ['tasks', 'Задачи'], ['topics', 'Темы'],
  ['materials', 'Материалы'], ['chat', 'Чат'],
];

export function Groups() {
  const { api } = useSession();
  const cache = useQueryClient();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode | ''>('');
  const groups = useQuery({ queryKey: ['groups'], queryFn: ({ signal }) => api<StudyGroup[]>('/groups', { signal }) });
  const save = useMutation({
    mutationFn: ({ mode, body }: { mode: Mode; body: Record<string, FormDataEntryValue> }) => api<StudyGroup>(mode === 'join' ? '/groups/join' : '/groups', { method: 'POST', body }),
    onSuccess: (group) => {
      cache.invalidateQueries({ queryKey: ['groups'] });
      cache.invalidateQueries({ queryKey: ["reminders"] });
      navigate('/groups/' + group.id);
    },
  });
  function changeMode(next: Mode) {
    save.reset();
    setMode(next === mode ? '' : next);
  }
  return <>
    <div className="hero">
      <div><h1>Мои учебные группы</h1><p>Подготовка, встречи и материалы команды.</p></div>
      <div className="actions">
        <button onClick={() => changeMode('join')} disabled={save.isPending}>Вступить по коду</button>
        <button className="primary" onClick={() => changeMode('create')} disabled={save.isPending}>Создать группу</button>
      </div>
    </div>
    {mode && <form key={mode} className="panel form stack" onSubmit={(event) => {
      event.preventDefault();
      save.mutate({ mode, body: Object.fromEntries(new FormData(event.currentTarget)) });
    }}>
      <h2>{mode === 'join' ? 'Вступить в группу' : 'Новая группа'}</h2>
      {mode === 'join'
        ? <label>Код приглашения<input name="code" required pattern="[a-fA-F0-9]{12}" placeholder="12 символов" /></label>
        : <><label>Название<input name="name" required maxLength={120} placeholder="Например, Веб-технологии" /></label><label>Описание<textarea name="description" rows={3} maxLength={1000} /></label></>}
      {save.isError && <p role="alert" className="error">{save.error.message}</p>}
      <button className="primary" disabled={save.isPending}>{mode === 'join' ? 'Вступить' : 'Сохранить группу'}</button>
    </form>}
    <QueryStatus query={groups} />
    {groups.data?.length === 0 && <p className="panel">Групп пока нет. Создайте свою или вступите по коду приглашения.</p>}
    <div className="grid">
      {groups.data?.map((group) => <Link className="panel group-card" key={group.id} to={'/groups/' + group.id}>
        <span className="tag">{group.role === 'owner' ? 'Организатор' : 'Участник'}</span>
        <h2>{group.name}</h2><p>{group.description}</p><span>Участники · {group.memberCount}</span>
      </Link>)}
    </div>
  </>;
}

export function GroupLayout() {
  const { groupId } = useParams();
  const { api } = useSession();
  const query = useQuery({ queryKey: ['group', groupId], queryFn: ({ signal }) => api<StudyGroup>('/groups/' + groupId, { signal }) });
  if (!query.isSuccess) return <><Link to="/groups">← Мои группы</Link><QueryStatus query={query} /></>;
  const group = query.data;
  const root = '/groups/' + group.id;
  return <>
    <Link className="back" to="/groups">← Мои группы</Link>
    <div className="hero">
      <div><h1>{group.name}</h1>{group.description && <p>{group.description}</p>}</div>
      <span className="tag">Участники · {group.memberCount}</span>
    </div>
    <nav className="tabs" aria-label="Разделы группы">
      {tabs.map(([path, label]) => <NavLink key={path} to={path ? root + '/' + path : root} end={!path}>{label}</NavLink>)}
    </nav>
    <Outlet context={group} />
  </>;
}

export function GroupOverview() {
  const group = useOutletContext<StudyGroup>();
  const { api } = useSession();
  const meetings = useQuery({
    queryKey: ['resource', 'meetings', group.id, '', 0, 'upcoming'],
    queryFn: ({ signal }) => api<Page<Meeting>>('/meetings?groupId=' + group.id + '&limit=5&upcoming=true', { signal }),
  });
  const progress = group.topicCount ? Math.round(group.completedTopics / group.topicCount * 100) : 0;
  return <div className="grid">
    <section className="panel"><h2>Прогресс по темам</h2><p>{group.completedTopics} из {group.topicCount} изучено</p><progress value={progress} max={100} aria-label="Прогресс по темам" /><p>{progress}%</p><Link to="topics">Открыть темы</Link></section>
    <section className="panel"><h2>Код приглашения</h2><p>Передайте код одногруппнику. Его нужно ввести на странице «Мои учебные группы».</p><code className="invite">{group.code}</code></section>
    <section className="panel"><h2>Ближайшие встречи</h2><QueryStatus query={meetings} />
      {meetings.data?.items.length === 0 && <p>Предстоящих встреч нет.</p>}
      {meetings.data?.items.map((item) => <p key={item.id}><Link to={'meetings/' + item.id}>{item.title}</Link><br /><small>{formatDate(item.date)}</small></p>)}
      <Link to="meetings">Открыть план встреч</Link>
    </section>
  </div>;
}
