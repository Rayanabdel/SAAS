import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import Auth from './Auth.jsx';
import Dashboard from './views/Dashboard.jsx';
import Recovery from './views/Recovery.jsx';
import Leads from './views/Leads.jsx';
import FollowUps from './views/FollowUps.jsx';
import Settings from './views/Settings.jsx';

const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: '▦' },
  { id: 'recovery', label: 'Recovery queue', icon: '◈' },
  { id: 'leads', label: 'Leads', icon: '☰' },
  { id: 'followups', label: 'Follow-ups', icon: '✈' },
  { id: 'settings', label: 'Settings', icon: '⚙' },
];

export default function App() {
  const [session, setSession] = useState(null);
  const [booting, setBooting] = useState(true);
  const [view, setView] = useState('dashboard');
  const [dash, setDash] = useState(null);
  const [dashKey, setDashKey] = useState(0);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);

  const notify = useCallback((message, isError = false) => {
    setToast({ message, isError });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  const loadSession = useCallback(async () => {
    try {
      const data = await api('/me');
      setSession(data);
      return data;
    } catch {
      setSession(null);
      return null;
    }
  }, []);

  useEffect(() => {
    (async () => {
      await loadSession();
      setBooting(false);
    })();
  }, [loadSession]);

  const reload = useCallback(() => setDashKey((key) => key + 1), []);

  useEffect(() => {
    if (!session) return undefined;
    let alive = true;
    api('/dashboard')
      .then((data) => {
        if (alive) setDash(data);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [session, dashKey]);

  if (booting) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', minHeight: '100vh' }}>
        <div className="spinner" />
      </div>
    );
  }

  if (!session) {
    return (
      <Auth
        onAuthed={async () => {
          await loadSession();
          reload();
        }}
      />
    );
  }

  const business = session.business || {};
  const counts = {
    recovery: dash?.kpis?.eligible ?? 0,
    leads: dash?.kpis?.leads ?? 0,
  };
  const initials = (business.name || 'RF')
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();

  async function signOut() {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setSession(null);
    setDash(null);
    setView('dashboard');
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">RF</div>
          <div>
            <div className="brand-name">RecoverFlow</div>
            <div className="brand-sub">Revenue recovery</div>
          </div>
        </div>

        <nav className="nav">
          {NAV.map((item) => (
            <button
              key={item.id}
              className={`nav-item${view === item.id ? ' active' : ''}`}
              onClick={() => setView(item.id)}
              type="button"
            >
              <span className="nav-icon">{item.icon}</span>
              <span>{item.label}</span>
              {item.id === 'recovery' && counts.recovery > 0 ? <span className="nav-count">{counts.recovery}</span> : null}
              {item.id === 'leads' && counts.leads > 0 ? <span className="nav-count">{counts.leads}</span> : null}
            </button>
          ))}
        </nav>

        <div className="side-foot">
          <div className="side-card">
            <strong>{business.name}</strong>
            {business.city ? `${business.city} · ` : ''}
            {session.provider?.mode === 'live-sms' ? 'Live SMS connected' : 'Simulated sends'}
          </div>
          <div className="side-user">
            <div className="avatar">{initials}</div>
            <div style={{ minWidth: 0 }}>
              <div style={{ color: '#fff', fontWeight: 600 }}>{session.user?.name}</div>
              <div style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{session.user?.email}</div>
            </div>
          </div>
          <button className="btn btn-sm" style={{ background: 'transparent', color: '#cbd5e1', borderColor: 'rgba(255,255,255,.16)' }} onClick={signOut}>
            Sign out
          </button>
        </div>
      </aside>

      <main className="main">
        {view === 'dashboard' ? <Dashboard dash={dash} notify={notify} reload={reload} onNavigate={setView} /> : null}
        {view === 'recovery' ? <Recovery notify={notify} reload={reload} /> : null}
        {view === 'leads' ? <Leads notify={notify} reload={reload} /> : null}
        {view === 'followups' ? <FollowUps notify={notify} reload={reload} /> : null}
        {view === 'settings' ? <Settings session={session} notify={notify} reload={reload} refreshSession={loadSession} /> : null}
      </main>

      {toast ? <div className={`toast${toast.isError ? ' error' : ''}`}>{toast.message}</div> : null}
    </div>
  );
}
