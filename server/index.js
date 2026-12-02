import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { load, get, mutate, newId } from './store.js';
import {
  requireAuth,
  readSessionToken,
  createSession,
  destroySession,
  sessionCookie,
  clearCookie,
  userFromToken,
  createUserWithBusiness,
  verifyPassword,
  logEvent,
} from './auth.js';
import { seedDemo, DEMO_BUSINESS_ID, DEMO_EMAIL, DEMO_PASSWORD } from './seed.js';
import { detectOpportunities, summarizeOpportunities, evaluateLead, isWithinSendWindow, RULE_META } from './recovery.js';
import { draftFollowUp, checkSendable, deliver, providerStatus, unsubscribeToken, verifyUnsubscribe, unsubscribePage } from './messaging.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT || 3000);
const DAY = 24 * 60 * 60 * 1000;

export const PLANS = [
  { id: 'starter', name: 'Starter', monthly: 99, leads: 250, locations: 1, blurb: 'One crew, one inbox, no leads left behind.' },
  { id: 'growth', name: 'Growth', monthly: 199, leads: 1000, locations: 1, blurb: 'For shops doing serious quote volume.' },
  { id: 'professional', name: 'Professional', monthly: 399, leads: 5000, locations: 3, blurb: 'Multi-crew dispatch with full reporting.' },
  { id: 'multi', name: 'Multi-location', monthly: 699, leads: 25000, locations: 10, blurb: 'Franchise and multi-branch operators.' },
];

const db = load();
if (seedDemo(db)) {
  mutate(() => {});
}

const app = express();
app.use(express.json({ limit: '2mb' }));

function scoped(req) {
  const store = get();
  return {
    business: store.businesses.find((b) => b.id === req.business.id),
    leads: store.leads.filter((l) => l.businessId === req.business.id),
    followups: store.followups.filter((f) => f.businessId === req.business.id),
    jobs: store.jobs.filter((j) => j.businessId === req.business.id),
    events: store.events.filter((e) => e.businessId === req.business.id),
  };
}

function weeklyTrend(jobs, now = new Date()) {
  const buckets = [];
  for (let i = 7; i >= 0; i -= 1) {
    const end = new Date(now.getTime() - i * 7 * DAY);
    const start = new Date(end.getTime() - 7 * DAY);
    const amount = jobs
      .filter((j) => {
        const t = new Date(j.completedAt).getTime();
        return t > start.getTime() && t <= end.getTime();
      })
      .reduce((sum, j) => sum + j.amount, 0);
    buckets.push({
      label: end.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      amount,
    });
  }
  return buckets;
}

function buildDashboard(business, data, now = new Date()) {
  const { leads, followups, jobs, events } = data;
  const opportunities = detectOpportunities({ business, leads, followups, now });
  const summary = summarizeOpportunities(opportunities);
  const sentFollowups = followups.filter((f) => f.sentAt);
  const replied = sentFollowups.filter((f) => f.repliedAt);
  const wonFollowups = sentFollowups.filter((f) => f.outcome === 'won');
  const cutoff = now.getTime() - 30 * DAY;
  const recovered30 = jobs.filter((j) => new Date(j.completedAt).getTime() >= cutoff);
  const recoveredAll = jobs.reduce((sum, j) => sum + j.amount, 0);
  const recovered30Total = recovered30.reduce((sum, j) => sum + j.amount, 0);
  const plan = PLANS.find((p) => p.id === business.plan) || PLANS[1];
  const openPipeline = leads
    .filter((l) => ['quoted', 'contacted', 'booked'].includes(l.stage))
    .reduce((sum, l) => sum + Number(l.quoteAmount || l.estimatedValue || 0), 0);

  return {
    business,
    plan,
    kpis: {
      recovered30: recovered30Total,
      recoveredAll,
      jobsRecovered: jobs.length,
      jobsRecovered30: recovered30.length,
      pipelineAtRisk: summary.recoverable,
      opportunities: summary.total,
      eligible: summary.eligible,
      blocked: summary.blocked,
      blockedValue: summary.blockedValue,
      followupsSent: sentFollowups.length,
      replies: replied.length,
      replyRate: sentFollowups.length ? Math.round((replied.length / sentFollowups.length) * 100) : 0,
      converted: wonFollowups.length,
      conversionRate: sentFollowups.length ? Math.round((wonFollowups.length / sentFollowups.length) * 100) : 0,
      openPipeline,
      roi: plan.monthly ? Math.round((recovered30Total / plan.monthly) * 10) / 10 : 0,
      leads: leads.length,
      needsAttention: summary.eligible,
    },
    trend: weeklyTrend(jobs, now),
    opportunities: opportunities.slice(0, 6),
    recentFollowups: sentFollowups
      .sort((a, b) => new Date(b.sentAt) - new Date(a.sentAt))
      .slice(0, 6)
      .map((f) => ({
        ...f,
        leadName: leads.find((l) => l.id === f.leadId)?.name || 'Unknown lead',
        service: leads.find((l) => l.id === f.leadId)?.service || '',
      })),
    recoveredJobs: jobs
      .sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt))
      .slice(0, 6)
      .map((j) => ({ ...j, leadName: leads.find((l) => l.id === j.leadId)?.name || 'Unknown lead' })),
    events: events.sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 8),
    provider: providerStatus(),
  };
}

