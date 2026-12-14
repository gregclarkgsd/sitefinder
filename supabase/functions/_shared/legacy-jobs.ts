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

function distinctSecret(key: string) {
  const value = Deno.env.get(key);
  if (!value || !/^[!-~]+$/.test(value) || value.includes(',')) return;
  const reserved = [
    ...Object.values(jobKeys),
    ...Object.values(attioKeys),
    'OUTREACH_CRON_SECRET',
    'ATTIO_ACCESS_TOKEN',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_ANON_KEY',
    'GMAIL_CLIENT_SECRET',
    'MAILBOX_ENCRYPTION_KEY',
  ];
  if (reserved.some((other) => other !== key && Deno.env.get(other) === value)) return;
  return value;
}
