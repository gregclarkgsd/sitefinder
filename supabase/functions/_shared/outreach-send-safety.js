export function buildSendClaimState(
  lead,
  isFollowUp,
  followUpStep,
  actorId,
  claimedAt,
) {
  return {
    updates: {
      status: 'sending',
      send_claimed_at: claimedAt,
      send_error: null,
      follow_up_step: isFollowUp ? followUpStep : Number(lead.follow_up_step || 0),
      next_follow_up_at: null,
      updated_at: claimedAt,
      updated_by: actorId,
    },
    previous: {
      status: lead.status,
      sent_at: lead.sent_at || null,
      follow_up_step: Number(lead.follow_up_step || 0),
      next_follow_up_at: lead.next_follow_up_at || null,
    },
  };
}

export function buildSendClaimRelease(claim, actorId, releasedAt) {
  return {
    status: claim.previous.status,
    sent_at: claim.previous.sent_at,
    follow_up_step: claim.previous.follow_up_step,
    next_follow_up_at: claim.previous.next_follow_up_at,
    send_claimed_at: null,
    send_error: null,
    updated_at: releasedAt,
    updated_by: actorId,
  };
}

export function buildSendReconciliationState(
  claim,
  actorId,
  reconciledAt,
  error,
) {
  return {
    status: 'reconciliation_required',
    send_claimed_at: claim.claimedAt,
    send_error: String(error || 'Gmail send requires manual reconciliation').slice(0, 1000),
    updated_at: reconciledAt,
    updated_by: actorId,
  };
}

export function isUnknownGmailFailureStatus(status) {
  const numericStatus = Number(status);
  return numericStatus === 408 || numericStatus >= 500;
}

// Legacy only. The database owns sender, recipient, project and receipt
// policy. Never forward its audit payload (which can include other leads).
const londonDate = new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/London'});
const legacyLimit = 60;

function isTodayStart(start, now) {
  const today = londonDate.format(now);
  return Number.isFinite(start) && londonDate.format(start) === today &&
    londonDate.format(start - 1) !== today;
}

export async function legacyClearance(db, leadId, sender, now = Date.now) {
  try {
    const {data, error} = await db.rpc('phase3_presend_check', {
      p_lead_ids: [leadId], p_sender: sender, p_dry_run: false,
      p_caller: 'send-approved-outreach', p_other_sent_today: 0,
    });
    if (error || data?.pass !== true || data.dry_run !== false ||
        data.sender_email !== sender || data.batch_size !== 1 ||
        data.daily_cap !== legacyLimit || !Number.isSafeInteger(data.sent_today?.total) ||
        data.sent_today.total < 0 || data.sent_today.total >= legacyLimit ||
        !Array.isArray(data.reasons) || data.reasons.length !== 0 ||
        typeof data.london_day_start !== 'string') return null;
    const start = Date.parse(data.london_day_start);
    if (!isTodayStart(start, now())) return null;
    return new Date(start).toISOString();
  } catch {
    return null;
  }
}

// The aggregate check above deduplicates first touches. Independently
// count actual logged submissions after claiming, including follow-ups.
export async function legacyQuotaAvailable(db, sender, start, now = Date.now) {
  try {
    const {count, error} = await db.from('outreach_communications')
      .select('id', {count:'exact', head:true})
      .eq('direction','outbound').eq('channel','email').eq('status','sent')
      .eq('sender_email',sender).gte('occurred_at',start);
    // A future-dated receipt is conservatively counted. Never carry a
    // clearance across London midnight, including the two DST changes.
    return !error && Number.isSafeInteger(count) && count >= 0 && count < legacyLimit &&
      isTodayStart(Date.parse(start), now());
  } catch {
    return false;
  }
}

// The preflight count is not a reservation. Only the database can arbitrate
// across Edge instances. Never retry a lost response or disclose the ticket.
export async function reserveLegacyDispatch(db, claim, sender, start, actor, connectedAt, historyId, now = Date.now) {
  try {
    if (!isTodayStart(Date.parse(start), now())) return null;
    const {data,error} = await db.rpc('reserve_legacy_dispatch', {
      p_lead:claim.lead.id, p_claim:claim.claimedAt, p_version:claim.version,
      p_project:claim.lead.project_id, p_attio:claim.lead.attio_record_id, p_recipient:claim.lead.recipient_email,
      p_follow:claim.lead.follow_up_enabled, p_due:claim.previous.next_follow_up_at,
      p_sender:sender, p_day:start, p_actor:actor, p_connected:connectedAt, p_history:historyId,
    });
    return !error && typeof data==='string' &&
      /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(data) &&
      isTodayStart(Date.parse(start), now()) ? data : null;
  } catch {
    return null;
  }
}

export async function finishLegacyDispatch(db, ticket, message) {
  try {
    const {data,error} = await db.rpc('finish_legacy_dispatch',{p_ticket:ticket,p_message:message});
    return !error && data===true;
  } catch {
    return false;
  }
}
