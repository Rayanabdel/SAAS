import test from 'node:test';
import assert from 'node:assert/strict';

import {
  evaluateLead,
  detectOpportunities,
  summarizeOpportunities,
  consentAllows,
  isWithinSendWindow,
  daysSince,
} from '../recovery.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-02-01T15:00:00.000Z');
const ago = (days) => new Date(NOW.getTime() - days * DAY).toISOString();
const hoursAgo = (hours) => new Date(NOW.getTime() - hours * 60 * 60 * 1000).toISOString();

const BUSINESS = {
  id: 'biz_1',
  name: 'Northline Plumbing & Drain',
  avgJobValue: 650,
  rules: { firstResponseHours: 24, quoteFollowUpDays: 3, dormantDays: 270, replySilenceDays: 5, maxTouches: 3 },
};

function lead(overrides = {}) {
  return {
    id: 'lead_1',
    businessId: 'biz_1',
    name: 'Dana Whitfield',
    phone: '(512) 555-0198',
    email: 'dana@example.com',
    service: 'Water heater replacement',
    stage: 'new',
    estimatedValue: 0,
    quoteAmount: 0,
    quoteSentAt: null,
    createdAt: hoursAgo(30),
    lastContactAt: null,
    lastInboundAt: null,
    lastJobAt: null,
    lastJobValue: 0,
    consent: { status: 'opted_in', source: 'Web form', capturedAt: ago(2) },
    ...overrides,
  };
}

function followup(id, leadId, daysAgo) {
  return { id, leadId, sentAt: ago(daysAgo), channel: 'sms', outcome: 'pending' };
}

test('flags a quote request nobody answered', () => {
  const opportunity = evaluateLead({ lead: lead(), business: BUSINESS, followups: [], now: NOW });
  assert.ok(opportunity, 'expected an opportunity');
  assert.equal(opportunity.ruleId, 'unanswered_lead');
  assert.equal(opportunity.eligible, true);
  assert.equal(opportunity.channel, 'sms');
  assert.equal(opportunity.daysIdle, 1);
});

test('does not flag a fresh lead that is still inside the first-response window', () => {
  const opportunity = evaluateLead({
    lead: lead({ createdAt: hoursAgo(4) }),
    business: BUSINESS,
    followups: [],
    now: NOW,
  });
  assert.equal(opportunity, null);
});

test('flags an estimate that went quiet and values it from the quote', () => {
  const opportunity = evaluateLead({
    lead: lead({ stage: 'quoted', quoteSentAt: ago(6), quoteAmount: 2200, lastContactAt: ago(6) }),
    business: BUSINESS,
    followups: [],
    now: NOW,
  });
  assert.equal(opportunity.ruleId, 'stale_quote');
  assert.equal(opportunity.recoverable, 2200);
  assert.match(opportunity.detail, /\$2,200/);
  assert.equal(opportunity.eligible, true);
});

test('a recently followed-up estimate is not re-queued immediately', () => {
  const opportunity = evaluateLead({
    lead: lead({ stage: 'quoted', quoteSentAt: ago(6), quoteAmount: 2200, lastContactAt: ago(1) }),
    business: BUSINESS,
    followups: [followup('fu_1', 'lead_1', 1)],
    now: NOW,
  });
  assert.equal(opportunity, null);
});

test('blocks sends when consent was never captured', () => {
  const opportunity = evaluateLead({
    lead: lead({ consent: { status: 'unknown', source: 'CSV import', capturedAt: ago(3) } }),
    business: BUSINESS,
    followups: [],
    now: NOW,
  });
  assert.equal(opportunity.eligible, false);
  assert.match(opportunity.blockedReason, /Consent not captured/);
  assert.equal(opportunity.consent, 'unknown');
});

test('never queues a customer who opted out', () => {
  const opportunity = evaluateLead({
    lead: lead({ consent: { status: 'opted_out', source: 'STOP reply', capturedAt: ago(1) } }),
    business: BUSINESS,
    followups: [],
    now: NOW,
  });
  assert.equal(opportunity.eligible, false);
  assert.match(opportunity.blockedReason, /opted out/i);
});

