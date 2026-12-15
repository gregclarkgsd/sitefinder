import {checkedConversationReference,siteDate,taskProjectIndex} from './projectInbox.js';
import {commitmentReview} from './commitmentReview.js';

// The task belongs to the team. A buyer promise can fall on either side
// of the team's deadline, even when no project reference is available.
export function taskDateReview(today,due,callback,disputed=false) {
  if (!siteDate(today) || (due!==null && !siteDate(due))) throw Error('Check the task dates.');
  const deadline=due===null?'undated':due<today?'overdue':due===today?'today':'later';
  const promise=disputed?'check':callback===null?null:
    commitmentReview({today,callback,taskDay:due}).state;
  return {deadline,callback:promise};
}

function readDate(value) {
  if (!value || value==='-') return null;
  const uk=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  const day=uk ? uk[3]+'-'+uk[2].padStart(2,'0')+'-'+uk[1].padStart(2,'0') : value;
  return siteDate(day) ?? false;
}

// Require an explicit CCS label in column three. Never interpret a bare
// number, task ID or name as a project. Preserve positions on every filter.
export function readTaskDates(text) {
  const lines=text.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n');
  const rows=[];
  for (const [index,line] of lines.entries()) {
    const fields=line.split(/[\t,]/).map(s=>s.trim());
    const due=readDate(fields[0]);
    const promised=fields[1]?.toLowerCase()==='window'?'window':readDate(fields[1]);
    const reference=fields[2];
    if (fields.length>3 || !fields.some(Boolean) || due===false || promised===false ||
        (reference && !/^CCS [1-9]\d{0,63}$/.test(reference)))
      return {invalid:index+1,rows:[]};
    const callback=promised==='window'?{window:true}:promised?{day:promised}:null;
    rows.push({due,callback,...(reference && {reference})});
  }
  return {invalid:null,rows};
}

// Compute from the current workspace every time. The local date selection
// never stores project data. Two rows for a site need not be the same buyer.
export function taskProjectRows(rows,projects) {
  const counts=new Map();
  for (const {reference} of rows)
    if (reference) counts.set(reference,(counts.get(reference) ?? 0)+1);
  let sites;
  if (counts.size) {
    try { sites=taskProjectIndex(projects); }
    catch { /* Dates remain useful when project links cannot be verified. */ }
  }
  return rows.map(({reference})=>{
    const candidate=reference && sites?.get(reference.slice(4));
    return {
      project:candidate && checkedConversationReference(candidate)===reference ? candidate : null,
      repeated:counts.get(reference)>1,
    };
  });
}
