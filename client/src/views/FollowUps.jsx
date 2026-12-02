import React, { useCallback, useEffect, useState } from 'react';
import { api, money, timeAgo, STATUS_TONE } from '../api.js';
import { Badge, Banner, Empty, Modal } from '../components.jsx';

export default function FollowUps({ notify, reload }) {
  const [data, setData] = useState(null);
  const [won, setWon] = useState(null);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api('/followups');
      setData(result);
    } catch (err) {
      notify(err.message, true);
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  async function setOutcome(followup, outcome, value) {
    setBusy(true);
    try {
      await api(`/followups/${followup.id}/outcome`, {
        method: 'POST',
        body: JSON.stringify({ outcome, amount: value }),
      });
      notify(
        outcome === 'won'
          ? `${followup.leadName} won — ${money(value)} attributed to this follow-up.`
          : outcome === 'replied'
            ? `Reply logged for ${followup.leadName}.`
            : `${followup.leadName} marked lost.`,
      );
      setWon(null);
      await load();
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

  const { followups, provider } = data;
  const sent = followups.filter((followup) => followup.sentAt);
  const recovered = sent.filter((followup) => followup.outcome === 'won');
  const total = recovered.reduce((sum, followup) => sum + Number(followup.recoveredAmount || 0), 0);

  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <h1>Follow-ups</h1>
          <p>
            {sent.length} messages sent · {recovered.length} turned into paying jobs · {money(total)} attributed
          </p>
        </div>
      </header>

      {provider?.mode !== 'live-sms' ? (
        <Banner tone="warn">
          These messages were recorded in simulation mode. Outcomes you log here still drive your recovery reporting, so
          you can prove the workflow before connecting a live SMS provider.
        </Banner>
      ) : null}

      <section className="card">
        {followups.length === 0 ? (
          <Empty title="No follow-ups yet.">
            <div>Open the recovery queue and send your first message — it will appear here with its outcome.</div>
          </Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Message</th>
                  <th>Channel</th>
                  <th>Sent</th>
                  <th>Outcome</th>
                  <th className="num">Recovered</th>
                  <th>Log result</th>
                </tr>
              </thead>
              <tbody>
                {followups.map((followup) => (
                  <tr key={followup.id}>
                    <td>
                      <div className="cell-strong">{followup.leadName}</div>
                      <div className="cell-sub">{followup.service}</div>
                    </td>
                    <td>
                      <div className="msg-body">{followup.body}</div>
                    </td>
                    <td>
                      {followup.channel === 'sms' ? 'SMS' : 'Email'}
                      {followup.simulated ? <div className="cell-sub">simulated</div> : null}
                    </td>
                    <td>{timeAgo(followup.sentAt)}</td>
                    <td>
                      <Badge tone={STATUS_TONE[followup.outcome] || 'slate'}>{followup.outcome}</Badge>
                    </td>
                    <td className="num">{followup.recoveredAmount ? money(followup.recoveredAmount) : '—'}</td>
                    <td>
                      <div className="row-actions">
                        <button
                          className="btn btn-sm"
                          disabled={busy || followup.outcome === 'replied' || followup.outcome === 'won'}
                          onClick={() => setOutcome(followup, 'replied')}
                          type="button"
                        >
                          Replied
                        </button>
                        <button
                          className="btn btn-sm btn-primary"
                          disabled={busy || followup.outcome === 'won'}
                          onClick={() => {
                            setWon(followup);
                            setAmount('');
                          }}
                          type="button"
                        >
                          Won job
                        </button>
                        <button
                          className="btn btn-sm"
                          disabled={busy || followup.outcome === 'lost'}
                          onClick={() => setOutcome(followup, 'lost')}
                          type="button"
                        >
                          Lost
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {won ? (
        <Modal
          title={`Mark ${won.leadName} as won`}
          subtitle="The value is attributed to this exact follow-up so your reporting stays honest."
          onClose={() => setWon(null)}
          footer={
            <>
              <button className="btn" onClick={() => setWon(null)} type="button">
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={busy}
                onClick={() => setOutcome(won, 'won', Number(amount) || 0)}
                type="button"
              >
                {busy ? 'Saving…' : 'Confirm win'}
              </button>
            </>
          }
        >
          <div className="field">
            <label>Job value ($)</label>
            <input
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              inputMode="decimal"
              placeholder="650"
              autoFocus
            />
            <div className="hint">Leave blank to use the lead's quoted value.</div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
