import { legacyOperator } from './legacy-boundary.js';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.110.7';

// Legacy Edge only. Server configuration, not JWT/user metadata or request
// input. A malformed or partially configured grant list permits nobody.
const grants = {
  project: 'SITEFINDER_LEGACY_PROJECT_OPERATORS',
  lead: 'SITEFINDER_LEGACY_LEAD_OPERATORS',
  mailbox: 'SITEFINDER_LEGACY_MAILBOX_OPERATORS',
  delivery: 'SITEFINDER_LEGACY_DELIVERY_OPERATORS',
} as const;
const accountId = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export function scopedOperator(user: unknown, scope: keyof typeof grants) {
  const operator = legacyOperator(user);
  if (!operator) return null;
  const ids = Deno.env.get(grants[scope])?.split(',');
  if (!ids || new Set(ids).size !== ids.length ||
      !ids.every(id => accountId.test(id))) return null;
  return ids.includes(operator.id) ? operator : null;
}

// Scheduled operations have no end-user session. Resolve the actual owner
// and the specific grant again immediately before acting on their behalf.
export async function currentOperator(db: SupabaseClient, id: unknown, scope:'mailbox'|'delivery') {
  if (typeof id !== 'string' || !accountId.test(id)) return null;
  try {
    const { data, error } = await db.auth.admin.getUserById(id);
    const approver = error ? null : scopedOperator(data.user, scope);
    return approver?.id === id ? approver : null;
  } catch {
    return null;
  }
}

export const currentApprover = (db:SupabaseClient, id:unknown) => currentOperator(db,id,'delivery');