/* ---------------------------------------------------------------- auth */

app.post('/api/auth/signup', (req, res) => {
  const { email, password, businessName, industry, city } = req.body || {};
  try {
    const { userId } = createUserWithBusiness({ email, password, businessName, industry, city });
    const token = createSession(userId);
    res.setHeader('Set-Cookie', sessionCookie(token));
    res.json({ ok: true });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const normalized = String(email || '').trim().toLowerCase();
  const user = get().users.find((u) => u.email === normalized);
  if (!user || !verifyPassword(String(password || ''), user.passwordHash)) {
    return res.status(401).json({ error: 'Email or password is incorrect' });
  }
  const token = createSession(user.id);
  res.setHeader('Set-Cookie', sessionCookie(token));
  res.json({ ok: true });
});

app.post('/api/auth/demo', (req, res) => {
  const user = get().users.find((u) => u.email === DEMO_EMAIL && u.businessId === DEMO_BUSINESS_ID);
  if (!user) return res.status(500).json({ error: 'Demo account unavailable' });
  const token = createSession(user.id);
  res.setHeader('Set-Cookie', sessionCookie(token));
  res.json({ ok: true });
});

app.post('/api/auth/logout', (req, res) => {
  destroySession(readSessionToken(req));
  res.setHeader('Set-Cookie', clearCookie());
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => {
  const found = userFromToken(readSessionToken(req));
  if (!found) return res.status(401).json({ error: 'Not signed in' });
  res.json({
    user: { id: found.user.id, email: found.user.email, name: found.user.name, role: found.user.role },
    business: found.business,
    provider: providerStatus(),
    plans: PLANS,
  });
});

/* ------------------------------------------------------- public links */

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'recoverflow', provider: providerStatus() });
});

app.get('/api/plans', (req, res) => res.json({ plans: PLANS }));

app.get('/u/:leadId/:token', (req, res) => {
  const { leadId, token } = req.params;
  const store = get();
  const lead = store.leads.find((l) => l.id === leadId);
  if (!lead || !verifyUnsubscribe(leadId, token)) {
    return res.status(400).type('html').send(unsubscribePage({ business: { name: 'RecoverFlow' }, lead: { name: 'this customer' }, done: false }));
  }
  const business = store.businesses.find((b) => b.id === lead.businessId) || { name: 'RecoverFlow' };
  if (lead.consent?.status !== 'opted_out') {
    mutate((s) => {
      const target = s.leads.find((l) => l.id === leadId);
      target.consent = { ...target.consent, status: 'opted_out', source: 'Unsubscribe link', capturedAt: new Date().toISOString() };
      logEvent(s, target.businessId, 'consent', `${target.name} unsubscribed from automated messages.`, { leadId: target.id });
    });
  }
  res.type('html').send(unsubscribePage({ business, lead, done: true }));
});

/* --------------------------------------------------------- protected */

app.use('/api', requireAuth);

app.get('/api/dashboard', (req, res) => {
  res.json(buildDashboard(req.business, scoped(req)));
});

