// Single-company scheduling only. No fallback to the old shared cron key.
const jobKeys = {
  watch: 'GMAIL_WATCH_CRON_SECRET',
  followups: 'FOLLOWUP_CRON_SECRET',
  delivery: 'FOLLOWUP_DISPATCH_SECRET',
  import: 'CCS_SYNC_TOKEN',
  mirror: 'CCS_ATTIO_MIRROR_TOKEN',
  webhook: 'GMAIL_WEBHOOK_SECRET',
} as const;

const attioKeys = { project: 'ATTIO_PROJECT_TOKEN', lead: 'ATTIO_LEAD_TOKEN' } as const;

export function legacyAttioKey(purpose: keyof typeof attioKeys) {
  const name = attioKeys[purpose];
  const token = distinctSecret(name);
  const id = Deno.env.get(name + '_ID');
  const workspace = Deno.env.get('ATTIO_WORKSPACE_ID');
  const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
  if (
    !token || !workspace || !uuid.test(workspace) || !id || !uuid.test(id) || id === workspace ||
    id === Deno.env.get(attioKeys[purpose === 'lead' ? 'project' : 'lead'] + '_ID')
  ) return;
  return { token, id, workspace };
}

// Reject accidental reuse, including during a partial rotation. A missing
// unrelated job must not prevent running an independently configured import.
export function jobKey(job: keyof typeof jobKeys): string | undefined {
  return distinctSecret(jobKeys[job]);
}

const secrets = [
  ...Object.values(jobKeys),
  ...Object.values(attioKeys),
  'OUTREACH_CRON_SECRET',
  'ATTIO_ACCESS_TOKEN',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_ANON_KEY',
  'GMAIL_CLIENT_SECRET',
  'MAILBOX_ENCRYPTION_KEY',
];
const identifiers = [
  'GMAIL_CLIENT_ID', 'GMAIL_PUBSUB_TOPIC', 'ATTIO_WORKSPACE_ID',
  'ATTIO_PROJECT_TOKEN_ID', 'ATTIO_LEAD_TOKEN_ID', 'ATTIO_DEFAULT_OWNER_ID',
];

function distinctSecret(key: string) {
  const value = Deno.env.get(key);
  if (!value) return;
  if (key === 'MAILBOX_ENCRYPTION_KEY') {
    // The original UTF-8 bytes derive the mailbox key. Never normalise them.
    if (value.length < 32 || !value.trim()) return;
  } else if (!/^[!-~]+$/.test(value) || value.includes(',')) return;
  if ([...secrets, ...identifiers].some((other) => other !== key && Deno.env.get(other) === value)) return;
  return value;
}

// A public OAuth identifier appears in the browser; the topic goes to
// Google. Neither may contain a credential from another service.
export function legacyGmailKeys() {
  const clientId = distinctSecret('GMAIL_CLIENT_ID');
  const clientSecret = distinctSecret('GMAIL_CLIENT_SECRET');
  const encryption = distinctSecret('MAILBOX_ENCRYPTION_KEY');
  const topic = Deno.env.get('GMAIL_PUBSUB_TOPIC');
  if (!clientId || !clientSecret || !encryption ||
      (topic && !distinctSecret('GMAIL_PUBSUB_TOPIC'))) return;
  return {clientId, clientSecret, encryption, topic};
}
