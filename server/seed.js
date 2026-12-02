import crypto from 'node:crypto';
import { hashPassword } from './auth.js';

/**
 * Demo dataset for a mid-size plumbing company.
 * Everything is relative to "now" so the demo always looks live:
 * forgotten leads, a stale estimate, an opted-out customer, and jobs that
 * were actually recovered by follow-ups.
 */

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const DEMO_BUSINESS_ID = 'biz_demo';
export const DEMO_EMAIL = 'demo@recoverflow.app';
export const DEMO_PASSWORD = 'demo1234';

const LEADS = [
  {
    key: 'dana', name: 'Dana Whitfield', phone: '+15125550114', email: 'dana.whitfield@example.com',
    service: 'Water heater replacement', source: 'Website form', stage: 'new', estimatedValue: 1850,
    createdH: 72, consent: 'opted_in', consentSource: 'Web form checkbox',
    notes: 'Form note: "No hot water since Sunday, two kids at home."',
  },
  {
    key: 'marcus', name: 'Marcus Bell', phone: '+15125550188', email: 'marcus.bell@example.com',
    service: 'Sewer line inspection', source: 'Google Ads', stage: 'new', estimatedValue: 1200,
    createdH: 30, consent: 'opted_in', consentSource: 'Web form checkbox',
    notes: 'Clicked the "sewer smell" ad. Nothing sent back yet.',
  },
  {
    key: 'priya', name: 'Priya Raman', phone: '+15125550162', email: 'priya.raman@example.com',
    service: 'Bathroom remodel rough-in', source: 'Referral', stage: 'quoted', estimatedValue: 4200,
    quoteAmount: 4200, quoteSentD: 6, lastContactD: 6, createdD: 14,
    consent: 'existing_customer', consentSource: 'Prior job, 2023',
    notes: 'Referred by the Nguyens. Big ticket, went silent after the estimate.',
  },
  {
    key: 'tom', name: 'Tom Alvarez', phone: '+15125550133', email: 'tom.alvarez@example.com',
    service: 'Slab leak detection and repair', source: 'Website form', stage: 'quoted', estimatedValue: 6800,
    quoteAmount: 6800, quoteSentD: 9, lastContactD: 4, createdD: 21,
    consent: 'opted_in', consentSource: 'Web form checkbox',
    notes: 'One follow-up already went out. No reply.',
  },
  {
    key: 'grace', name: 'Grace Okafor', phone: '+15125550145', email: 'grace.okafor@example.com',
    service: 'Main drain cleaning', source: 'Phone call', stage: 'quoted', estimatedValue: 320,
    quoteAmount: 320, quoteSentD: 7, lastContactD: 6, createdD: 9,
    consent: 'opted_in', consentSource: 'Verbal on call, logged by dispatch',
    notes: 'Small job but she manages three rental units.',
  },
  {
    key: 'luis', name: 'Luis Ferreira', phone: '+15125550197', email: 'luis.ferreira@example.com',
    service: 'Whole-home repipe', source: 'Google Ads', stage: 'quoted', estimatedValue: 9500,
    quoteAmount: 9500, quoteSentD: 14, lastContactD: 14, createdD: 26,
    consent: 'opted_in', consentSource: 'Web form checkbox',
    notes: 'Largest open estimate. Never followed up once.',
  },
  {
    key: 'ken', name: 'Ken Doyle', phone: '+15125550101', email: 'ken.doyle@example.com',
    service: 'Water heater flush', source: 'Repeat customer', stage: 'won', estimatedValue: 640,
    lastJobValue: 640, lastJobD: 305, createdD: 720,
    consent: 'existing_customer', consentSource: 'Paid invoice, 2024',
    notes: 'Pays on time, books every year. Nothing sent in ten months.',
  },
  {
    key: 'sandra', name: 'Sandra Pike', phone: '+15125550120', email: 'sandra.pike@example.com',
    service: 'Main line rooter service', source: 'Referral', stage: 'won', estimatedValue: 520,
    lastJobValue: 520, lastJobD: 402, createdD: 900,
    consent: 'existing_customer', consentSource: 'Paid invoice, 2024',
    notes: 'Old customer from the south side.',
  },
  {
    key: 'ruth', name: 'Ruth Nakamura', phone: '+15125550176', email: 'ruth.nakamura@example.com',
    service: 'Toilet replacement', source: 'Website form', stage: 'new', estimatedValue: 480,
    createdD: 5, consent: 'opted_out', consentSource: 'Replied STOP on 12 Mar',
    notes: 'Opted out of text messages. Call only if she reaches out.',
  },
  {
    key: 'aaron', name: 'Aaron Cole', phone: '+15125550152', email: 'aaron.cole@example.com',
    service: 'Under-sink leak repair', source: 'Phone call', stage: 'contacted', estimatedValue: 1500,
    createdD: 12, lastContactD: 9, lastInboundD: 8,
    consent: 'opted_in', consentSource: 'Web form checkbox',
    notes: 'Replied "let me check with my wife" and then nothing.',
  },
  {
    key: 'nicole', name: 'Nicole Tran', phone: '+15125550166', email: 'nicole.tran@example.com',
    service: 'Garbage disposal swap', source: 'Website form', stage: 'new', estimatedValue: 260,
    createdH: 2, consent: 'opted_in', consentSource: 'Web form checkbox',
    notes: 'Brand new request — still inside the 24h response window.',
  },
  {
    key: 'bill', name: 'Bill Hansen', phone: '+15125550139', email: 'bill.hansen@example.com',
    service: 'Water softener install', source: 'Google Ads', stage: 'lost', estimatedValue: 1400,
    quoteAmount: 1400, quoteSentD: 25, createdD: 33,
    consent: 'opted_in', consentSource: 'Web form checkbox',
    notes: 'Went with a competitor on price.',
  },
  {
    key: 'emma', name: 'Emma Ruiz', phone: '+15125550181', email: 'emma.ruiz@example.com',
    service: 'Sewer camera inspection', source: 'Website form', stage: 'quoted', estimatedValue: 890,
    quoteAmount: 890, quoteSentD: 12, lastContactD: 4, createdD: 18,
    consent: 'opted_in', consentSource: 'Web form checkbox',
    notes: 'Three follow-ups already sent with no reply — needs a call.',
  },
  {
    key: 'dev', name: 'Dev Patel', phone: '+15125550190', email: 'dev.patel@example.com',
    service: 'Tankless water heater quote', source: 'Facebook lead ad', stage: 'new', estimatedValue: 2750,
    createdH: 40, consent: 'unknown', consentSource: 'Imported from Facebook — no opt-in recorded',
    notes: 'Imported lead. Consent was never captured, so we cannot text him yet.',
  },
  {
    key: 'chris', name: 'Chris Vaughn', phone: '+15125550124', email: 'chris.vaughn@example.com',
    service: 'Partial repipe', source: 'Referral', stage: 'booked', estimatedValue: 2100,
    quoteAmount: 2100, quoteSentD: 5, lastContactD: 4, createdD: 16,
    consent: 'opted_in', consentSource: 'Web form checkbox',
    notes: 'Booked for Thursday 9am. Follow-up already did its job.',
  },
  {
    key: 'rachel', name: 'Rachel Mendez', phone: '+15125550110', email: 'rachel.mendez@example.com',
    service: 'Water heater replacement', source: 'Website form', stage: 'won', estimatedValue: 2400,
    quoteAmount: 2400, quoteSentD: 12, lastContactD: 9, lastJobD: 6, lastJobValue: 2400, createdD: 19,
    consent: 'opted_in', consentSource: 'Web form checkbox',
    notes: 'Recovered: estimate sat for six days until the follow-up landed.',
  },
  {
    key: 'owen', name: 'Owen Bradley', phone: '+15125550157', email: 'owen.bradley@example.com',
    service: 'Main sewer line replacement', source: 'Google Ads', stage: 'won', estimatedValue: 3900,
    quoteAmount: 3900, quoteSentD: 19, lastContactD: 16, lastJobD: 13, lastJobValue: 3900, createdD: 26,
    consent: 'opted_in', consentSource: 'Web form checkbox',
    notes: 'Recovered: one reminder turned a dead estimate into a $3,900 job.',
  },
  {
    key: 'simone', name: 'Simone Clarke', phone: '+15125550171', email: 'simone.clarke@example.com',
    service: 'Sump pump installation', source: 'Referral', stage: 'won', estimatedValue: 1150,
    quoteAmount: 1150, quoteSentD: 26, lastContactD: 23, lastJobD: 20, lastJobValue: 1150, createdD: 34,
    consent: 'existing_customer', consentSource: 'Referral, opted in by text',
    notes: 'Recovered: was going to "think about it" until the nudge.',
  },
  {
    key: 'victor', name: 'Victor Salas', phone: '+15125550143', email: 'victor.salas@example.com',
    service: 'Kitchen drain repipe', source: 'Website form', stage: 'won', estimatedValue: 2200,
    quoteAmount: 2200, quoteSentD: 33, lastContactD: 30, lastJobD: 27, lastJobValue: 2200, createdD: 40,
    consent: 'opted_in', consentSource: 'Web form checkbox',
    notes: 'Recovered: booked two days after the estimate reminder.',
  },
  {
    key: 'hannah', name: 'Hannah Boyd', phone: '+15125550135', email: 'hannah.boyd@example.com',
    service: 'Tankless water heater upgrade', source: 'Google Ads', stage: 'won', estimatedValue: 3100,
    quoteAmount: 3100, quoteSentD: 40, lastContactD: 37, lastJobD: 34, lastJobValue: 3100, createdD: 47,
    consent: 'opted_in', consentSource: 'Web form checkbox',
    notes: 'Recovered: first follow-up of the month.',
  },
];

