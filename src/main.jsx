import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { request } from './api.js';
import { Groups, GroupLayout, GroupOverview } from './groups.jsx';
import { ResourceList, MeetingDetail, MeetingEditor } from './resources.jsx';
import { AdminPage, ProfilePage, useProfile, ReminderBanner } from './account.jsx';
import './styles.css';

const Session = createContext(null);
const STORAGE_KEY = 'study-groups.session.v1';

function storedSession() {
  try {
    const candidate = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return typeof candidate?.token === 'string' && candidate.user?.name ? candidate : null;
  } catch {
    return null;
  }
}

function SessionProvider({ children }) {
  const [session, setSession] = useState(storedSession);
  const queries = useQueryClient();
  const update = useCallback((next) => {
    if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else localStorage.removeItem(STORAGE_KEY);
    queries.clear();
    setSession(next);
  }, [queries]);
  const api = useCallback(async (path, options) => {
    try {
      return await request(path, { ...options, token: session?.token });
    } catch (error) {
      if (session && error.status === 401 && storedSession()?.token === session.token) update(null);
      throw error;
    }
  }, [session, update]);
  const value = useMemo(() => ({ session, update, api }), [session, update, api]);
  return <Session.Provider value={value}>{children}</Session.Provider>;
}

export function useSession() {
  return useContext(Session);
}

function AuthPage() {
  const { session, update } = useSession();
  const [signup, setSignup] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (session) return <Navigate to="/groups" replace />;
  async function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      update(await request('/auth/' + (signup ? 'register' : 'login'), { method: 'POST', body }));
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }
  return <main className="auth-page">
    <div className="auth-intro">
      <a className="brand" href="/"><span className="brand-mark" aria-hidden="true">С</span> Соберёмся и решим</a>
      <h1>Готовимся вместе.<br />Сдаём уверенно.</h1>
      <p>Планируйте встречи, распределяйте задачи и собирайте материалы в вашей учебной группе.</p>
    </div>
    <form className="panel auth-form" onSubmit={submit}>
      <h2>{signup ? 'Создать аккаунт' : 'Вход в аккаунт'}</h2>
      {signup && <label>Имя<input name="name" autoComplete="name" required maxLength={120} /></label>}
      <label>Email<input name="email" type="email" autoComplete="email" required maxLength={120} /></label>
      <label>Пароль<input name="password" type="password" autoComplete={signup ? 'new-password' : 'current-password'} required minLength={8} placeholder={signup ? 'От 8 символов' : undefined} /></label>
      {error && <p role="alert" className="error">{error}</p>}
      <button className="primary" disabled={busy}>{signup ? 'Зарегистрироваться' : 'Войти'}</button>
      <button type="button" className="link-button" disabled={busy} onClick={() => { setError(''); setSignup(!signup); }}>
        {signup ? 'Уже есть аккаунт? Войти' : 'Нет аккаунта? Зарегистрироваться'}
      </button>
    </form>
  </main>;
}

function Protected() {
  const { session, update } = useSession();
  const profile = useProfile();
  if (!session) return <Navigate to="/login" replace />;
  return <>
    <header className="top"><div className="shell top-inner">
      <Link to="/groups" className="brand"><span className="brand-mark" aria-hidden="true">С</span> Соберёмся и решим</Link>
      <nav className="account" aria-label="Аккаунт">
        <Link to="/profile">Профиль</Link>
        {profile.data?.role === 'admin' && <Link to="/admin">Администрирование</Link>}
        <button onClick={() => update(null)}>Выйти</button>
      </nav>
    </div></header>
    <main className="shell main"><ReminderBanner /><Outlet /></main>
  </>;
}

function NotFound() {
  return <section className="panel"><h1>Страница не найдена</h1><Link to="/groups">К моим группам</Link></section>;
}

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

createRoot(document.getElementById('root')).render(
  <QueryClientProvider client={client}><SessionProvider><BrowserRouter><Routes>
    <Route path="/login" element={<AuthPage />} />
    <Route element={<Protected />}>
      <Route index element={<Navigate to="/groups" replace />} />
      <Route path="/groups" element={<Groups />} />
      <Route path="/profile" element={<ProfilePage />} />
      <Route path="/admin" element={<AdminPage />} />
      <Route path="/groups/:groupId" element={<GroupLayout />}>
        <Route index element={<GroupOverview />} />
        {['topics', 'meetings', 'materials', 'tasks'].map((name) =>
          <Route key={name} path={name} element={<ResourceList key={name} resource={name} />} />)}
        <Route path="meetings/new" element={<MeetingEditor />} />
        <Route path="meetings/:id" element={<MeetingDetail />} />
        <Route path="meetings/:id/edit" element={<MeetingEditor />} />
        <Route path="chat" element={<div className="panel"><h2>Чат группы</h2><p>Чат пока недоступен. Встречи, материалы и задачи уже можно вести в разделах группы.</p></div>} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Route>
  </Routes></BrowserRouter></SessionProvider></QueryClientProvider>,
);
