import crypto from 'node:crypto';
import { get, mutate } from './store.js';
import { consentAllows } from './recovery.js';

/**
 * Follow-up copy + delivery.
 *
 * Copy is deterministic and personalised from the lead record — no external
 * model call is required, so the product works with zero credentials. Live SMS
 * uses Twilio when credentials are configured; otherwise every send is recorded
 * and clearly labelled as a simulation in the UI.
 */

function appSecret() {
  const db = get();
  if (!db.meta?.secret) {
    mutate((store) => {
      store.meta = store.meta || {};
      store.meta.secret = crypto.randomBytes(32).toString('hex');
    });
  }
  return get().meta.secret;
}

export function unsubscribeToken(leadId) {
  return crypto.createHmac('sha256', appSecret()).update(`unsub:${leadId}`).digest('hex').slice(0, 40);
}

export function verifyUnsubscribe(leadId, token) {
  const expected = unsubscribeToken(leadId);
  if (typeof token !== 'string' || token.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected));
}

export function providerStatus() {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  const smsLive = Boolean(sid && token && from);
  return {
    sms: { live: smsLive, provider: smsLive ? 'twilio' : 'simulation', from: smsLive ? from : null },
    email: { live: false, provider: 'simulation' },
    mode: smsLive ? 'live-sms' : 'simulation',
  };
}

function firstName(name = '') {
  return String(name).trim().split(/\s+/)[0] || 'there';
}

function money(value) {
  const n = Number(value || 0);
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

function lowerFirst(text = '') {
  if (!text) return 'the work';
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** Deterministic, rule-specific copy. Same inputs always produce the same draft. */
export function draftFollowUp({ business, lead, opportunity, channel }) {
  const first = firstName(lead.name);
  const agent = business.agentName || 'the team';
  const biz = business.name;
  const service = lowerFirst(lead.service);
  const amount = Number(lead.quoteAmount || 0);
  const rule = opportunity?.ruleId;
  let subject = `${biz}: following up on your ${lead.service || 'request'}`;
  let body = '';

  switch (rule) {
    case 'unanswered_lead':
      body =
        `Hi ${first}, this is ${agent} at ${biz}. You reached out about ${service} and I don't want to leave you hanging. ` +
        (amount
          ? `I can still honour the ${money(amount)} estimate we discussed. `
          : `We can usually get a tech out within 48 hours. `) +
        `Want me to hold a slot this week?`;
      break;
    case 'stale_quote':
      subject = `${biz}: your ${money(amount)} estimate is still open`;
      body =
        `Hi ${first}, ${agent} at ${biz} here. We sent over the ${money(amount)} estimate for ${service} and haven't heard back. ` +
        `If the price or timing is the issue, tell me which and I'll work with you — otherwise I'll close the file so it stops cluttering your inbox.`;
      break;
    case 'ghosted_thread':
      subject = `${biz}: still need a hand with ${service}?`;
      body =
        `Hi ${first}, ${agent} from ${biz}. We were mid-conversation about ${service} and it went quiet on our end too. ` +
        `Still something you need sorted? Reply with a day that works and I'll get it booked.`;
      break;
    case 'dropped_conversation':
      subject = `${biz}: picking up where we left off`;
      body =
        `Hi ${first}, ${agent} at ${biz}. We spoke about ${service} and I never got you on the schedule — that one's on me. ` +
        `Do you still want it looked at? I have openings this week.`;
      break;
    case 'dormant_customer':
      subject = `${biz}: time for your yearly ${service} check`;
      body =
        `Hi ${first}, ${agent} at ${biz}. It's been about a year since we handled the ${service} at your place. ` +
        `We're booking maintenance visits in your area and can take a look before a small issue turns into a big one. Want a slot?`;
      break;
    default:
      body = `Hi ${first}, ${agent} at ${biz} following up on your ${service} request. Do you still need a hand with it?`;
  }

  if (channel === 'sms') {
    body += ' Reply STOP to opt out.';
  } else {
    body +=
      `\n\n— ${agent}, ${biz}${business.phone ? ` · ${business.phone}` : ''}` +
      `\n\nYou're getting this because you asked ${biz} about ${service}. Unsubscribe: `;
  }

  return { channel, subject, body, to: channel === 'sms' ? lead.phone : lead.email, ruleId: rule || 'generic' };
}

/**
 * Guardrails that must pass before anything leaves the building.
 * Returns { ok, reason } so callers can surface a precise refusal.
 */
export function checkSendable({ business, lead, opportunity, followupCount, now = new Date() }) {
  if (!consentAllows(lead)) {
    return {
      ok: false,
      reason:
        lead.consent?.status === 'opted_out'
          ? 'Blocked: customer opted out of messages.'
          : 'Blocked: no recorded consent for this customer.',
    };
  }
  const channel = lead.phone ? 'sms' : lead.email ? 'email' : null;
  if (!channel) return { ok: false, reason: 'Blocked: no phone number or email on file.' };
  if (followupCount >= (business.rules?.maxTouches ?? 3)) {
    return { ok: false, reason: `Blocked: touch limit reached (${followupCount}/${business.rules?.maxTouches ?? 3}).` };
  }
  if (!opportunity) return { ok: false, reason: 'Blocked: nothing to recover on this lead right now.' };
  return { ok: true, channel };
}

/** Deliver a message. Returns { ok, simulated, provider, ref, error? }. */
export async function deliver({ channel, to, subject, body }) {
  const status = providerStatus();
  if (channel === 'sms' && status.sms.live) {
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const auth = Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64');
    try {
      const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: 'POST',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ To: to, From: process.env.TWILIO_FROM_NUMBER, Body: body }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) return { ok: false, simulated: false, provider: 'twilio', error: payload?.message || `HTTP ${response.status}` };
      return { ok: true, simulated: false, provider: 'twilio', ref: payload.sid || null };
    } catch (error) {
      return { ok: false, simulated: false, provider: 'twilio', error: error.message };
    }
  }
  return { ok: true, simulated: true, provider: 'simulation', ref: `sim_${crypto.randomBytes(6).toString('hex')}` };
}

/** Unsubscribe page body for the public GET route. */
export function unsubscribePage({ business, lead, done }) {
  const title = done ? 'You are unsubscribed' : 'Unsubscribe';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>
body{margin:0;font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#f6f7f9;color:#0f172a;display:grid;place-items:center;min-height:100vh}
.card{background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:32px;max-width:460px;box-shadow:0 10px 30px rgba(15,23,42,.06)}
h1{font-size:20px;margin:0 0 8px}p{color:#475569;line-height:1.55;margin:0 0 12px;font-size:14px}
.badge{display:inline-block;background:#ecfdf5;color:#047857;border-radius:999px;padding:4px 10px;font-size:12px;font-weight:600;margin-bottom:14px}
</style></head><body><div class="card"><div class="badge">${business.name}</div><h1>${title}</h1>
<p>${done ? `We will not send any more messages to ${lead.name}.` : 'This link is no longer valid.'}</p>
<p>You can still call ${business.name} directly${business.phone ? ` on ${business.phone}` : ''}.</p></div></body></html>`;
}
