/**
 * RecoverFlow recovery engine.
 *
 * Finds money a home-service business is already losing: quote requests nobody
 * answered, estimates that went quiet, threads that died, and past customers who
 * have not been asked back. Every opportunity carries a consent decision so the
 * UI (and the sender) can never silently message someone who has not agreed.
 */

const DAY = 24 * 60 * 60 * 1000;

export const RULE_PRIORITY = ['unanswered_lead', 'stale_quote', 'ghosted_thread', 'dropped_conversation', 'dormant_customer'];

export const RULE_META = {
  unanswered_lead: {
    label: 'Quote request never answered',
    short: 'Unanswered',
    why: 'A customer asked for a quote and nobody has replied yet.',
  },
  stale_quote: {
    label: 'Estimate sent, no response',
    short: 'Stale estimate',
    why: 'An estimate is sitting with the customer and no follow-up went out.',
  },
  ghosted_thread: {
    label: 'Customer went quiet mid-thread',
    short: 'Went quiet',
    why: 'The customer replied, then the conversation stopped without a booking.',
  },
  dropped_conversation: {
    label: 'Spoke once, never scheduled',
    short: 'Never scheduled',
    why: 'A phone conversation happened but the job was never put on the calendar.',
  },
  dormant_customer: {
    label: 'Past customer due for service',
    short: 'Past customer',
    why: 'A paying customer from a previous job has not been contacted in months.',
  },
};

export const CONSENT_LABELS = {
  opted_in: 'Opted in',
  existing_customer: 'Existing customer',
  unknown: 'Consent not captured',
  opted_out: 'Opted out',
};

export function daysSince(iso, now = new Date()) {
  if (!iso) return Infinity;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return Infinity;
  return (now.getTime() - then) / DAY;
}

export function hoursSince(iso, now = new Date()) {
  return daysSince(iso, now) * 24;
}

export function consentAllows(lead) {
  const status = lead?.consent?.status;
  return status === 'opted_in' || status === 'existing_customer';
}

/** Quiet hours are local business hours; sending outside them is queued instead. */
export function isWithinSendWindow(date = new Date(), quietHours = { start: 8, end: 20 }) {
  const hour = date.getHours();
  const start = Number.isFinite(quietHours?.start) ? quietHours.start : 8;
  const end = Number.isFinite(quietHours?.end) ? quietHours.end : 20;
  return hour >= start && hour < end;
}

function touchCount(followups, leadId, afterIso) {
  return followups.filter(
    (f) => f.leadId === leadId && f.sentAt && (!afterIso || new Date(f.sentAt) > new Date(afterIso)),
  ).length;
}

function lastTouchAt(followups, leadId) {
  const sent = followups.filter((f) => f.leadId === leadId && f.sentAt).map((f) => new Date(f.sentAt).getTime());
  return sent.length ? new Date(Math.max(...sent)) : null;
}

function pickChannel(lead) {
  if (lead.phone) return 'sms';
  if (lead.email) return 'email';
  return null;
}

/**
 * Score one lead. Returns null when there is nothing to recover.
 * `eligible` is false when a guardrail (consent, touch cap, missing channel)
 * blocks the send — the opportunity is still surfaced so the owner can act.
 */
