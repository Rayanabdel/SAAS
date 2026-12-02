import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { Modal, Banner } from './components.jsx';

/**
 * Review-then-send flow. The message is always drafted from the lead record and
 * the business's own rules, and the owner can edit it before it goes out.
 */
export default function SendModal({ leadId, leadName, onClose, notify, onSent }) {
  const [draft, setDraft] = useState(null);
  const [body, setBody] = useState('');
  const [channel, setChannel] = useState('sms');
  const [provider, setProvider] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    api('/me')
      .then((session) => alive && setProvider(session.provider))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  async function load(nextChannel) {
    setError('');
    try {
      const data = await api(`/opportunities/${leadId}/draft`, {
        method: 'POST',
        body: JSON.stringify({ channel: nextChannel }),
      });
      setDraft(data);
      setChannel(data.draft.channel);
      setBody(data.draft.body);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    load('sms');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadId]);

  async function send() {
    setBusy(true);
    setError('');
    try {
      const result = await api(`/opportunities/${leadId}/send`, {
        method: 'POST',
        body: JSON.stringify({ channel, body }),
      });
      notify(
        result.simulated
          ? `Follow-up queued to ${leadName} (simulation mode — no real message sent).`
          : `Follow-up sent to ${leadName} by ${channel === 'sms' ? 'SMS' : 'email'}.`,
      );
      onSent?.();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const opportunity = draft?.opportunity;

  return (
    <Modal
      title={`Follow up with ${leadName}`}
      subtitle={opportunity ? `${opportunity.ruleLabel} · ${opportunity.daysIdle} days idle` : 'Drafting message…'}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose} type="button">
            Cancel
          </button>
          <button className="btn btn-primary" onClick={send} disabled={busy || !draft} type="button">
            {busy ? 'Sending…' : channel === 'sms' ? 'Send SMS' : 'Send email'}
          </button>
        </>
      }
    >
      {error ? <p className="err">{error}</p> : null}

      {provider && provider.mode !== 'live-sms' ? (
        <Banner tone="warn">
          Simulation mode: the message is recorded in RecoverFlow and attributed to revenue, but nothing is actually
          delivered. Add <code>TWILIO_ACCOUNT_SID</code>, <code>TWILIO_AUTH_TOKEN</code> and{' '}
          <code>TWILIO_FROM_NUMBER</code> in Settings to send live SMS.
        </Banner>
      ) : null}

      {draft ? (
        <>
          <div className="row" style={{ alignItems: 'flex-end' }}>
            <div className="field">
              <label>Channel</label>
              <select
                value={channel}
                onChange={(event) => load(event.target.value)}
                disabled={busy}
              >
                <option value="sms">SMS</option>
                <option value="email">Email</option>
              </select>
            </div>
            <div className="field">
              <label>{channel === 'sms' ? 'Sending to' : 'Sending to'}</label>
              <input value={draft.draft.to || '—'} readOnly />
            </div>
          </div>

          {draft.draft.subject ? (
            <div className="field">
              <label>Subject</label>
              <input value={draft.draft.subject} readOnly />
            </div>
          ) : null}

          <div className="field">
            <label>Message</label>
            <textarea value={body} onChange={(event) => setBody(event.target.value)} rows={6} disabled={busy} />
            <div className="hint">
              {body.length} characters · opt-out line included ·{' '}
              <a href={draft.unsubscribeUrl} target="_blank" rel="noreferrer">
                preview unsubscribe page
              </a>
            </div>
          </div>

          <div className="review">
            <div>
              <span className="review-label">Why this lead</span>
              <strong>{opportunity?.why}</strong>
            </div>
            <div>
              <span className="review-label">Consent</span>
              <strong>{opportunity?.consentLabel}</strong>
            </div>
            <div>
              <span className="review-label">Value at stake</span>
              <strong>${Number(opportunity?.recoverable || 0).toLocaleString('en-US')}</strong>
            </div>
            <div>
              <span className="review-label">Touches so far</span>
              <strong>
                {opportunity?.touches} of {opportunity?.maxTouches}
              </strong>
            </div>
          </div>
        </>
      ) : !error ? (
        <div className="spinner" />
      ) : null}
    </Modal>
  );
}