app.get('/api/opportunities', (req, res) => {
  const data = scoped(req);
  const opportunities = detectOpportunities({ business: req.business, leads: data.leads, followups: data.followups });
  res.json({ opportunities, summary: summarizeOpportunities(opportunities), rules: RULE_META, provider: providerStatus() });
});

app.post('/api/scan', (req, res) => {
  const data = scoped(req);
  const opportunities = detectOpportunities({ business: req.business, leads: data.leads, followups: data.followups });
  const summary = summarizeOpportunities(opportunities);
  mutate((store) => {
    logEvent(
      store,
      req.business.id,
      'scan',
      `Recovery scan found ${summary.eligible} leads to chase, worth $${summary.recoverable.toLocaleString('en-US')}.`,
    );
  });
  res.json({ opportunities, summary, scannedAt: new Date().toISOString() });
});

app.post('/api/opportunities/:leadId/draft', (req, res) => {
  const data = scoped(req);
  const lead = data.leads.find((l) => l.id === req.params.leadId);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  const opportunity = evaluateLead({ lead, business: req.business, followups: data.followups.filter((f) => f.leadId === lead.id) });
  if (!opportunity) return res.status(400).json({ error: 'Nothing to recover on this lead right now' });
  const channel = req.body?.channel || opportunity.channel || 'sms';
  const draft = draftFollowUp({ business: req.business, lead, opportunity, channel });
  res.json({ draft, opportunity, unsubscribeUrl: `/u/${lead.id}/${unsubscribeToken(lead.id)}` });
});

app.post('/api/opportunities/:leadId/send', async (req, res) => {
  const data = scoped(req);
  const lead = data.leads.find((l) => l.id === req.params.leadId);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  const leadFollowups = data.followups.filter((f) => f.leadId === lead.id);
  const opportunity = evaluateLead({ lead, business: req.business, followups: leadFollowups });
  if (!opportunity) return res.status(400).json({ error: 'Nothing to recover on this lead right now' });

  const gate = checkSendable({ business: req.business, lead, opportunity, followupCount: leadFollowups.length });
  if (!gate.ok) return res.status(409).json({ error: gate.reason });

  const channel = req.body?.channel || gate.channel;
  const draft = draftFollowUp({ business: req.business, lead, opportunity, channel });
  const body = String(req.body?.body || draft.body).slice(0, 2000);
  const result = await deliver({ channel, to: draft.to, subject: draft.subject, body });
  if (!result.ok) return res.status(502).json({ error: `Delivery failed: ${result.error}` });

  const followup = mutate((store) => {
    const record = {
      id: newId('fu'),
      businessId: req.business.id,
      leadId: lead.id,
      ruleId: opportunity.ruleId,
      channel,
      subject: draft.subject,
      body,
      to: draft.to,
      status: 'sent',
      provider: result.provider,
      simulated: result.simulated,
      providerRef: result.ref,
      createdAt: new Date().toISOString(),
      sentAt: new Date().toISOString(),
      repliedAt: null,
      outcome: 'pending',
      recoveredAmount: 0,
    };
    store.followups.push(record);
    const target = store.leads.find((l) => l.id === lead.id);
    target.lastContactAt = record.sentAt;
    logEvent(
      store,
      req.business.id,
      'sent',
      `Follow-up sent to ${lead.name} about ${lead.service} (${opportunity.ruleLabel.toLowerCase()}).`,
      { leadId: lead.id, amount: opportunity.recoverable },
    );
    return record;
  });

  res.json({ ok: true, followup, simulated: result.simulated, provider: result.provider });
});

/* -------------------------------------------------------------- leads */

app.get('/api/leads', (req, res) => {
  const data = scoped(req);
  const opportunities = detectOpportunities({ business: req.business, leads: data.leads, followups: data.followups });
  const byLead = new Map(opportunities.map((o) => [o.leadId, o]));
  const leads = data.leads
    .map((lead) => {
      const opp = byLead.get(lead.id) || null;
      const touches = data.followups.filter((f) => f.leadId === lead.id).length;
      return {
        ...lead,
        touches,
        opportunity: opp,
        recoverable: opp?.recoverable ?? Number(lead.quoteAmount || lead.estimatedValue || 0),
      };
    })
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json({ leads });
});