test('stops after the touch limit and hands the lead back to a human', () => {
  const opportunity = evaluateLead({
    lead: lead(),
    business: BUSINESS,
    followups: [followup('a', 'lead_1', 3), followup('b', 'lead_1', 2), followup('c', 'lead_1', 1)],
    now: NOW,
  });
  assert.equal(opportunity.touches, 3);
  assert.equal(opportunity.eligible, false);
  assert.match(opportunity.blockedReason, /Touch limit reached \(3\/3\)/);
});

test('flags a quiet thread and a past customer due for service', () => {
  const ghosted = evaluateLead({
    lead: lead({ stage: 'contacted', createdAt: ago(20), lastContactAt: ago(9), lastInboundAt: ago(8) }),
    business: BUSINESS,
    followups: [],
    now: NOW,
  });
  assert.equal(ghosted.ruleId, 'ghosted_thread');

  const dormant = evaluateLead({
    lead: lead({ stage: 'won', createdAt: ago(400), lastJobAt: ago(300), lastJobValue: 900 }),
    business: BUSINESS,
    followups: [],
    now: NOW,
  });
  assert.equal(dormant.ruleId, 'dormant_customer');
  assert.equal(dormant.recoverable, 900);
  assert.equal(dormant.eligible, true);
});

test('ignores leads that are already won, booked or lost', () => {
  for (const stage of ['booked', 'lost']) {
    const opportunity = evaluateLead({ lead: lead({ stage }), business: BUSINESS, followups: [], now: NOW });
    assert.equal(opportunity, null, `stage ${stage} should not be queued`);
  }
});

test('detection scopes to one business and puts sendable leads first', () => {
  const leads = [
    lead({ id: 'lead_blocked', consent: { status: 'unknown' } }),
    lead({ id: 'lead_ready' }),
    lead({ id: 'lead_other_biz', businessId: 'biz_2' }),
  ];
  const opportunities = detectOpportunities({ business: BUSINESS, leads, followups: [], now: NOW });

  assert.equal(opportunities.length, 2);
  assert.equal(opportunities[0].leadId, 'lead_ready');
  assert.equal(opportunities[0].eligible, true);
  assert.equal(opportunities[1].leadId, 'lead_blocked');
});

test('summary counts only sendable leads as recoverable revenue', () => {
  const leads = [
    lead({ id: 'a', estimatedValue: 1000 }),
    lead({ id: 'b', estimatedValue: 500, consent: { status: 'opted_out' } }),
  ];
  const summary = summarizeOpportunities(detectOpportunities({ business: BUSINESS, leads, followups: [], now: NOW }));
  assert.deepEqual(summary, { total: 2, eligible: 1, blocked: 1, recoverable: 1000, blockedValue: 500 });
});

test('consent helpers only allow opted-in and existing customers', () => {
  assert.equal(consentAllows({ consent: { status: 'opted_in' } }), true);
  assert.equal(consentAllows({ consent: { status: 'existing_customer' } }), true);
  assert.equal(consentAllows({ consent: { status: 'unknown' } }), false);
  assert.equal(consentAllows({ consent: { status: 'opted_out' } }), false);
  assert.equal(consentAllows({}), false);
});

test('quiet hours block sends outside the business window', () => {
  assert.equal(isWithinSendWindow(new Date('2026-02-01T09:30:00'), { start: 8, end: 20 }), true);
  assert.equal(isWithinSendWindow(new Date('2026-02-01T21:30:00'), { start: 8, end: 20 }), false);
  assert.equal(isWithinSendWindow(new Date('2026-02-01T03:00:00'), { start: 8, end: 20 }), false);
});

test('daysSince handles missing and invalid dates safely', () => {
  assert.equal(daysSince(null, NOW), Infinity);
  assert.equal(daysSince('not-a-date', NOW), Infinity);
  assert.equal(Math.round(daysSince(ago(5), NOW)), 5);
});
