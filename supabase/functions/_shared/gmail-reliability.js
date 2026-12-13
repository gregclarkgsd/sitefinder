export const MAX_GMAIL_HISTORY_PAGES = 10;

// PostgREST timestamptz or ISO UTC. Reject timezone-free and normalised
// impossible dates rather than letting Date.parse silently move the day.
function mailboxTime(value) {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:0\d|1[0-5]):[0-5]\d)$/.test(value)) return NaN;
  const day = value.slice(0,10);
  const date = new Date(day);
  if (!Number.isFinite(date.getTime()) || !date.toISOString().startsWith(day)) return NaN;
  return Date.parse(value);
}

// Outbound only. Leave 30s for the 25s submission deadline. Never convert
// history IDs to numbers: adjacent checkpoints may exceed JS safe integers.
export function replyTrackingCurrent(mailbox, now = Date.now()) {
  return mailbox?.last_error === null &&
    typeof mailbox.gmail_history_id === 'string' && /^[1-9]\d*$/.test(mailbox.gmail_history_id) &&
    mailboxTime(mailbox.connected_at) <= now &&
    mailboxTime(mailbox.watch_expiration) > now + 30_000;
}

function decimalHistoryId(value) {
  if (typeof value !== 'string' && !Number.isSafeInteger(value)) return '';
  const historyId = String(value || '').trim();
  if (!/^\d+$/.test(historyId)) return '';
  return historyId.replace(/^0+(?=\d)/, '');
}

export function buildGmailHistoryPath(startHistoryId, pageToken = '') {
  const historyId = decimalHistoryId(startHistoryId);
  if (!historyId) throw new Error('A valid Gmail history cursor is required');
  const params = new URLSearchParams({
    startHistoryId: historyId,
    maxResults: '500',
  });
  params.append('historyTypes', 'messageAdded');
  if (pageToken) params.set('pageToken', String(pageToken));
  return `/history?${params.toString()}`;
}

export function mergeHistoryMessageIds(existingIds, page) {
  const merged = [...existingIds];
  const seen = new Set(merged);
  if (page.history !== undefined && !Array.isArray(page.history))
    throw new Error('Invalid Gmail history page');
  for (const historyItem of page.history ?? []) {
    if (!Array.isArray(historyItem?.messagesAdded) || !historyItem.messagesAdded.length)
      throw new Error('Expected message additions in filtered Gmail history');
    for (const added of historyItem.messagesAdded) {
      const messageId = added?.message?.id;
      if (typeof messageId !== 'string' || !messageId || messageId.trim() !== messageId)
        throw new Error('Incomplete Gmail message addition');
      if (seen.has(messageId)) continue;
      seen.add(messageId);
      merged.push(messageId);
    }
  }
  return merged;
}

export function nextHistoryPageToken(
  page,
  pagesFetched,
  maxPages = MAX_GMAIL_HISTORY_PAGES,
) {
  const nextPageToken = page.nextPageToken === undefined ? '' : page.nextPageToken;
  if (typeof nextPageToken !== 'string' || nextPageToken.trim() !== nextPageToken)
    throw new Error('Invalid Gmail history continuation');
  if (nextPageToken && pagesFetched >= maxPages) {
    throw new Error(`Gmail history exceeded the safe ${maxPages}-page limit`);
  }
  return nextPageToken;
}

export function latestHistoryCursor(...values) {
  const historyIds = values.map(decimalHistoryId).filter(Boolean);
  if (!historyIds.length) throw new Error('Gmail did not return a valid history cursor');
  return historyIds.reduce((latest, candidate) => {
    if (candidate.length !== latest.length) {
      return candidate.length > latest.length ? candidate : latest;
    }
    return candidate > latest ? candidate : latest;
  });
}

