// Single-company scheduling only. No fallback to the old shared cron key.
const jobKeys = {
  watch: "GMAIL_WATCH_CRON_SECRET",
  followups: "FOLLOWUP_CRON_SECRET",
  delivery: "FOLLOWUP_DISPATCH_SECRET",
  import: "CCS_SYNC_TOKEN",
  mirror: "CCS_ATTIO_MIRROR_TOKEN",
  webhook: "GMAIL_WEBHOOK_SECRET",
} as const;

// Reject accidental reuse, including during a partial rotation. A missing
// unrelated job must not prevent running an independently configured import.
export function jobKey(job: keyof typeof jobKeys): string | undefined {
  const key = jobKeys[job];
  const value = Deno.env.get(key);
  if (!value || !/^[!-~]+$/.test(value) || value.includes(",")) return;
  const reserved = [...Object.values(jobKeys), "OUTREACH_CRON_SECRET", "ATTIO_ACCESS_TOKEN",
    "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_ANON_KEY", "GMAIL_CLIENT_SECRET", "MAILBOX_ENCRYPTION_KEY"];
  if (reserved.some(other => other !== key && Deno.env.get(other) === value)) return;
  return value;
}