app.get('/api/leads/:id', (req, res) => {
  const data = scoped(req);
  const lead = data.leads.find((l) => l.id === req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  const followups = data.followups
    .filter((f) => f.leadId === lead.id)
    .sort((a, b) => new Date(b.sentAt || b.createdAt) - new Date(a.sentAt || a.createdAt));
  const opportunity = evaluateLead({ lead, business: req.business, followups });
  res.json({ lead, followups, opportunity });
});

app.post('/api/leads', (req, res) => {
  const { name, phone, email, service, source, estimatedValue, consent } = req.body || {};
  if (!name || String(name).trim().length < 2) return res.status(400).json({ error: 'Customer name is required' });
  const record = mutate((store) => {
    const lead = {
      id: newId('lead'),
      businessId: req.business.id,
      name: String(name).trim().slice(0, 120),
      phone: String(phone || '').trim().slice(0, 40),
      email: String(email || '').trim().slice(0, 160),
      service: String(service || 'Service request').trim().slice(0, 160),
      source: String(source || 'Manual entry').trim().slice(0, 80),
      stage: 'new',
      estimatedValue: Number(estimatedValue) || 0,
      quoteAmount: 0,
      quoteSentAt: null,
      createdAt: new Date().toISOString(),
      lastContactAt: null,
      lastInboundAt: null,
      lastJobAt: null,
      lastJobValue: 0,
      consent: {
        status: ['opted_in', 'existing_customer', 'unknown', 'opted_out'].includes(consent) ? consent : 'unknown',
        source: 'Added manually',
        capturedAt: new Date().toISOString(),
      },
      notes: '',
      source_system: 'Manual entry',
    };
    store.leads.push(lead);
    logEvent(store, req.business.id, 'lead', `${lead.name} added as a lead (${lead.service}).`, { leadId: lead.id });
    return lead;
  });
  res.status(201).json({ lead: record });
});

app.patch('/api/leads/:id', (req, res) => {
  const body = req.body || {};
  const result = mutate((store) => {
    const lead = store.leads.find((l) => l.id === req.params.id && l.businessId === req.business.id);
    if (!lead) return { error: 'Lead not found', status: 404 };

    if (body.stage && ['new', 'contacted', 'quoted', 'booked', 'won', 'lost'].includes(body.stage)) {
      lead.stage = body.stage;
    }
    if (body.consent && ['opted_in', 'existing_customer', 'unknown', 'opted_out'].includes(body.consent)) {
      lead.consent = { ...lead.consent, status: body.consent, source: 'Updated in RecoverFlow', capturedAt: new Date().toISOString() };
    }
    if (body.quoteAmount !== undefined) lead.quoteAmount = Math.max(0, Number(body.quoteAmount) || 0);
    if (body.quoteSentAt !== undefined) lead.quoteSentAt = body.quoteSentAt || null;
    if (body.estimatedValue !== undefined) lead.estimatedValue = Math.max(0, Number(body.estimatedValue) || 0);
    if (body.notes !== undefined) lead.notes = String(body.notes).slice(0, 1000);
    if (body.lastContactAt !== undefined) lead.lastContactAt = body.lastContactAt || null;

    if (body.stage === 'won') {
      const amount = Number(body.amount) || Number(lead.quoteAmount) || Number(lead.estimatedValue) || Number(req.business.avgJobValue) || 0;
      const latest = store.followups
        .filter((f) => f.leadId === lead.id && f.sentAt)
        .sort((a, b) => new Date(b.sentAt) - new Date(a.sentAt))[0];
      lead.lastJobAt = new Date().toISOString();
      lead.lastJobValue = amount;
      const job = {
        id: newId('job'),
        businessId: req.business.id,
        leadId: lead.id,
        followupId: latest?.id || null,
        service: lead.service,
        amount,
        completedAt: new Date().toISOString(),
      };
      store.jobs.push(job);
      if (latest) {
        latest.outcome = 'won';
        latest.recoveredAmount = amount;
        latest.status = 'won';
      }
      logEvent(store, req.business.id, 'recovered', `${lead.name} booked ${lead.service} — $${amount.toLocaleString('en-US')} recovered.`, {
        leadId: lead.id,
        amount,
      });
      return { lead, job, amount };
    }

    if (body.stage === 'lost') {
      const latest = store.followups
        .filter((f) => f.leadId === lead.id && f.sentAt)
        .sort((a, b) => new Date(b.sentAt) - new Date(a.sentAt))[0];
      if (latest && latest.outcome === 'pending') latest.outcome = 'lost';
      logEvent(store, req.business.id, 'lost', `${lead.name} marked lost (${lead.service}).`, { leadId: lead.id });
    }

    return { lead };
  });

  if (result.error) return res.status(result.status).json({ error: result.error });
  res.json(result);
});

app.post('/api/leads/:id/reply', (req, res) => {
  const result = mutate((store) => {
    const lead = store.leads.find((l) => l.id === req.params.id && l.businessId === req.business.id);
    if (!lead) return { error: 'Lead not found', status: 404 };
    const now = new Date().toISOString();
    lead.lastInboundAt = now;
    lead.lastContactAt = now;
    if (lead.stage === 'new') lead.stage = 'contacted';
    const latest = store.followups
      .filter((f) => f.leadId === lead.id && f.sentAt)
      .sort((a, b) => new Date(b.sentAt) - new Date(a.sentAt))[0];
    if (latest && !latest.repliedAt) {
      latest.repliedAt = now;
      latest.status = 'replied';
      latest.outcome = latest.outcome === 'pending' ? 'replied' : latest.outcome;
    }
    logEvent(store, req.business.id, 'replied', `${lead.name} replied to the follow-up about ${lead.service}.`, { leadId: lead.id });
    return { lead, followup: latest || null };
  });
  if (result.error) return res.status(result.status).json({ error: result.error });
  res.json(result);
});

app.post('/api/leads/import', (req, res) => {
  const csv = String(req.body?.csv || '');
  if (!csv.trim()) return res.status(400).json({ error: 'Paste CSV content or upload a file first' });
  const rows = parseCsv(csv);
  if (rows.length < 2) return res.status(400).json({ error: 'CSV needs a header row and at least one lead' });

  const header = rows[0].map((h) => h.trim().toLowerCase().replace(/[\s_-]+/g, ''));
  const pick = (row, ...names) => {
    for (const name of names) {
      const index = header.indexOf(name);
      if (index !== -1 && row[index] != null) return String(row[index]).trim();
    }
    return '';
  };
  const parseConsent = (value) => {
    const v = String(value || '').trim().toLowerCase();
    if (['yes', 'y', 'true', '1', 'opted_in', 'opt-in', 'opt in'].includes(v)) return 'opted_in';
    if (['no', 'n', 'false', '0', 'opted_out', 'opt-out', 'stop'].includes(v)) return 'opted_out';
    if (['customer', 'existing', 'existing_customer'].includes(v)) return 'existing_customer';
    return 'unknown';
  };

  let imported = 0;
  const skipped = [];
  mutate((store) => {
    for (const row of rows.slice(1)) {
      const name = pick(row, 'name', 'customername', 'customer', 'fullname', 'contact');
      if (!name) {
        skipped.push('Row without a name');
        continue;
      }
      const createdAtRaw = pick(row, 'createdat', 'created', 'date', 'leaddate');
      const createdAt = createdAtRaw && !Number.isNaN(new Date(createdAtRaw).getTime()) ? new Date(createdAtRaw).toISOString() : new Date().toISOString();
      const quoteAmount = Number(pick(row, 'quoteamount', 'quote', 'value', 'estimatedvalue', 'amount').replace(/[^0-9.]/g, '')) || 0;
      const consentStatus = parseConsent(pick(row, 'consent', 'optin', 'opt_in', 'marketingconsent', 'consented'));
      store.leads.push({
        id: newId('lead'),
        businessId: req.business.id,
        name: name.slice(0, 120),
        phone: pick(row, 'phone', 'mobile', 'phonenumber').slice(0, 40),
        email: pick(row, 'email', 'emailaddress').slice(0, 160),
        service: (pick(row, 'service', 'jobtype', 'service_type', 'job') || 'Service request').slice(0, 160),
        source: (pick(row, 'source', 'leadsource') || 'CSV import').slice(0, 80),
        stage: 'new',
        estimatedValue: quoteAmount,
        quoteAmount,
        quoteSentAt: null,
        createdAt,
        lastContactAt: null,
        lastInboundAt: null,
        lastJobAt: null,
        lastJobValue: 0,
        consent: { status: consentStatus, source: 'CSV import', capturedAt: new Date().toISOString() },
        notes: pick(row, 'notes', 'note', 'comments').slice(0, 1000),
        source_system: 'CSV import',
      });
      imported += 1;
    }
    logEvent(store, req.business.id, 'import', `${imported} leads imported from CSV.`);
  });

  res.json({ imported, skipped: skipped.length, total: imported + skipped.length });
});

/* ---------------------------------------------------------- followups */

app.get('/api/followups', (req, res) => {
  const data = scoped(req);
  const followups = data.followups
    .sort((a, b) => new Date(b.sentAt || b.createdAt) - new Date(a.sentAt || a.createdAt))
    .map((f) => {
      const lead = data.leads.find((l) => l.id === f.leadId);
      return { ...f, leadName: lead?.name || 'Unknown', service: lead?.service || '', leadStage: lead?.stage || null };
    });
  res.json({ followups, provider: providerStatus() });
});

app.post('/api/followups/:id/outcome', (req, res) => {
  const { outcome, amount } = req.body || {};
  if (!['replied', 'won', 'lost'].includes(outcome)) return res.status(400).json({ error: 'Outcome must be replied, won or lost' });

  const result = mutate((store) => {
    const followup = store.followups.find((f) => f.id === req.params.id && f.businessId === req.business.id);
    if (!followup) return { error: 'Follow-up not found', status: 404 };
    const lead = store.leads.find((l) => l.id === followup.leadId);
    const now = new Date().toISOString();
    followup.outcome = outcome;
    followup.status = outcome;

    if (outcome === 'replied') {
      followup.repliedAt = now;
      if (lead) lead.lastInboundAt = now;
      logEvent(store, req.business.id, 'replied', `${lead?.name || 'Customer'} replied to the follow-up.`, { leadId: followup.leadId });
    }
    if (outcome === 'won') {
      const value = Number(amount) || Number(lead?.quoteAmount) || Number(lead?.estimatedValue) || 0;
      followup.recoveredAmount = value;
      if (lead) {
        lead.stage = 'won';
        lead.lastJobAt = now;
        lead.lastJobValue = value;
      }
      store.jobs.push({
        id: newId('job'),
        businessId: req.business.id,
        leadId: followup.leadId,
        followupId: followup.id,
        service: lead?.service || 'Service job',
        amount: value,
        completedAt: now,
      });
      logEvent(store, req.business.id, 'recovered', `${lead?.name || 'Customer'} booked ${lead?.service || 'the job'} — $${value.toLocaleString('en-US')} recovered.`, {
        leadId: followup.leadId,
        amount: value,
      });
    }
    if (outcome === 'lost') {
      if (lead) lead.stage = 'lost';
      logEvent(store, req.business.id, 'lost', `${lead?.name || 'Customer'} declined the follow-up.`, { leadId: followup.leadId });
    }
    return { followup };
  });

  if (result.error) return res.status(result.status).json({ error: result.error });
  res.json(result);
});

/* ----------------------------------------------------------- settings */

app.patch('/api/settings', (req, res) => {
  const body = req.body || {};
  const result = mutate((store) => {
    const business = store.businesses.find((b) => b.id === req.business.id);
    if (!business) return { error: 'Business not found', status: 404 };
    if (body.name !== undefined) business.name = String(body.name).trim().slice(0, 80) || business.name;
    if (body.agentName !== undefined) business.agentName = String(body.agentName).trim().slice(0, 40) || business.agentName;
    if (body.phone !== undefined) business.phone = String(body.phone).trim().slice(0, 40);
    if (body.city !== undefined) business.city = String(body.city).trim().slice(0, 60);
    if (body.industry !== undefined) business.industry = String(body.industry).trim().slice(0, 40);
    if (body.automationEnabled !== undefined) business.automationEnabled = Boolean(body.automationEnabled);
    if (body.avgJobValue !== undefined) business.avgJobValue = Math.max(0, Number(body.avgJobValue) || 0);
    if (body.plan !== undefined) {
      const plan = PLANS.find((p) => p.id === body.plan);
      if (plan) {
        business.plan = plan.id;
        business.subscriptionMonthly = plan.monthly;
      }
    }
    if (body.quietHours) {
      const start = Number(body.quietHours.start);
      const end = Number(body.quietHours.end);
      if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start < 24 && end > start && end <= 24) {
        business.quietHours = { start, end };
      }
    }
    if (body.rules) {
      const rules = { ...business.rules };
      for (const key of ['firstResponseHours', 'quoteFollowUpDays', 'dormantDays', 'replySilenceDays', 'maxTouches']) {
        const value = Number(body.rules[key]);
        if (Number.isFinite(value) && value > 0) rules[key] = Math.round(value);
      }
      business.rules = rules;
    }
    return { business };
  });
  if (result.error) return res.status(result.status).json({ error: result.error });
  res.json(result);
});

