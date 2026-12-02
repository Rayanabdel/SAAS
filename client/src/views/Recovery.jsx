import React, { useCallback, useEffect, useState } from 'react';
import { api, money, timeAgo, CONSENT_LABELS, CONSENT_TONE } from '../api.js';
import { Badge, Banner, Empty } from '../components.jsx';
import SendModal from '../SendModal.jsx';

const TABS = [
  { id: 'ready', label: 'Ready to send' },
  { id: 'blocked', label: 'Needs attention' },
  { id: 'all', label: 'All opportunities' },
];

export default function Recovery({ notify, reload }) {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('ready');
  const [sending, setSending] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api('/opportunities');
      setData(result);
    } catch (err) {
      notify(err.message, true);
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  async function scan() {
    setBusy(true);
    try {
      const result = await api('/scan', { method: 'POST' });
      setData((prev) => ({ ...(prev || {}), opportunities: result.opportunities, summary: result.summary }));
      notify(`Scan complete — ${result.summary.eligible} leads worth ${money(result.summary.recoverable)} need a follow-up.`);
      reload?.();
    } catch (err) {
      notify(err.message, true);
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', padding: '80px 0' }}>
        <div className="spinner" />
      </div>
    );
  }

  const { opportunities, summary, provider } = data;
  const rows = opportunities.filter((opportunity) => {
    if (tab === 'ready') return opportunity.eligible;
    if (tab === 'blocked') return !opportunity.eligible;
    return true;
  });

  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <h1>Recovery queue</h1>
          <p>
            {summary.eligible} leads are waiting on a follow-up worth {money(summary.recoverable)}
            {summary.blocked > 0 ? ` · ${summary.blocked} blocked by consent or cadence (${money(summary.blockedValue)})` : ''}
          </p>
        </div>
        <div className="head-actions">
          <button className="btn" onClick={scan} disabled={busy} type="button">
            {busy ? 'Scanning…' : 'Re-scan pipeline'}
          </button>
        </div>
      </header>

      {provider?.mode !== 'live-sms' ? (
        <Banner tone="warn">
          Sends are simulated until a live channel is connected, so you can safely try every message.
        </Banner>
      ) : null}

      <div className="tabs">
        {TABS.map((item) => {
          const count =
            item.id === 'ready' ? summary.eligible : item.id === 'blocked' ? summary.blocked : summary.total;
          return (
            <button
              key={item.id}
              className={`tab${tab === item.id ? ' active' : ''}`}
              onClick={() => setTab(item.id)}
              type="button"
            >
              {item.label} <span className="tab-count">{count}</span>
            </button>
          );
        })}
      </div>

      <section className="card">
        {rows.length === 0 ? (
          <Empty title={tab === 'ready' ? 'Queue is clear.' : 'Nothing here.'}>
            <div>
              {tab === 'ready'
                ? 'Every lead has been touched inside your follow-up cadence. Re-scan after importing new leads.'
                : 'Leads appear here when consent is missing, the customer opted out, or the touch limit is reached.'}
            </div>
          </Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Why it is stuck</th>
                  <th>Idle</th>
                  <th className="num">Value</th>
                  <th>Consent</th>
                  <th>Touches</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((opportunity) => (
                  <tr key={opportunity.leadId}>
                    <td>
                      <div className="cell-strong">{opportunity.leadName}</div>
                      <div className="cell-sub">{opportunity.service}</div>
                    </td>
                    <td>
                      <Badge tone="amber">{opportunity.ruleShort}</Badge>
                      <div className="cell-sub">{opportunity.why}</div>
                      {opportunity.blockedReason ? (
                        <div className="cell-sub warn-text">{opportunity.blockedReason}</div>
                      ) : null}
                    </td>
                    <td>{opportunity.daysIdle}d</td>
                    <td className="num">{money(opportunity.recoverable)}</td>
                    <td>
                      <Badge tone={CONSENT_TONE[opportunity.consent] || 'slate'}>
                        {CONSENT_LABELS[opportunity.consent] || 'Unknown'}
                      </Badge>
                    </td>
                    <td>
                      {opportunity.touches}/{opportunity.maxTouches}
                      <div className="cell-sub">{opportunity.lastTouchAt ? timeAgo(opportunity.lastTouchAt) : 'never'}</div>
                    </td>
                    <td className="num">
                      <button
                        className="btn btn-sm btn-primary"
                        disabled={!opportunity.eligible}
                        title={opportunity.eligible ? '' : opportunity.blockedReason}
                        onClick={() => setSending({ id: opportunity.leadId, name: opportunity.leadName })}
                        type="button"
                      >
                        Follow up
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {sending ? (
        <SendModal
          leadId={sending.id}
          leadName={sending.name}
          notify={notify}
          onClose={() => setSending(null)}
          onSent={() => {
            load();
            reload?.();
          }}
        />
      ) : null}
    </div>
  );
}
