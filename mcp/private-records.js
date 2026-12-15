// Trusted human client only. One live selection per briefing. No source
// handle, URL or opening capability belongs to the shared day or MCP.
const correspondenceChannels=['deal','email','folder'];
const crmChannels=['company','person','project'];
export function privateRecordPicker(selectedTask,resolveLinks,expired) {
  let selection;
  return async function selectRecord(index,channel,adapter) {
    const token={};
    selection=token;
    const {active,read,present}=adapter ?? {};
    const crm=crmChannels.includes(channel);
    if ((!crm && !correspondenceChannels.includes(channel)) ||
        [active,read,present].some(fn=>typeof fn!=='function'))
      throw Error('Choose an authorised local record reader and presenter.');
    function discard() { if (selection===token) selection=undefined; }
    function current() {
      if (selection!==token) return false;
      try {
        if (active()===true && !expired() && selection===token) return true;
      } catch { /* Account checks fail closed. */ }
      discard();
      return false;
    }
    const unavailable={state:'unavailable',contact_authorised:false};
    if (!current()) return unavailable;
    const selected=await selectedTask(index);
    if (!current()) return unavailable;
    const links=resolveLinks(selected,crm,
      kind=>kind===channel && current() ? read(kind) : null,
      (record,until)=>current() && present(record,until)===true);
    if (!current()) return unavailable;
    const reference=selected.card.manual_reference;
    const state=()=>current() ? links.states?.[channel] ?? 'unknown' : 'unavailable';
    const initial=state();
    if (initial!=='verified') {
      discard();
      return {reference,state:initial,contact_authorised:false};
    }
    let busy=false;
    return {
      reference,contact_authorised:false,
      get state(){return state();},
      discard,
      // Call once from the local user's click. A task refresh can outlive
      // the view, so check the selection again before contacting the source.
      async open() {
        if (busy || state()!=='verified') return false;
        busy=true;
        try {
          await selectedTask(index);
          return state()==='verified' && links.open(channel);
        } finally { discard(); }
      },
    };
  };
}