const TOUCHES = [
  { key: 'tom', sentD: 4, ruleId: 'stale_quote', channel: 'sms', status: 'sent' },
  { key: 'grace', sentD: 6, ruleId: 'stale_quote', channel: 'sms', status: 'sent' },
  { key: 'emma', sentD: 10, ruleId: 'stale_quote', channel: 'sms', status: 'sent' },
  { key: 'emma', sentD: 6, ruleId: 'stale_quote', channel: 'sms', status: 'sent' },
  { key: 'emma', sentD: 4, ruleId: 'stale_quote', channel: 'sms', status: 'sent' },
  { key: 'aaron', sentD: 10, ruleId: 'ghosted_thread', channel: 'sms', status: 'replied', repliedD: 8 },
  { key: 'chris', sentD: 4, ruleId: 'stale_quote', channel: 'sms', status: 'replied', repliedD: 3 },
  { key: 'rachel', sentD: 9, ruleId: 'stale_quote', channel: 'sms', status: 'won', repliedD: 8, jobD: 6, amount: 2400 },
  { key: 'owen', sentD: 16, ruleId: 'stale_quote', channel: 'sms', status: 'won', repliedD: 15, jobD: 13, amount: 3900 },
  { key: 'simone', sentD: 23, ruleId: 'stale_quote', channel: 'sms', status: 'won', repliedD: 22, jobD: 20, amount: 1150 },
  { key: 'victor', sentD: 30, ruleId: 'stale_quote', channel: 'sms', status: 'won', repliedD: 29, jobD: 27, amount: 2200 },
  { key: 'hannah', sentD: 37, ruleId: 'stale_quote', channel: 'sms', status: 'won', repliedD: 36, jobD: 34, amount: 3100 },
];

