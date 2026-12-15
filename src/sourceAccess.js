// Browser-only interpretation of a scoped sandbox response. Team preferences
// are independent. Never promote a test identity into access to live records.
const providers=['attio','gmail'];
const temporary=['waiting','returned','denied','paired'];
const statuses=[...temporary,'ready','busy'];
const ms=value=>Number.isSafeInteger(value) && value>=0;
const accepts=(state,allowed)=>state===undefined || allowed.includes(state);

export function validConnectionState(data,team,role) {
  if (!team || !['admin','member','viewer'].includes(role) ||
      data?.workspace!==team || data.role!==role || data.admin!==(role==='admin') ||
      !Array.isArray(data.available) || new Set(data.available).size!==data.available.length ||
      !data.available.every(item=>providers.includes(item)) ||
      !accepts(data.compareTestContact,[true,false])) return false;
  if (!data.admin && (data.available.length || data.compareTestContact!==undefined)) return false;
  for (const provider of providers) {
    const pairing=data[provider+'Pairing'];
    const remaining=data[provider+'RemainingMs'];
    const configured=data[provider+'ConfiguredMs'];
    const available=data.available.includes(provider);
    if (!data.admin && [pairing,remaining,configured].some(v=>v!==undefined)) return false;
    if (!accepts(pairing,statuses)) return false;
    if (pairing!==undefined && (available!==(pairing==='paired') || configured!==undefined)) return false;
    if (temporary.includes(pairing)) {
      if (!ms(remaining) || remaining>(pairing==='paired'?30:5)*60000) return false;
    } else if (remaining!==undefined) return false;
    if (configured!==undefined && (!ms(configured) || available!==(configured>0))) return false;
  }
  return true;
}

export function connectionLabel(enabled,pairing,expired) {
  if (expired) return 'Access expired';
  if (pairing==='paired') return 'Connected for this sign-in';
  if (enabled) return 'Configured';
  if (pairing==='denied') return 'Consent denied';
  if (pairing==='busy') return 'In use';
  if (pairing==='waiting') return 'Awaiting consent';
  if (pairing==='returned') return 'Confirmation required';
  if (pairing==='ready') return 'Ready to connect';
  return 'Not configured';
}

// A stale or slow response cannot extend a grant. Clock starts at request time.
export function verificationDeadline(start,paired,remaining,configured) {
  if (paired) {
    if (!ms(remaining) || remaining>1800000 || configured!==undefined) throw Error();
    return start+remaining;
  }
  if (remaining!==undefined || (configured!==undefined && !ms(configured))) throw Error();
  return configured===undefined ? undefined : start+configured;
}