/* ------------------------------------------------------- CSV + static */

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => String(cell).trim() !== ''));
}

const dist = path.join(ROOT, 'client', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist, { index: false }));
  app.get(/^(?!\/api|\/u\/).*/, (req, res) => {
    res.sendFile(path.join(dist, 'index.html'));
  });
} else {
  app.get('/', (req, res) => res.type('text').send('Client build missing. Run npm run build.'));
}

/* --------------------------------------------------------- automation */

const AUTOMATION_INTERVAL_MS = Number(process.env.AUTOMATION_INTERVAL_MS || 60000);

async function runAutomation() {
  const store = get();
  for (const business of store.businesses) {
    if (!business.automationEnabled) continue;
    if (!isWithinSendWindow(new Date(), business.quietHours)) continue;

    const leads = store.leads.filter((l) => l.businessId === business.id);
    const followups = store.followups.filter((f) => f.businessId === business.id);
    const opportunities = detectOpportunities({ business, leads, followups }).filter((o) => o.eligible);
    let sentThisTick = 0;

    for (const opportunity of opportunities) {
      if (sentThisTick >= 2) break;
      const lead = leads.find((l) => l.id === opportunity.leadId);
      if (!lead) continue;
      const leadFollowups = followups.filter((f) => f.leadId === lead.id);
      const lastTouch = leadFollowups.filter((f) => f.sentAt).map((f) => new Date(f.sentAt).getTime()).sort((a, b) => b - a)[0];
      if (lastTouch && Date.now() - lastTouch < 20 * 60 * 60 * 1000) continue;
      const gate = checkSendable({ business, lead, opportunity, followupCount: leadFollowups.length });
      if (!gate.ok) continue;

      const draft = draftFollowUp({ business, lead, opportunity, channel: gate.channel });
      const result = await deliver({ channel: gate.channel, to: draft.to, subject: draft.subject, body: draft.body });
      if (!result.ok) continue;

      mutate((s) => {
        const target = s.leads.find((l) => l.id === lead.id);
        const sentAt = new Date().toISOString();
        s.followups.push({
          id: newId('fu'),
          businessId: business.id,
          leadId: lead.id,
          ruleId: opportunity.ruleId,
          channel: gate.channel,
          subject: draft.subject,
          body: draft.body,
          to: draft.to,
          status: 'sent',
          provider: result.provider,
          simulated: result.simulated,
          providerRef: result.ref,
          createdAt: sentAt,
          sentAt,
          repliedAt: null,
          outcome: 'pending',
          recoveredAmount: 0,
          automatic: true,
        });
        target.lastContactAt = sentAt;
        logEvent(s, business.id, 'sent', `Automation chased ${lead.name} about ${lead.service} (${opportunity.ruleLabel.toLowerCase()}).`, {
          leadId: lead.id,
          amount: opportunity.recoverable,
        });
      });
      sentThisTick += 1;
    }
  }
}

let automationTimer = null;
if (process.env.DISABLE_AUTOMATION !== '1') {
  automationTimer = setInterval(() => {
    runAutomation().catch((error) => console.error('[automation]', error.message));
  }, AUTOMATION_INTERVAL_MS);
  automationTimer.unref?.();
}

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`RecoverFlow listening on 0.0.0.0:${PORT}`);
  console.log(`Demo login: ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
});

export { app, server, buildDashboard, parseCsv };
