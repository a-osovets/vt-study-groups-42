import type { Profile, AdminUser, Reminder, Page } from '../server/models.ts';
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from './main.tsx';
import { QueryStatus } from './ui.tsx';

export function useProfile() {
  const { api, session } = useSession();
  return useQuery({
    queryKey: ['profile', session?.user.id],
    queryFn: ({ signal }) => api<Profile>('/auth/me', { signal }),
    enabled: Boolean(session),
  });
}

export function ProfilePage() {
  const profile = useProfile();
  return <section className="panel stack">
    <h1>Профиль</h1>
    <QueryStatus query={profile} />
    {profile.data && <dl className="profile-details">
      <dt>Имя</dt><dd>{profile.data.name}</dd>
      <dt>Email</dt><dd>{profile.data.email}</dd>
      <dt>Роль</dt><dd>{profile.data.role === 'admin' ? 'Администратор' : 'Пользователь'}</dd>
    </dl>}
    {profile.data && <ReminderSettings minutes={profile.data.reminderMinutes} />}
    <Link to="/groups">К моим группам</Link>
  </section>;
}

export function AdminPage() {
  const { api } = useSession();
  const profile = useProfile();
  const cache = useQueryClient();
  const [offset, setOffset] = useState(0);
  const limit = 20;
  const isAdmin = profile.data?.role === 'admin';
  const users = useQuery({
    queryKey: ['admin-users', offset],
    queryFn: ({ signal }) => api<Page<AdminUser>>(`/admin/users?limit=${limit}&offset=${offset}`, { signal }),
    enabled: isAdmin,
  });
  const change = useMutation({
    mutationFn: (user: AdminUser) => api<AdminUser>('/admin/users/' + user.id, { method: 'PATCH', body: { blocked: !user.blocked } }),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['admin-users'] }),
  });
  return <section className="panel">
    <h1>Управление пользователями</h1>
    <QueryStatus query={profile} />
    {profile.isSuccess && !isAdmin && <p role="alert">Требуются права администратора.</p>}
    {isAdmin && <>
      <QueryStatus query={users} />
      {change.isError && <p role="alert" className="error">{change.error.message}</p>}
      {change.isSuccess && <p role="status" className="notice">Статус пользователя обновлён.</p>}
      {users.data && <>
        <ul className="records">
          {users.data.items.map((user) => <li className="record panel" key={user.id}>
            <div className="record-content">
              <h2>{user.name}</h2><p>{user.email}</p>
              <span className="tag">{user.role === 'admin' ? 'Администратор' : user.blocked ? 'Заблокирован' : 'Активен'}</span>
            </div>
            {user.role === 'user' && <button className={user.blocked ? '' : 'danger'}
              aria-label={`${user.blocked ? 'Разблокировать' : 'Заблокировать'} ${user.email}`}
              disabled={change.isPending} onClick={() => change.mutate(user)}>
              {user.blocked ? 'Разблокировать' : 'Заблокировать'}
            </button>}
          </li>)}
        </ul>
        {users.data.total > limit && <div className="actions pagination">
          <button disabled={offset === 0} onClick={() => setOffset(offset - limit)}>Назад</button>
          <button disabled={offset + limit >= users.data.total} onClick={() => setOffset(offset + limit)}>Далее</button>
        </div>}
      </>}
    </>}
  </section>;
}

export function ReminderBanner() {
  const { api, session } = useSession();
  const profile = useProfile();
  const reminders = useQuery({
    queryKey: ['reminders', session?.user.id, profile.data?.reminderMinutes],
    enabled: Boolean(profile.data?.reminderMinutes),
    queryFn: ({ signal }) => api<Reminder[]>('/reminders', { signal }),
    refetchInterval: 30000,
  });
  if (!profile.data?.reminderMinutes || !reminders.data?.length) return null;
  return <aside className="reminder" aria-live="polite">
    <strong>Скоро начнутся встречи</strong>
    {reminders.data.map(item => <p key={item.id}>
      <Link to={'/groups/' + item.groupId + '/meetings/' + item.id}>{item.title}</Link>
      {' · '}{item.groupName}{' · '}{new Date(item.date).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}{' · '}{item.place}
    </p>)}
  </aside>;
}

function ReminderSettings({ minutes }: { minutes: number }) {
  const { api } = useSession();
  const cache = useQueryClient();
  const change = useMutation({
    mutationFn: (reminderMinutes: number) => api<Profile>('/auth/me', { method: 'PATCH', body: { reminderMinutes } }),
    onSuccess: (user) => {
      cache.setQueryData(['profile', user.id], user);
      cache.invalidateQueries({ queryKey: ['reminders'] });
    },
  });
  return <div className="reminder-settings stack">
    <h2>Напоминания о встречах</h2>
    <label>Когда напоминать
      <select value={minutes} onChange={event => change.mutate(Number(event.target.value))} disabled={change.isPending}>
        <option value="0">Отключить</option>
        <option value="15">За 15 минут</option>
        <option value="30">За 30 минут</option>
        <option value="60">За час</option>
        <option value="1440">За сутки</option>
      </select>
    </label>
    <p>Напоминания видны в открытом приложении и входят в новые выгрузки календаря.</p>
    {change.isSuccess && <p role="status" className="notice">Настройка сохранена.</p>}
    {change.isError && <p role="alert" className="error">{change.error.message}</p>}
  </div>;
}