// A push is a wake-up signal, not a checkpoint. Only a completed history
// traversal can supply the next position, and only after processing succeeds
// may the caller persist it against the unchanged mailbox and old cursor.
export async function readMailboxHistory(start, notification, fetchPage) {
  const initial = latestHistoryCursor(start);
  const required = latestHistoryCursor(initial, latestHistoryCursor(notification));
  let cursor = initial;
  let messageIds = [];
  let token = '';
  const visited = new Set();
  for (let pagesFetched = 1; ; pagesFetched++) {
    const page = await fetchPage(buildGmailHistoryPath(initial, token));
    const observed = latestHistoryCursor(page?.historyId);
    if (latestHistoryCursor(cursor, observed) !== observed)
      throw new Error('Gmail history moved backwards');
    cursor = observed;
    messageIds = mergeHistoryMessageIds(messageIds, page);
    for (const item of page.history ?? []) {
      const id = latestHistoryCursor(item.id);
      if (id === initial || latestHistoryCursor(id, initial) !== id ||
          latestHistoryCursor(id, cursor) !== cursor)
        throw new Error('Gmail history record outside requested range');
    }
    token = nextHistoryPageToken(page, pagesFetched);
    if (!token) {
      if (latestHistoryCursor(cursor, required) !== cursor)
        throw new Error('Gmail history has not reached the notification');
      return {messageIds, pagesFetched, nextCursor:cursor};
    }
    if (visited.has(token)) throw new Error('Repeated Gmail history continuation');
    visited.add(token);
  }
}

export function watchRenewalUpdate(watchResponse, updatedAt) {
  const expiration = Number(watchResponse?.expiration);
  if (!Number.isFinite(expiration) || expiration <= Date.parse(updatedAt)) {
    throw new Error('Gmail watch response did not include a valid future expiration');
  }
  return {
    watch_expiration: new Date(expiration).toISOString(),
    last_error: null,
    updated_at: updatedAt,
  };
}

export function initialWatchState(watchResponse, updatedAt) {
  return {
    ...watchRenewalUpdate(watchResponse, updatedAt),
    gmail_history_id: latestHistoryCursor(watchResponse?.historyId),
  };
}

export function inboundLeadStatus(currentStatus, detectedStatus) {
  return currentStatus === 'suppressed' ? 'suppressed' : detectedStatus;
}

export function classifyFollowupResponse(httpStatus, responseOk, body) {
  const emailSent = body?.email_sent === true
    ? true
    : body?.email_sent === false
      ? false
      : null;
  const reconciliationRequired = body?.reconciliation_required === true;
  const retrySafe = body?.retry_safe === true;
  const ok = Boolean(responseOk && body?.ok === true && emailSent === true
    && !reconciliationRequired && !retrySafe && !body?.error);
  const outcome = ok
    ? 'sent'
    : reconciliationRequired
      ? 'reconciliation_required'
      : Number(httpStatus) === 409
        ? 'conflict'
        : retrySafe
          ? 'retryable_failure'
          : 'failed';
  return {
    ok,
    http_status: Number(httpStatus) || 0,
    outcome,
    email_sent: emailSent,
    retry_safe: retrySafe,
    reconciliation_required: reconciliationRequired,
    ...(body?.error ? { error: String(body.error).slice(0, 1000) } : {}),
  };
}

export function classifyFollowupStateAfterInvocation(previousLead, currentLead) {
  const currentStatus = String(currentLead?.status || '');
  const previousStep = Number(previousLead?.follow_up_step || 0);
  const currentStep = Number(currentLead?.follow_up_step || 0);
  const previousMessageId = String(previousLead?.gmail_message_id || '');
  const currentMessageId = String(currentLead?.gmail_message_id || '');
  const sentStateObserved = currentStatus === 'sent'
    && currentStep > previousStep
    && Boolean(currentMessageId)
    && currentMessageId !== previousMessageId;
  const reconciliationRequired = currentStatus === 'reconciliation_required';

  return {
    ok: false,
    http_status: 0,
    outcome: reconciliationRequired
      ? 'reconciliation_required'
      : currentStatus === 'sending'
        ? 'send_in_progress'
        : sentStateObserved
          ? 'sent_state_observed'
          : 'invocation_unknown',
    email_sent: sentStateObserved ? true : null,
    retry_safe: false,
    reconciliation_required: reconciliationRequired,
  };
}

export function summariseFollowupResults(results, totalDue) {
  const attempted = results.length;
  const succeeded = results.filter(result => result.ok).length;
  const reconciliationRequired = results
    .filter(result => result.reconciliation_required)
    .length;
  const failed = attempted - succeeded;
  const deferred = Math.max(0, Number(totalDue || 0) - attempted);
  const ok = failed === 0 && deferred === 0;
  return {
    ok,
    partial: !ok && succeeded > 0,
    attempted,
    succeeded,
    failed,
    reconciliationRequired,
    deferred,
  };
}
