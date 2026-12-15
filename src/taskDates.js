import {siteDate} from './projectInbox.js';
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

// Accept date columns only. Reject the whole selection on a bad line so
// that the displayed positions always match the original spreadsheet.
export function readTaskDates(text) {
  const lines=text.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n');
  const rows=[];
  for (const [index,line] of lines.entries()) {
    const fields=line.split(/[\t,]/).map(s=>s.trim());
    const due=readDate(fields[0]);
    const promised=fields[1]?.toLowerCase()==='window'?'window':readDate(fields[1]);
    if (fields.length>2 || !fields.some(Boolean) || due===false || promised===false)
      return {invalid:index+1,rows:[]};
    const callback=promised==='window'?{window:true}:promised?{day:promised}:null;
    rows.push({due,callback});
  }
  return {invalid:null,rows};
}
