import React, { useState } from 'react';
import { api } from './api.js';

export default function Auth({ onAuthed }) {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ email: '', password: '', businessName: '', city: '', industry: 'plumbing' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const update = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'signup') {
        await api('/auth/signup', { method: 'POST', body: JSON.stringify(form) });
      } else {
        await api('/auth/login', { method: 'POST', body: JSON.stringify({ email: form.email, password: form.password }) });
      }
      await onAuthed();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function demo() {
    setBusy(true);
    setError('');
    try {
      await api('/auth/demo', { method: 'POST' });
      await onAuthed();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <div className="auth-art">
        <div className="brand">
          <div className="brand-mark">RF</div>
          <div>
            <div className="brand-name">RecoverFlow</div>
            <div className="brand-sub">Revenue recovery</div>
          </div>
        </div>

        <div>
          <h1>
            Stop letting quoted jobs <em>walk away</em>.
          </h1>
          <p>
            Your CRM already holds the money. RecoverFlow finds the quote requests nobody answered, the estimates that
            went quiet and the past customers nobody called back — then follows up for you and reports what it recovered.
          </p>
        </div>

        <div className="auth-points">
          {[
            'Finds forgotten leads and dead estimates automatically',
            'Sends personalised SMS and email on a cadence you control',
            'Attributes every recovered job to the message that won it',
            'Consent-aware: opted-out customers are never messaged',
          ].map((point) => (
            <div className="auth-point" key={point}>
              <span className="tick">✓</span>
              <span>{point}</span>
            </div>
          ))}
        </div>

        <div className="auth-proof">
          <div>
            <div className="proof-num">$12,750</div>
            <div className="proof-label">recovered in the demo shop</div>
          </div>
          <div>
            <div className="proof-num">5 min</div>
            <div className="proof-label">to import your lead list</div>
          </div>
          <div>
            <div className="proof-num">$199/mo</div>
            <div className="proof-label">Growth plan, one recovered job pays for it</div>
          </div>
        </div>
      </div>

      <div className="auth-form">
        <div className="auth-box">
          <h2>{mode === 'login' ? 'Sign in to RecoverFlow' : 'Start recovering revenue'}</h2>
          <div className="sub">
            {mode === 'login'
              ? 'Pick up where your leads left off.'
              : 'Create a business account — your own leads, your own dashboard.'}
          </div>

          <button className="btn btn-primary btn-block" onClick={demo} disabled={busy} type="button">
            Open the live demo shop →
          </button>
          <div className="divider">or use your own account</div>

          {error ? <p className="err">{error}</p> : null}

          <form onSubmit={submit}>
            {mode === 'signup' ? (
              <>
                <div className="field">
                  <label htmlFor="businessName">Business name</label>
                  <input
                    id="businessName"
                    value={form.businessName}
                    onChange={update('businessName')}
                    placeholder="Northline Plumbing & Drain"
                    required
                  />
                </div>
                <div className="row">
                  <div className="field">
                    <label htmlFor="industry">Industry</label>
                    <select id="industry" value={form.industry} onChange={update('industry')}>
                      <option value="plumbing">Plumbing</option>
                      <option value="hvac">HVAC</option>
                      <option value="roofing">Roofing</option>
                      <option value="cleaning">Cleaning</option>
                      <option value="electrical">Electrical</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="city">City</label>
                    <input id="city" value={form.city} onChange={update('city')} placeholder="Austin, TX" />
                  </div>
                </div>
              </>
            ) : null}

            <div className="field">
              <label htmlFor="email">Work email</label>
              <input id="email" type="email" value={form.email} onChange={update('email')} placeholder="owner@yourcompany.com" required />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                value={form.password}
                onChange={update('password')}
                placeholder={mode === 'signup' ? 'At least 8 characters' : '••••••••'}
                required
              />
            </div>

            <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
              {busy ? 'Working…' : mode === 'login' ? 'Sign in' : 'Create account'}
            </button>
          </form>

          <div className="auth-switch">
            {mode === 'login' ? (
              <>
                New here?{' '}
                <button type="button" onClick={() => setMode('signup')}>
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button type="button" onClick={() => setMode('login')}>
                  Sign in
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
