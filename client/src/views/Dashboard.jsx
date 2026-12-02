import React, { useState } from 'react';
import { money, timeAgo, CONSENT_LABELS, CONSENT_TONE } from '../api.js';
import { Stat, Badge, Bars, Banner, Empty } from '../components.jsx';
import SendModal from '../SendModal.jsx';

const EVENT_ICON = {
  recovered: '💵',
  sent: '✈',
  replied: '↩',
  scan: '◈',
  import: '⇧',
  consent: '⚖',
  lead: '＋',
  lost: '×',
};

export default function Dashboard({ dash, notify, reload, onNavigate }) {
  const [sending, setSending] = useState(null);

  if (!dash) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', padding: '80px 0' }}>
        <div className="spinner" />
      </div>
    );
  }

  const { business, plan, kpis, trend, opportunities, recentFollowups, recoveredJobs, events, provider } = dash;
  const simulated = provider?.mode !== 'live-sms';

  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <h1>Revenue recovered</h1>
          <p>
            {business.name} · {business.city || 'Your service area'} · Plan: {plan.name} ({money(plan.monthly)}/mo)
          </p>
        </div>
        <div className="head-actions">
          <button className="btn" onClick={() => onNavigate('recovery')} type="button">
            Review queue
          </button>
          <button className="btn btn-primary" onClick={() => onNavigate('leads')} type="button">
            Import leads
          </button>
        </div>
      </header>

      {simulated ? (
        <Banner tone="warn">
          <strong>Simulation mode.</strong> Follow-ups are drafted, sent and attributed inside RecoverFlow, but no real SMS
          leaves the system yet. Add your Twilio credentials in Settings to go live.{' '}
          <button className="link" onClick={() => onNavigate('settings')} type="button">
            Open settings →
          </button>
        </Banner>
      ) : (
        <Banner tone="ok">
          <strong>Live SMS connected</strong> via {provider.from}. Every send is logged against the lead and the job it wins.
        </Banner>
      )}

      {business.automationEnabled ? null : (
        <Banner tone="info">
          <strong>Automation is paused.</strong> {kpis.eligible} leads are waiting on a follow-up worth{' '}
          {money(kpis.pipelineAtRisk)}. Send them yourself from the recovery queue, or switch automation on in Settings.
        </Banner>
      )}

      <div className="grid-4">
        <Stat
          label="Recovered (30 days)"
          value={money(kpis.recovered30)}
          tone="brand"
          foot={`${kpis.jobsRecovered30} jobs won back · ${money(kpis.recoveredAll)} all time`}
        />
        <Stat
          label="Revenue at risk"
          value={money(kpis.pipelineAtRisk)}
          foot={`${kpis.eligible} leads ready to chase · ${kpis.blocked} blocked`}
        />
        <Stat
          label="Follow-ups sent"
          value={kpis.followupsSent}
          foot={`${kpis.replies} replies · ${kpis.replyRate}% reply rate`}
        />
        <Stat
          label="Follow-up win rate"
          value={`${kpis.conversionRate}%`}
          foot={`${kpis.converted} jobs recovered from follow-ups`}
        />
      </div>

      <div className="grid-main">
        <div className="stack">
          <section className="card">
            <div className="card-head">
              <div>
                <h3>Recovered revenue by week</h3>
                <div className="card-sub">Jobs won after a RecoverFlow follow-up</div>
              </div>
              <Badge tone="green">ROI {kpis.roi}×</Badge>
            </div>
            <Bars data={trend} format={(value) => money(value)} />
            <div className="chart-foot">
              At {money(plan.monthly)}/month, RecoverFlow returned{' '}
              <strong>{money(kpis.recovered30)}</strong> over the last 30 days — about{' '}
              <strong>{kpis.roi}×</strong> the subscription.
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <h3>Waiting for a follow-up</h3>
                <div className="card-sub">Forgotten leads and estimates RecoverFlow found in your pipeline</div>
              </div>
              <button className="btn btn-sm" onClick={() => onNavigate('recovery')} type="button">
                See all {kpis.eligible}
              </button>
            </div>

            {opportunities.length === 0 ? (
              <Empty title="Nothing is slipping away right now.">
                <div>Every open lead has been followed up within your cadence. New ones appear here automatically.</div>
              </Empty>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Customer</th>
                      <th>Why it is stuck</th>
                      <th className="num">Value</th>
                      <th>Consent</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {opportunities.map((opportunity) => (
                      <tr key={opportunity.leadId}>
                        <td>
                          <div className="cell-strong">{opportunity.leadName}</div>
                          <div className="cell-sub">{opportunity.service}</div>
                        </td>
                        <td>
                          <Badge tone="amber">{opportunity.ruleShort}</Badge>
                          <div className="cell-sub">
                            {opportunity.detail} · {opportunity.daysIdle}d idle
                          </div>
                        </td>
                        <td className="num">{money(opportunity.recoverable)}</td>
                        <td>
                          <Badge tone={CONSENT_TONE[opportunity.consent] || 'slate'}>
                            {CONSENT_LABELS[opportunity.consent] || 'Unknown'}
                          </Badge>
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
        </div>

        <div className="stack">
          <section className="card">
            <div className="card-head">
              <div>
                <h3>Recent activity</h3>
                <div className="card-sub">Everything RecoverFlow did</div>
              </div>
            </div>
            <div className="feed">
              {events.length === 0 ? <div className="muted">No activity yet.</div> : null}
              {events.map((event) => (
                <div className="feed-item" key={event.id}>
                  <span className={`feed-icon${event.kind === 'recovered' ? ' green' : ''}`}>
                    {EVENT_ICON[event.kind] || '•'}
                  </span>
                  <div>
                    <div className="feed-text">{event.message}</div>
                    <div className="feed-time">{timeAgo(event.at)}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <h3>Jobs won back</h3>
                <div className="card-sub">Attributed to a specific follow-up</div>
              </div>
            </div>
            {recoveredJobs.length === 0 ? (
              <div className="muted">No recovered jobs yet.</div>
            ) : (
              <div className="jobs">
                {recoveredJobs.map((job) => (
                  <div className="job-row" key={job.id}>
                    <div>
                      <div className="cell-strong">{job.leadName}</div>
                      <div className="cell-sub">
                        {job.service} · {timeAgo(job.completedAt)}
                      </div>
                    </div>
                    <div className="job-amount">{money(job.amount)}</div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <h3>Latest follow-ups</h3>
                <div className="card-sub">Message-level detail</div>
              </div>
            </div>
            {recentFollowups.length === 0 ? (
              <div className="muted">Nothing sent yet.</div>
            ) : (
              <div className="feed">
                {recentFollowups.map((followup) => (
                  <div className="feed-item" key={followup.id}>
                    <span className="feed-icon">{followup.channel === 'sms' ? '✆' : '✉'}</span>
                    <div>
                      <div className="feed-text">
                        {followup.leadName} · <span className="muted">{followup.service}</span>
                      </div>
                      <div className="feed-time">
                        {timeAgo(followup.sentAt)} · {followup.outcome}
                        {followup.simulated ? ' · simulated' : ''}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {sending ? (
        <SendModal
          leadId={sending.id}
          leadName={sending.name}
          notify={notify}
          onClose={() => setSending(null)}
          onSent={reload}
        />
      ) : null}
    </div>
  );
}
