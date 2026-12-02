import React, { useEffect, useState } from 'react';
import { api, money, timeAgo, STAGE_LABELS, CONSENT_LABELS, CONSENT_TONE, STATUS_TONE } from './api.js';
import { Modal, Badge, Banner } from './components.jsx';
import SendModal from './SendModal.jsx';

export default function LeadDetail({ leadId, onClose, notify, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [wonAmount, setWonAmount] = useState('');

  async function load() {
    try {
      const result = await api(`/leads/${leadId}`);
      setData(result);
      setWonAmount(String(result.lead.quoteAmount || result.lead.estimatedValue || ''));
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadId]);

  async function patch(payload, message) {
    setBusy(true);
    setError('');
    try {
      await api(`/leads/${leadId}`, { method: 'PATCH', body: JSON.stringify(payload) });
      notify(message);
      await load();
      onChanged?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function logReply() {
    setBusy(true);
    try {
      await api(`/leads/${leadId}/reply`, { method: 'POST', body: JSON.stringify({}) });
      notify('Reply logged — the lead is back in play.');
      await load();
      onChanged?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const lead = data?.lead;
  const opportunity = data?.opportunity;

  return (
    <Modal
      title={lead ? lead.name : 'Loading lead…'}
      subtitle={lead ? `${lead.service} · ${lead.source}` : ''}
      onClose={onClose}
      wide
      footer={
        lead ? (
          <>
            <button className="btn" onClick={onClose} type="button">
              Close
            </button>
            <button className="btn" onClick={logReply} disabled={busy} type="button">
              Log a reply
            </button>
            <button className="btn btn-primary" onClick={() => setSending(true)} disabled={busy || !opportunity?.eligible} type="button">
              {opportunity?.eligible ? 'Send follow-up' : 'Nothing to send'}
            </button>
          </>
        ) : null
      }
    >
      {error ? <p className="err">{error}</p> : null}
      {!lead ? <div className="spinner" /> : null}

      {lead ? (
        <>
          <div className="review">
            <div>
              <span className="review-label">Stage</span>
              <strong>{STAGE_LABELS[lead.stage] || lead.stage}</strong>
            </div>
            <div>
              <span className="review-label">Quote value</span>
              <strong>{money(lead.quoteAmount || lead.estimatedValue || 0)}</strong>
            </div>
            <div>
              <span className="review-label">Lead age</span>
              <strong>{timeAgo(lead.createdAt)}</strong>
            </div>
            <div>
              <span className="review-label">Last contact</span>
              <strong>{lead.lastContactAt ? timeAgo(lead.lastContactAt) : 'Never'}</strong>
            </div>
          </div>

          {opportunity && !opportunity.eligible ? (
            <Banner tone="warn">
              <strong>Blocked: </strong>
              {opportunity.blockedReason}
            </Banner>
          ) : null}

          {opportunity ? (
            <div className="callout">
              <div className="callout-head">
                <Badge tone="amber">{opportunity.ruleShort}</Badge>
                <span className="muted">{opportunity.daysIdle} days idle</span>
              </div>
              <p>{opportunity.why}</p>
            </div>
          ) : null}

          <div className="row">
            <div className="field">
              <label>Consent for automated messages</label>
              <select
                value={lead.consent?.status || 'unknown'}
                onChange={(event) => patch({ consent: event.target.value }, 'Consent updated.')}
                disabled={busy}
              >
                {Object.entries(CONSENT_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <div className="hint">
                <Badge tone={CONSENT_TONE[lead.consent?.status] || 'slate'}>{CONSENT_LABELS[lead.consent?.status]}</Badge>{' '}
                {lead.consent?.source} · {timeAgo(lead.consent?.capturedAt)}
              </div>
            </div>
            <div className="field">
              <label>Stage</label>
              <select
                value={lead.stage}
                onChange={(event) => patch({ stage: event.target.value }, 'Stage updated.')}
                disabled={busy}
              >
                {Object.entries(STAGE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="row" style={{ alignItems: 'flex-end' }}>
            <div className="field">
              <label>Job value</label>
              <input value={wonAmount} onChange={(event) => setWonAmount(event.target.value)} inputMode="decimal" />
            </div>
            <div className="field">
              <button
                className="btn btn-primary btn-block"
                onClick={() => patch({ stage: 'won', amount: Number(wonAmount) || 0 }, `${lead.name} marked won — revenue attributed.`)}
                disabled={busy}
                type="button"
              >
                Mark won & attribute revenue
              </button>
            </div>
          </div>

          <div className="contact-line">
            {lead.phone ? <span>📞 {lead.phone}</span> : null}
            {lead.email ? <span>✉ {lead.email}</span> : null}
            {lead.notes ? <span className="muted">{lead.notes}</span> : null}
          </div>

          <h4 className="section-title">Timeline</h4>
          <div className="timeline">
            {(data.followups || []).length === 0 ? <div className="muted">No follow-ups yet.</div> : null}
            {(data.followups || []).map((followup) => (
              <div className="timeline-item" key={followup.id}>
                <div className="timeline-dot" />
                <div>
                  <div className="timeline-head">
                    <strong>{followup.channel === 'sms' ? 'SMS' : 'Email'} follow-up</strong>
                    <Badge tone={STATUS_TONE[followup.outcome] || 'slate'}>{followup.outcome}</Badge>
                    <span className="muted">{timeAgo(followup.sentAt)}</span>
                    {followup.simulated ? <Badge tone="slate">simulated</Badge> : null}
                  </div>
                  <div className="timeline-body">{followup.body}</div>
                  {followup.outcome === 'won' ? (
                    <div className="timeline-meta">Recovered {money(followup.recoveredAmount)}</div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </>
      ) : null}

      {sending ? (
        <SendModal
          leadId={leadId}
          leadName={lead.name}
          notify={notify}
          onClose={() => setSending(false)}
          onSent={async () => {
            await load();
            onChanged?.();
          }}
        />
      ) : null}
    </Modal>
  );
}
