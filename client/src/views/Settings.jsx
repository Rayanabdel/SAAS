import React, { useState } from 'react';
import { api, money } from '../api.js';
import { Badge, Banner } from '../components.jsx';

const INDUSTRIES = ['plumbing', 'hvac', 'roofing', 'cleaning', 'electrical', 'other'];

export default function Settings({ session, notify, reload, refreshSession }) {
  const business = session.business || {};
  const plans = session.plans || [];
  const [form, setForm] = useState({
    name: business.name || '',
    agentName: business.agentName || '',
    phone: business.phone || '',
    city: business.city || '',
    industry: business.industry || 'plumbing',
    avgJobValue: business.avgJobValue || 0,
  });
  const [rules, setRules] = useState({
    firstResponseHours: business.rules?.firstResponseHours ?? 24,
    quoteFollowUpDays: business.rules?.quoteFollowUpDays ?? 3,
    dormantDays: business.rules?.dormantDays ?? 270,
    replySilenceDays: business.rules?.replySilenceDays ?? 5,
    maxTouches: business.rules?.maxTouches ?? 3,
  });
  const [quiet, setQuiet] = useState({
    start: business.quietHours?.start ?? 8,
    end: business.quietHours?.end ?? 20,
  });
  const [automation, setAutomation] = useState(Boolean(business.automationEnabled));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(payload, message) {
    setBusy(true);
    setError('');
    try {
      await api('/settings', { method: 'PATCH', body: JSON.stringify(payload) });
      await refreshSession?.();
      notify(message);
      reload?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const provider = session.provider || {};
  const live = provider.mode === 'live-sms';
  const currentPlan = plans.find((plan) => plan.id === business.plan);

  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p>Control what RecoverFlow sends, when it sends it, and who it is allowed to contact.</p>
        </div>
      </header>

      {error ? <p className="err">{error}</p> : null}

      <div className="grid-two">
        <section className="card">
          <div className="card-head">
            <div>
              <h3>Business profile</h3>
              <div className="card-sub">Used in every follow-up message</div>
            </div>
          </div>
          <div className="row">
            <div className="field">
              <label>Business name</label>
              <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </div>
            <div className="field">
              <label>Sender name</label>
              <input
                value={form.agentName}
                onChange={(event) => setForm({ ...form, agentName: event.target.value })}
                placeholder="Marco"
              />
              <div className="hint">Customers see this name in the message.</div>
            </div>
          </div>
          <div className="row">
            <div className="field">
              <label>Phone</label>
              <input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
            </div>
            <div className="field">
              <label>City</label>
              <input value={form.city} onChange={(event) => setForm({ ...form, city: event.target.value })} />
            </div>
          </div>
          <div className="row">
            <div className="field">
              <label>Industry</label>
              <select value={form.industry} onChange={(event) => setForm({ ...form, industry: event.target.value })}>
                {INDUSTRIES.map((industry) => (
                  <option key={industry} value={industry}>
                    {industry[0].toUpperCase() + industry.slice(1)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Average job value ($)</label>
              <input
                value={form.avgJobValue}
                onChange={(event) => setForm({ ...form, avgJobValue: event.target.value })}
                inputMode="decimal"
              />
              <div className="hint">Used when a lead has no quote amount yet.</div>
            </div>
          </div>
          <button
            className="btn btn-primary"
            disabled={busy}
            onClick={() => save({ ...form, avgJobValue: Number(form.avgJobValue) || 0 }, 'Business profile saved.')}
            type="button"
          >
            Save profile
          </button>
        </section>

        <section className="card">
          <div className="card-head">
            <div>
              <h3>Automation</h3>
              <div className="card-sub">Automatic follow-ups inside your guardrails</div>
            </div>
            <Badge tone={automation ? 'green' : 'slate'}>{automation ? 'Running' : 'Paused'}</Badge>
          </div>

          <div className="toggle-row">
            <div>
              <strong>Send follow-ups automatically</strong>
              <div className="cell-sub">
                When on, RecoverFlow messages eligible leads on a small hourly batch. Consent and quiet hours are always
                enforced.
              </div>
            </div>
            <button
              className={`switch${automation ? ' on' : ''}`}
              onClick={() => {
                setAutomation(!automation);
                save({ automationEnabled: !automation }, `Automation ${!automation ? 'enabled' : 'paused'}.`);
              }}
              disabled={busy}
              type="button"
              aria-pressed={automation}
            >
              <span />
            </button>
          </div>

          <div className="row">
            <div className="field">
              <label>First response within (hours)</label>
              <input
                value={rules.firstResponseHours}
                onChange={(event) => setRules({ ...rules, firstResponseHours: event.target.value })}
                inputMode="numeric"
              />
            </div>
            <div className="field">
              <label>Quote follow-up after (days)</label>
              <input
                value={rules.quoteFollowUpDays}
                onChange={(event) => setRules({ ...rules, quoteFollowUpDays: event.target.value })}
                inputMode="numeric"
              />
            </div>
          </div>
          <div className="row">
            <div className="field">
              <label>Quiet customer after (days)</label>
              <input
                value={rules.replySilenceDays}
                onChange={(event) => setRules({ ...rules, replySilenceDays: event.target.value })}
                inputMode="numeric"
              />
            </div>
            <div className="field">
              <label>Win-back after (days)</label>
              <input
                value={rules.dormantDays}
                onChange={(event) => setRules({ ...rules, dormantDays: event.target.value })}
                inputMode="numeric"
              />
            </div>
          </div>
          <div className="row">
            <div className="field">
              <label>Max follow-ups per lead</label>
              <input
                value={rules.maxTouches}
                onChange={(event) => setRules({ ...rules, maxTouches: event.target.value })}
                inputMode="numeric"
              />
            </div>
            <div className="field">
              <label>Sending window (24h)</label>
              <div className="row" style={{ gap: 8 }}>
                <input
                  value={quiet.start}
                  onChange={(event) => setQuiet({ ...quiet, start: event.target.value })}
                  inputMode="numeric"
                  aria-label="Sending window start hour"
                />
                <input
                  value={quiet.end}
                  onChange={(event) => setQuiet({ ...quiet, end: event.target.value })}
                  inputMode="numeric"
                  aria-label="Sending window end hour"
                />
              </div>
              <div className="hint">No automated message leaves outside these hours.</div>
            </div>
          </div>

          <button
            className="btn btn-primary"
            disabled={busy}
            onClick={() =>
              save(
                {
                  rules: {
                    firstResponseHours: Number(rules.firstResponseHours),
                    quoteFollowUpDays: Number(rules.quoteFollowUpDays),
                    dormantDays: Number(rules.dormantDays),
                    replySilenceDays: Number(rules.replySilenceDays),
                    maxTouches: Number(rules.maxTouches),
                  },
                  quietHours: { start: Number(quiet.start), end: Number(quiet.end) },
                },
                'Follow-up cadence updated.',
              )
            }
            type="button"
          >
            Save cadence
          </button>
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <h3>Communication channel</h3>
            <div className="card-sub">How follow-ups actually reach the customer</div>
          </div>
          <Badge tone={live ? 'green' : 'amber'}>{live ? 'Live SMS' : 'Simulation'}</Badge>
        </div>

        {live ? (
          <Banner tone="ok">
            Twilio is connected and sending from <strong>{provider.from}</strong>. Every outbound message includes your
            business name and an opt-out line.
          </Banner>
        ) : (
          <Banner tone="warn">
            <strong>Simulation mode.</strong> Messages are drafted, recorded and attributed to revenue, but no SMS is
            delivered. To go live, add these environment variables in Settings → Environment variables:
            <code>TWILIO_ACCOUNT_SID</code>, <code>TWILIO_AUTH_TOKEN</code>, <code>TWILIO_FROM_NUMBER</code>.
          </Banner>
        )}

        <div className="compliance">
          <div className="compliance-item">
            <strong>Consent is required</strong>
            <p>
              Leads imported without an explicit consent value are treated as “consent missing” and are never messaged
              automatically. Confirm consent per lead on the lead record.
            </p>
          </div>
          <div className="compliance-item">
            <strong>Opt-out is honoured</strong>
            <p>
              Every message carries a STOP instruction and a one-click unsubscribe link. An opt-out blocks all future
              sends for that customer instantly.
            </p>
          </div>
          <div className="compliance-item">
            <strong>Quiet hours enforced</strong>
            <p>
              Automated sends only run between {quiet.start}:00 and {quiet.end}:00. Nothing is queued overnight.
            </p>
          </div>
          <div className="compliance-item">
            <strong>Touch limits</strong>
            <p>
              Each lead receives at most {rules.maxTouches} follow-ups. After that the lead leaves the queue and is
              surfaced for a human call instead.
            </p>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h3>Plan &amp; billing</h3>
            <div className="card-sub">
              Current: {currentPlan ? `${currentPlan.name} · ${money(currentPlan.monthly)}/month` : 'No plan selected'}
            </div>
          </div>
          <Badge tone="blue">{money(business.subscriptionMonthly || 0)}/mo</Badge>
        </div>
        <div className="plans">
          {plans.map((plan) => (
            <button
              key={plan.id}
              className={`plan-card${business.plan === plan.id ? ' selected' : ''}`}
              onClick={() => save({ plan: plan.id }, `Switched to the ${plan.name} plan.`)}
              disabled={busy}
              type="button"
            >
              <div className="plan-name">{plan.name}</div>
              <div className="plan-price">
                {money(plan.monthly)}
                <span>/mo</span>
              </div>
              <div className="plan-blurb">{plan.blurb}</div>
              <div className="plan-meta">
                {plan.leads.toLocaleString('en-US')} leads · {plan.locations} location{plan.locations > 1 ? 's' : ''}
              </div>
              {business.plan === plan.id ? <div className="plan-current">Current plan</div> : null}
            </button>
          ))}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h3>Your lead source</h3>
            <div className="card-sub">RecoverFlow reads the pipeline you already have</div>
          </div>
        </div>
        <p className="muted">
          Import a CSV export from ServiceTitan, Housecall Pro, Jobber or any spreadsheet from the Leads page. Every
          import preserves the lead date, quote value and consent flag, so the recovery queue is accurate from the first
          scan. A direct CRM sync can be added per-account once a pilot is running.
        </p>
      </section>
    </div>
  );
}
