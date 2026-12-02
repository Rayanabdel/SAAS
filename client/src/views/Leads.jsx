import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api, money, timeAgo, STAGE_LABELS, CONSENT_LABELS, CONSENT_TONE } from '../api.js';
import { Badge, Modal, Empty } from '../components.jsx';
import LeadDetail from '../LeadDetail.jsx';

const SAMPLE_CSV = `name,phone,email,service,source,value,consent,createdat,notes
Dana Whitfield,(512) 555-0198,dana@example.com,Water heater replacement,Google Ads,2400,yes,2026-01-04,Requested quote online
Ravi Patel,(512) 555-0177,ravi@example.com,AC tune-up,Referral,320,unknown,2026-01-09,Called after hours`;

export default function Leads({ notify, reload }) {
  const [leads, setLeads] = useState(null);
  const [query, setQuery] = useState('');
  const [stage, setStage] = useState('all');
  const [detail, setDetail] = useState(null);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [csv, setCsv] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', email: '', service: '', estimatedValue: '', consent: 'unknown' });

  const load = useCallback(async () => {
    try {
      const result = await api('/leads');
      setLeads(result.leads);
    } catch (err) {
      notify(err.message, true);
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    if (!leads) return [];
    const term = query.trim().toLowerCase();
    return leads.filter((lead) => {
      if (stage !== 'all' && lead.stage !== stage) return false;
      if (!term) return true;
      return [lead.name, lead.service, lead.email, lead.phone, lead.source]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(term));
    });
  }, [leads, query, stage]);

  async function addLead(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await api('/leads', { method: 'POST', body: JSON.stringify(form) });
      notify(`${form.name} added to the pipeline.`);
      setAdding(false);
      setForm({ name: '', phone: '', email: '', service: '', estimatedValue: '', consent: 'unknown' });
      await load();
      reload?.();
    } catch (err) {
      notify(err.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function importCsv(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await api('/leads/import', { method: 'POST', body: JSON.stringify({ csv }) });
      notify(`${result.imported} leads imported${result.skipped ? `, ${result.skipped} skipped` : ''}.`);
      setImporting(false);
      setCsv('');
      await load();
      reload?.();
    } catch (err) {
      notify(err.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function onFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setCsv(await file.text());
  }

  if (!leads) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', padding: '80px 0' }}>
        <div className="spinner" />
      </div>
    );
  }

  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <h1>Leads &amp; customers</h1>
          <p>
            {leads.length} leads from your CRM, forms and phone calls · import a CSV or add one manually
          </p>
        </div>
        <div className="head-actions">
          <button className="btn" onClick={() => setImporting(true)} type="button">
            Import CSV
          </button>
          <button className="btn btn-primary" onClick={() => setAdding(true)} type="button">
            Add lead
          </button>
        </div>
      </header>

      <section className="card">
        <div className="toolbar">
          <input
            className="search"
            placeholder="Search name, service, phone…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <select value={stage} onChange={(event) => setStage(event.target.value)}>
            <option value="all">All stages</option>
            {Object.entries(STAGE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>

        {filtered.length === 0 ? (
          <Empty title="No leads match.">
            <div>Try a different search, or import your CRM export to get started.</div>
          </Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Service</th>
                  <th>Stage</th>
                  <th>Consent</th>
                  <th className="num">Value</th>
                  <th>Last touch</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((lead) => (
                  <tr key={lead.id} className="clickable" onClick={() => setDetail(lead.id)}>
                    <td>
                      <div className="cell-strong">{lead.name}</div>
                      <div className="cell-sub">{lead.source}</div>
                    </td>
                    <td>
                      {lead.service}
                      <div className="cell-sub">{timeAgo(lead.createdAt)}</div>
                    </td>
                    <td>
                      <Badge tone={lead.stage === 'won' ? 'green' : lead.stage === 'lost' ? 'red' : 'slate'}>
                        {STAGE_LABELS[lead.stage] || lead.stage}
                      </Badge>
                    </td>
                    <td>
                      <Badge tone={CONSENT_TONE[lead.consent?.status] || 'slate'}>
                        {CONSENT_LABELS[lead.consent?.status] || 'Unknown'}
                      </Badge>
                    </td>
                    <td className="num">{money(lead.quoteAmount || lead.estimatedValue || 0)}</td>
                    <td>{lead.lastContactAt ? timeAgo(lead.lastContactAt) : 'Never'}</td>
                    <td>
                      {lead.opportunity ? (
                        <Badge tone={lead.opportunity.eligible ? 'amber' : 'slate'}>{lead.opportunity.ruleShort}</Badge>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {detail ? (
        <LeadDetail
          leadId={detail}
          notify={notify}
          onClose={() => setDetail(null)}
          onChanged={() => {
            load();
            reload?.();
          }}
        />
      ) : null}

      {adding ? (
        <Modal
          title="Add a lead"
          subtitle="Anything you would type into your CRM"
          onClose={() => setAdding(false)}
          footer={
            <>
              <button className="btn" onClick={() => setAdding(false)} type="button">
                Cancel
              </button>
              <button className="btn btn-primary" onClick={addLead} disabled={busy} type="button">
                {busy ? 'Saving…' : 'Add lead'}
              </button>
            </>
          }
        >
          <form onSubmit={addLead}>
            <div className="row">
              <div className="field">
                <label>Customer name</label>
                <input
                  value={form.name}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                  placeholder="Dana Whitfield"
                  required
                />
              </div>
              <div className="field">
                <label>Phone</label>
                <input
                  value={form.phone}
                  onChange={(event) => setForm({ ...form, phone: event.target.value })}
                  placeholder="(512) 555-0198"
                />
              </div>
            </div>
            <div className="row">
              <div className="field">
                <label>Email</label>
                <input
                  value={form.email}
                  onChange={(event) => setForm({ ...form, email: event.target.value })}
                  placeholder="dana@example.com"
                />
              </div>
              <div className="field">
                <label>Service requested</label>
                <input
                  value={form.service}
                  onChange={(event) => setForm({ ...form, service: event.target.value })}
                  placeholder="Water heater replacement"
                />
              </div>
            </div>
            <div className="row">
              <div className="field">
                <label>Estimated value ($)</label>
                <input
                  value={form.estimatedValue}
                  onChange={(event) => setForm({ ...form, estimatedValue: event.target.value })}
                  inputMode="decimal"
                  placeholder="2400"
                />
              </div>
              <div className="field">
                <label>Consent to automated messages</label>
                <select value={form.consent} onChange={(event) => setForm({ ...form, consent: event.target.value })}>
                  {Object.entries(CONSENT_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </form>
        </Modal>
      ) : null}

      {importing ? (
        <Modal
          title="Import your leads"
          subtitle="Paste a CSV export from ServiceTitan, Housecall Pro, Jobber or a spreadsheet"
          onClose={() => setImporting(false)}
          wide
          footer={
            <>
              <button className="btn" onClick={() => setImporting(false)} type="button">
                Cancel
              </button>
              <button className="btn btn-primary" onClick={importCsv} disabled={busy || !csv.trim()} type="button">
                {busy ? 'Importing…' : 'Import leads'}
              </button>
            </>
          }
        >
          <form onSubmit={importCsv}>
            <div className="field">
              <label>CSV file</label>
              <input type="file" accept=".csv,text/csv" onChange={onFile} />
              <div className="hint">
                Recognised columns: name, phone, email, service, source, value/quote, consent, createdat, notes.
              </div>
            </div>
            <div className="field">
              <label>Or paste rows</label>
              <textarea
                rows={9}
                value={csv}
                onChange={(event) => setCsv(event.target.value)}
                placeholder={SAMPLE_CSV}
                spellCheck={false}
              />
              <div className="hint">
                <button className="link" type="button" onClick={() => setCsv(SAMPLE_CSV)}>
                  Use sample CSV
                </button>{' '}
                · Rows without a name are skipped. Consent defaults to “unknown”, which blocks automated sends until you
                confirm it.
              </div>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