const BODY_SMS = 'Hi there, this is Marco at Northline Plumbing & Drain following up. Reply STOP to opt out.';

export function seedDemo(db) {
  if (db.businesses.some((b) => b.id === DEMO_BUSINESS_ID)) return false;

  const now = Date.now();
  const at = (days) => new Date(now - days * DAY).toISOString();
  const atH = (hours) => new Date(now - hours * HOUR).toISOString();

  const business = {
    id: DEMO_BUSINESS_ID,
    name: 'Northline Plumbing & Drain',
    industry: 'plumbing',
    city: 'Austin, TX',
    agentName: 'Marco',
    phone: '(512) 555-0142',
    plan: 'growth',
    subscriptionMonthly: 199,
    // Demo starts with automation paused so the recovery queue is visible and
    // the owner can review each message before anything goes out.
    automationEnabled: false,
    demo: true,
    quietHours: { start: 8, end: 20 },
    rules: { firstResponseHours: 24, quoteFollowUpDays: 3, dormantDays: 270, replySilenceDays: 5, maxTouches: 3 },
    avgJobValue: 650,
    createdAt: at(180),
  };

  db.businesses.push(business);
  db.users.push({
    id: 'usr_demo',
    email: DEMO_EMAIL,
    passwordHash: hashPassword(DEMO_PASSWORD),
    businessId: DEMO_BUSINESS_ID,
    name: 'Marco Delgado',
    role: 'owner',
    createdAt: at(180),
  });

  const byKey = new Map();
  for (const def of LEADS) {
    const lead = {
      id: `lead_${def.key}`,
      businessId: DEMO_BUSINESS_ID,
      name: def.name,
      phone: def.phone,
      email: def.email,
      service: def.service,
      source: def.source,
      stage: def.stage,
      estimatedValue: def.estimatedValue || 0,
      quoteAmount: def.quoteAmount || 0,
      quoteSentAt: def.quoteSentD != null ? at(def.quoteSentD) : null,
      createdAt: def.createdH != null ? atH(def.createdH) : at(def.createdD ?? 10),
      lastContactAt: def.lastContactD != null ? at(def.lastContactD) : null,
      lastInboundAt: def.lastInboundD != null ? at(def.lastInboundD) : null,
      lastJobAt: def.lastJobD != null ? at(def.lastJobD) : null,
      lastJobValue: def.lastJobValue || 0,
      consent: {
        status: def.consent,
        source: def.consentSource,
        capturedAt: at(def.createdD ?? 3),
      },
      notes: def.notes,
      source_system: 'ServiceTitan (CSV import)',
    };
    db.leads.push(lead);
    byKey.set(def.key, lead);
  }

  for (const touch of TOUCHES) {
    const lead = byKey.get(touch.key);
    if (!lead) continue;
    const sentAt = at(touch.sentD);
    db.followups.push({
      id: `fu_${crypto.randomBytes(5).toString('hex')}`,
      businessId: DEMO_BUSINESS_ID,
      leadId: lead.id,
      ruleId: touch.ruleId,
      channel: touch.channel,
      subject: `${business.name}: following up on your ${lead.service}`,
      body: BODY_SMS,
      status: touch.status,
      provider: 'simulation',
      simulated: true,
      providerRef: `sim_${crypto.randomBytes(5).toString('hex')}`,
      createdAt: sentAt,
      sentAt,
      repliedAt: touch.repliedD != null ? at(touch.repliedD) : null,
      outcome: touch.status === 'won' ? 'won' : touch.status === 'replied' ? 'replied' : 'pending',
      recoveredAmount: touch.amount || 0,
    });

    if (touch.jobD != null) {
      db.jobs.push({
        id: `job_${crypto.randomBytes(5).toString('hex')}`,
        businessId: DEMO_BUSINESS_ID,
        leadId: lead.id,
        followupId: db.followups[db.followups.length - 1].id,
        service: lead.service,
        amount: touch.amount,
        completedAt: at(touch.jobD),
      });
    }
  }

  const events = [
    { type: 'recovered', message: 'Rachel Mendez accepted the $2,400 water heater quote after one reminder.', amount: 2400, leadId: 'lead_rachel', at: at(6) },
    { type: 'sent', message: 'Reminder sent to Emma Ruiz about the $890 sewer camera estimate.', leadId: 'lead_emma', at: at(4) },
    { type: 'recovered', message: 'Owen Bradley booked the $3,900 main line replacement.', amount: 3900, leadId: 'lead_owen', at: at(13) },
    { type: 'replied', message: 'Chris Vaughn replied and booked for Thursday 9am.', leadId: 'lead_chris', at: at(3) },
    { type: 'scan', message: 'Recovery scan found 9 forgotten leads worth $28,340.', at: at(1) },
  ];
  for (const event of events) {
    db.events.push({ id: `evt_${crypto.randomBytes(5).toString('hex')}`, businessId: DEMO_BUSINESS_ID, ...event });
  }
  db.events.sort((a, b) => new Date(b.at) - new Date(a.at));

  return true;
}
