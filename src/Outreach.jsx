import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock3,
  ExternalLink,
  Inbox,
  Mail,
  MessageCircle,
  MessageSquareText,
  Pencil,
  Phone,
  Plus,
  Send,
  ShieldCheck,
  ShieldX,
} from 'lucide-react';
import './outreach.css';
import { blockedRecipients, recordedAt } from './projectInbox.js';
import {
  canSendInitial,
  needsSenderReview,
  outreachFolderFor,
  outreachStatusGuidance,
  outreachStatusLabel,
  outreachTimelineFor,
} from './outreachState';

const formatDate = value => value
  ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  : 'Not yet';

const projectType = lead => lead.project_type || lead.project_name || 'New construction opportunity';

export function OutreachPage({ currentContact, leads, communications, suppressions, mailboxes = [], mailboxesLoading = false, mailboxError = '', connectMailbox, updateLead, approveAndSend, focusProjectId = '' }) {
  const [folder, setFolder] = useState('review');
  const [selectedId, setSelectedId] = useState(null);
  const [editing, setEditing] = useState(false);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [editSnapshot, setEditSnapshot] = useState({ subject: '', body: '' });
  const [draftSaving, setDraftSaving] = useState(false);
  const [draftNotice, setDraftNotice] = useState('');
  const [draftError, setDraftError] = useState('');
  const [saving, setSaving] = useState(false);
  const [followUp, setFollowUp] = useState(false);
  const [senderEmail, setSenderEmail] = useState('');
  const [notice, setNotice] = useState('');
  const [noticeKind, setNoticeKind] = useState('success');
  const handledFocusProjectId = useRef('');

  const suppressionEmails = useMemo(
    () => blockedRecipients(leads,suppressions),
    [leads,suppressions],
  );
  const isSuppressed = lead => suppressionEmails.has(lead?.recipient_email?.trim().toLowerCase());
  const folderFor = lead => outreachFolderFor(lead,!isSuppressed(lead) && currentContact(lead));
  const groups = {review:[], ready:[], waiting:[], followup:[]};
  for (const lead of leads) groups[folderFor(lead)].push(lead);
  const folders = [
    { id: 'review', label: 'Needs review', icon: Inbox },
    { id: 'ready', label: 'Ready to send', icon: Send },
    { id: 'waiting', label: 'Waiting for reply', icon: MessageCircle },
    { id: 'followup', label: 'Review follow-up', icon: Clock3 },
  ].map(item => ({...item,count:groups[item.id].length}));
  const visible = groups[folder];
  const selected = leads.find(lead => lead.id === selectedId) || visible[0] || null;
  const projectCommunications = selected
    ? communications.filter(item => item.project_id === selected.project_id)
    : [];
  const suppressed = isSuppressed(selected);
  const selectedMailbox = mailboxes.find(mailbox => mailbox.mailbox_email === senderEmail) || null;
  const initialSendEligible = canSendInitial(selected);
  const contactHeld = (initialSendEligible || ['sent','followup_due'].includes(selected?.status)) && !currentContact(selected);
  const timeline = selected ? outreachTimelineFor(selected) : [];
  const crmStep = timeline.find(item => item.id === 'attio');

  useEffect(() => {
    if (!selected) return;
    setSelectedId(selected.id);
    const nextSubject = selected.email_subject || `Painting and spray support for ${selected.project_name}`;
    const nextBody = (selected.email_body || `Hi ${selected.recipient_name?.split(' ')[0] || 'there'},\n\nI came across ${selected.project_name} and wanted to introduce GSD Decorating.\n\nWe are a specialist painting, decorating and spray contractor supporting main contractors across London and the South. We would welcome the opportunity to price the relevant packages for this project.\n\nWould it be useful if I sent over a short capability summary and examples of similar work?\n\nKind regards,\nSam Ward\nGSD Decorating`).replaceAll('\\n', '\n');
    setSubject(nextSubject);
    setBody(nextBody);
    setEditSnapshot({ subject: nextSubject, body: nextBody });
    // Legacy queued rows default to true; that is not a person's decision.
    setFollowUp(false);
    setEditing(false);
    setNotice('');
    setNoticeKind('success');
    setDraftNotice('');
    setDraftError('');
  }, [selected?.id]);

  useEffect(() => {
    if (!selected) return;
    const assignedMailbox = mailboxes.find(mailbox => mailbox.mailbox_email === selected.sender_email);
    setSenderEmail(assignedMailbox?.mailbox_email || '');
  }, [selected?.id, selected?.sender_email, mailboxes]);

  useEffect(() => {
    if (!focusProjectId) {
      handledFocusProjectId.current = '';
      return;
    }
    if (handledFocusProjectId.current === focusProjectId) return;
    const focusedLead = leads.find(lead => lead.project_id === focusProjectId);
    if (!focusedLead) return;
    handledFocusProjectId.current = focusProjectId;
    setFolder(folderFor(focusedLead));
    setSelectedId(focusedLead.id);
  }, [focusProjectId, leads]);

  const saveLead = async changes => {
    if (!selected) return false;
    const ok = await updateLead(selected, changes);
    return ok;
  };

  const beginEditing = () => {
    setEditSnapshot({ subject, body });
    setDraftNotice('');
    setDraftError('');
    setEditing(true);
  };

  const cancelEditing = () => {
    setSubject(editSnapshot.subject);
    setBody(editSnapshot.body);
    setDraftNotice('');
    setDraftError('');
    setEditing(false);
  };

  const persistDraft = async () => {
    if (!selected) return;
    setDraftSaving(true);
    setDraftNotice('');
    setDraftError('');
    let ok;
    try {
      ok = await saveLead({
        status: 'queued',
        approved_at: null,
        approved_by: null,
        follow_up_enabled: false,
        email_subject: subject,
        email_body: body,
      });
    } catch {
      setDraftError('Save not confirmed. Copy your edits and refresh before trying again.');
      return;
    } finally {
      setDraftSaving(false);
    }
    if (!ok) {
      setDraftError('The draft could not be saved. Your edits are still on screen; check the connection and try again.');
      return;
    }
    setEditSnapshot({ subject, body });
    setFollowUp(false);
    setEditing(false);
    setDraftNotice('Draft saved.');
  };

  const approve = async () => {
    if (!selected || !initialSendEligible || contactHeld || suppressed) {
      setNoticeKind('error');
      setNotice('This outreach status is not eligible for an initial email.');
      return;
    }
    setSaving(true);
    const changes = {
      status: 'approved',
      approved_at: new Date().toISOString(),
      email_subject: subject,
      email_body: body,
      follow_up_enabled: followUp,
      sender_email: senderEmail,
    };
    let result;
    try {
      result = approveAndSend
        ? await approveAndSend(selected, changes)
        : { ok: await updateLead(selected, changes), sent: false };
    } catch {
      setNoticeKind('error');
      setNotice('The approval result is unknown. Do not retry. Refresh and check the project and Gmail first.');
      return;
    } finally {
      setSaving(false);
    }
    if (result?.approved || result?.ok) {
      setFolder(result.reconciliationRequired || result.crmReviewRequired ? 'review' : result.sent ? 'waiting' : 'ready');
      setSelectedId(selected.id);
    }
    if (result?.ok) {
      setNoticeKind('success');
      setNotice(result.sent
        ? followUp ? 'Email sent. Follow-ups requested.' : 'Email sent. No automatic follow-ups requested.'
        : 'Approved safely. This email is ready, but it will not send until the GSD mailbox connection is enabled.');
      setEditing(false);
    } else {
      setNoticeKind('error');
      setNotice(result?.error || 'The email was not sent. The approved draft remains safely in the queue.');
    }
  };

  return <section className="outreach-page outreach-inbox">
    <div className="outreach-heading">
      <div>
        <h1>Sales Outreach Agent</h1>
        <p>Review and send personalised project outreach from your connected GSD mailbox.</p>
      </div>
      <div className="outreach-heading-actions">
        <a href="https://app.woodpecker.co/" target="_blank" rel="noreferrer">Bulk campaign? Use Woodpecker <ExternalLink size={14}/></a>
        <div className="sender-state mailbox-summary">
          <Mail size={17}/>
          <div><span>Connected GSD mailboxes</span><strong>{mailboxesLoading ? 'Checking…' : `${mailboxes.length} available`}</strong><small>Choose the sender on each project</small></div>
          <button type="button" onClick={connectMailbox}><Plus size={14}/> Add</button>
        </div>
      </div>
    </div>

    {mailboxError && <div className="mailbox-error" role="alert"><ShieldX size={17}/><span>{mailboxError}</span></div>}

    <div className="outreach-workspace">
      <aside className="outreach-sidebar" aria-label="Outreach folders">
        <nav aria-label="Outreach status folders">
          {folders.map(item => {
            const Icon = item.icon;
            return <button key={item.id} disabled={saving || draftSaving} aria-current={folder === item.id ? 'page' : undefined} className={folder === item.id ? 'active' : ''} onClick={() => { setFolder(item.id); setSelectedId(null); }}>
              <Icon size={19}/><span>{item.label}</span><b>{item.count}</b>
            </button>;
          })}
        </nav>
        <div className="conversation-label">Projects</div>
        <div className="conversation-list" aria-label={`Projects in ${folders.find(item => item.id === folder)?.label || folder}`}>
          {visible.length === 0
            ? <p>No projects in this folder.</p>
            : visible.map(lead => <button key={lead.id} disabled={saving || draftSaving} aria-current={selected?.id === lead.id ? 'true' : undefined} className={selected?.id === lead.id ? 'active' : ''} onClick={() => setSelectedId(lead.id)}>
              <i/>
              <span><strong>{lead.company_name || lead.project_name}</strong><small>{needsSenderReview(lead) ? 'Check sender · ' : ''}{lead.project_name}</small></span>
              <time>{new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short' }).format(new Date(lead.updated_at || lead.created_at))}</time>
            </button>)}
        </div>
      </aside>

      <section className="outreach-detail" aria-label="Selected outreach project">
        {!selected
          ? <div className="outreach-empty"><Mail/><h2>Nothing needs attention here</h2><p>New SiteFinder opportunities will appear automatically.</p></div>
          : <>
            <header className="outreach-project-head">
              <div><h2>{selected.company_name || selected.project_name}</h2><p>{selected.project_name} · CCS {selected.project_id.replace('site', '')}</p></div>
              <small>Updated {formatDate(selected.updated_at || selected.created_at)}</small>
            </header>

            <div className="outreach-timeline" role="list" aria-label="Outreach progress">
              {timeline.map(item => {
                const TimelineIcon = item.state === 'complete' ? CheckCircle2 : item.state === 'error' ? ShieldX : Clock3;
                const isDate = typeof item.detail === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(item.detail);
                return <div className={`timeline-${item.state}`} role="listitem" key={item.id}><TimelineIcon size={21}/><strong>{item.label}</strong><small>{isDate ? formatDate(item.detail) : item.detail}</small></div>;
              })}
            </div>

            <div className="outreach-project-facts">
              <div><span>Project</span><strong>{projectType(selected)}</strong></div>
              <div><span>Company</span><strong>{selected.company_name || 'Not published'}</strong></div>
              <div><span>Best contact</span><strong>{selected.recipient_name || 'Site contact'}</strong></div>
              <div><span>CRM status</span><strong className={crmStep.state === 'complete' ? 'positive' : ''}>{crmStep.state === 'pending' ? 'Project sync pending' : crmStep.label}</strong></div>
            </div>

            <section className="email-draft">
              <div className="email-draft-title">
                <h3>Email draft</h3>
                {!editing && initialSendEligible && <button disabled={saving} aria-expanded="false" onClick={beginEditing}><Pencil size={14}/> Edit</button>}
              </div>
              <div className="email-address-line">
                <label className="sender-picker">From:
                  <select value={senderEmail} onChange={event => setSenderEmail(event.target.value)} disabled={saving || mailboxesLoading || mailboxes.length === 0 || Boolean(selected.gmail_message_id)}>
                    {mailboxes.length > 0 && <option value="">Choose a mailbox</option>}
                    {mailboxes.length === 0
                      ? <option value="">No mailbox connected</option>
                      : mailboxes.map(mailbox => <option key={mailbox.mailbox_email} value={mailbox.mailbox_email}>{mailbox.display_name ? `${mailbox.display_name} — ` : ''}{mailbox.mailbox_email}</option>)}
                  </select>
                </label>
                <span>To: <strong>{selected.recipient_email || 'No email available'}</strong></span>
                {initialSendEligible && selected.recipient_email && !suppressed && !contactHeld && <em><ShieldCheck size={14}/> Available</em>}
              </div>
              <label>Subject<input value={subject} onChange={event => setSubject(event.target.value)} readOnly={!editing}/></label>
              <label>Message<textarea rows="10" value={body} onChange={event => setBody(event.target.value)} readOnly={!editing}/></label>
              {editing && <div className="edit-actions">
                <button type="button" disabled={draftSaving} onClick={cancelEditing}>Cancel</button>
                <button type="button" className="save-draft" disabled={draftSaving} onClick={persistDraft}>{draftSaving ? 'Saving…' : 'Save draft'}</button>
              </div>}
              {draftNotice && <div className="draft-feedback success" role="status"><Check size={15}/><span>{draftNotice}</span></div>}
              {draftError && <div className="draft-feedback error" role="alert"><ShieldX size={15}/><span>{draftError}</span></div>}
              {contactHeld && !suppressed && <div className="suppressed-warning" role="alert"><ShieldX size={17}/><strong>Approval paused. Open the project and check past activity, holds, the listed contact and the contractor.</strong></div>}
              {suppressed && <div className="suppressed-warning"><ShieldX size={17}/><strong>This address is on the do-not-contact list.</strong></div>}
            </section>

            {initialSendEligible
              ? <section className="outreach-send-row">
                  <label className="followup-setting">
                    <input type="checkbox" disabled={saving || draftSaving} checked={followUp} onChange={event => setFollowUp(event.target.checked)}/>
                    <span><strong>Request follow-ups if there is no reply</strong><small>Target days 5 and 10. Requires an active scheduler and fresh send checks.</small></span>
                  </label>
                  <button className="approve-send" disabled={saving || draftSaving || editing || suppressed || contactHeld || !selected.recipient_email || !selectedMailbox || !subject.trim() || !body.trim()} onClick={approve}><Send size={17}/> {saving ? 'Working…' : selected.status === 'approved' ? 'Send approved email' : selected.status === 'failed' ? 'Retry approval and send' : 'Approve and send'}</button>
                </section>
              : <section className={`outreach-status-guidance status-${selected.status}`} role="status">
                  <ShieldCheck size={17}/>
                  {suppressed ? <div><strong>Do not contact</strong><span>Outreach is on hold for this address.</span></div>
                    : needsSenderReview(selected)
                    ? <div><strong>Check the sender in Gmail</strong><span>Follow-up paused. Check who wrote the message and any opt-out before contacting anyone. This message has not been counted as a buyer reply.</span></div>
                    : <div><strong>{outreachStatusLabel(selected)}</strong><span>{outreachStatusGuidance(selected)}</span></div>}
                </section>}

            {notice && <div role={noticeKind === 'error' ? 'alert' : 'status'} className={`outreach-success ${noticeKind === 'error' ? 'error' : ''}`}>{noticeKind === 'error' ? <ShieldX size={17}/> : <Check size={17}/>}<span>{notice}</span></div>}

            <div className="next-step">
              <strong>What you need to do next:</strong>
              <span>{suppressed ? 'Do not contact this address.' : contactHeld
                ? 'Keep this draft on hold. Review the project history and confirm the buyer.'
                : needsSenderReview(selected)
                ? 'Open the original thread in the sending mailbox. Ask the mailbox administrator to reconcile the message before resuming.'
                : initialSendEligible
                ? 'Check the recipient, prior contact and message before approval.'
                : 'Use the status above to decide the next sales action. SiteFinder keeps the Gmail communication history with this project.'}</span>
            </div>

            {projectCommunications.length > 0 && <section className="conversation-history"><h3>Conversation history</h3><CommunicationTimeline communications={projectCommunications}/></section>}
          </>}
      </section>
    </div>
  </section>;
}

export function CommunicationTimeline({ communications }) {
  if (!communications.length) return <p className="communication-empty">No communication logged in SiteFinder. Check other channels before contacting.</p>;
  return <div className="communication-timeline">{communications
    .toSorted((a, b) => new Date(b.occurred_at) - new Date(a.occurred_at))
    .map(item => <article key={item.id}>
      <div className="communication-icon">{item.channel === 'phone' ? <Phone size={15}/> : item.channel === 'email' ? <Mail size={15}/> : <MessageSquareText size={15}/>}</div>
      <div><strong>{item.subject || `${item.direction === 'inbound' ? 'Incoming' : 'Logged'} ${item.channel}`}</strong><p>{item.body || 'No notes added.'}</p><small>{recordedAt(item.occurred_at, Date.now()) ? formatDate(item.occurred_at) : 'Check activity time'} · {item.status || 'Unknown'}</small></div>
    </article>)}</div>;
}