export function evaluateLead({ lead, business, followups, now = new Date() }) {
  const rules = { firstResponseHours: 24, quoteFollowUpDays: 3, dormantDays: 270, replySilenceDays: 5, maxTouches: 3, ...(business.rules || {}) };
  if (lead.stage === 'lost' || lead.stage === 'booked') return null;
  if (lead.stage === 'won' && !lead.lastJobAt) return null;

  const touches = touchCount(followups, lead.id);
  const lastTouch = lastTouchAt(followups, lead.id);
  const matches = [];

  if ((lead.stage === 'new' || lead.stage === 'contacted') && !lead.lastContactAt) {
    const age = hoursSince(lead.createdAt, now);
    if (age >= rules.firstResponseHours) {
      matches.push({ ruleId: 'unanswered_lead', days: age / 24, detail: `Quote request sat unanswered for ${Math.floor(age / 24)} days.` });
    }
  }

  if (lead.quoteSentAt && ['quoted', 'contacted'].includes(lead.stage)) {
    const sinceQuote = daysSince(lead.quoteSentAt, now);
    const sinceTouch = lastTouch ? daysSince(lastTouch.toISOString(), now) : sinceQuote;
    if (sinceQuote >= rules.quoteFollowUpDays && sinceTouch >= rules.quoteFollowUpDays) {
      matches.push({
        ruleId: 'stale_quote',
        days: sinceQuote,
        detail: `$${Number(lead.quoteAmount || 0).toLocaleString('en-US')} estimate sent ${Math.floor(sinceQuote)} days ago with no reply.`,
      });
    }
  }

  if (lead.lastInboundAt && lead.stage !== 'won' && daysSince(lead.lastInboundAt, now) >= rules.replySilenceDays) {
    matches.push({
      ruleId: 'ghosted_thread',
      days: daysSince(lead.lastInboundAt, now),
      detail: `Customer replied ${Math.floor(daysSince(lead.lastInboundAt, now))} days ago, then the thread stopped.`,
    });
  }

  if (lead.stage === 'contacted' && lead.lastContactAt && !lead.quoteSentAt && daysSince(lead.lastContactAt, now) >= 7) {
    matches.push({
      ruleId: 'dropped_conversation',
      days: daysSince(lead.lastContactAt, now),
      detail: `Called ${Math.floor(daysSince(lead.lastContactAt, now))} days ago, never put on the calendar.`,
    });
  }

  if (lead.stage === 'won' && lead.lastJobAt && daysSince(lead.lastJobAt, now) >= rules.dormantDays) {
    matches.push({
      ruleId: 'dormant_customer',
      days: daysSince(lead.lastJobAt, now),
      detail: `Last job ${Math.floor(daysSince(lead.lastJobAt, now))} days ago — due for service.`,
    });
  }

  if (!matches.length) return null;
  matches.sort((a, b) => RULE_PRIORITY.indexOf(a.ruleId) - RULE_PRIORITY.indexOf(b.ruleId));
  const primary = matches[0];

  const recoverable = Number(
    lead.quoteAmount || lead.estimatedValue || lead.lastJobValue || business.avgJobValue || 0,
  );

  const channel = pickChannel(lead);
  let eligible = true;
  let blockedReason = null;
  if (!consentAllows(lead)) {
    eligible = false;
    blockedReason =
      lead.consent?.status === 'opted_out'
        ? 'Customer opted out — do not contact'
        : 'Consent not captured — needs a recorded opt-in';
  } else if (!channel) {
    eligible = false;
    blockedReason = 'No phone number or email on file';
  } else if (touches >= rules.maxTouches) {
    eligible = false;
    blockedReason = `Touch limit reached (${touches}/${rules.maxTouches}) — needs a phone call`;
  }

  return {
    leadId: lead.id,
    leadName: lead.name,
    ruleId: primary.ruleId,
    ruleLabel: RULE_META[primary.ruleId].label,
    ruleShort: RULE_META[primary.ruleId].short,
    why: RULE_META[primary.ruleId].why,
    detail: primary.detail,
    alsoMatched: matches.slice(1).map((m) => m.ruleId),
    daysIdle: Math.floor(primary.days),
    recoverable,
    service: lead.service,
    stage: lead.stage,
    channel,
    consent: lead.consent?.status || 'unknown',
    consentLabel: CONSENT_LABELS[lead.consent?.status] || 'Consent not captured',
    touches,
    maxTouches: rules.maxTouches,
    lastTouchAt: lastTouch ? lastTouch.toISOString() : null,
    eligible,
    blockedReason,
  };
}

export function detectOpportunities({ business, leads, followups, now = new Date() }) {
  return leads
    .filter((lead) => lead.businessId === business.id)
    .map((lead) =>
      evaluateLead({
        lead,
        business,
        followups: followups.filter((f) => f.leadId === lead.id),
        now,
      }),
    )
    .filter(Boolean)
    .sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.recoverable - a.recoverable);
}

export function summarizeOpportunities(opportunities) {
  const eligible = opportunities.filter((o) => o.eligible);
  const blocked = opportunities.filter((o) => !o.eligible);
  return {
    total: opportunities.length,
    eligible: eligible.length,
    blocked: blocked.length,
    recoverable: eligible.reduce((sum, o) => sum + o.recoverable, 0),
    blockedValue: blocked.reduce((sum, o) => sum + o.recoverable, 0),
  };
}
