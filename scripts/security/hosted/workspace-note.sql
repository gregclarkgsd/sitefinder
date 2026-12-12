-- Optional synthetic staging extension. Run in a transaction after register-history.sql.
do $$ begin
  if (select count(*) from public.tenants)<>2
     or (select count(*) from public.tenants where (id,slug) in
       (('20000000-0000-4000-8000-000000000001','alder-test'),
        ('20000000-0000-4000-8000-000000000002','birch-test')))<>2
     or (select count(*) from auth.users)<>5
     or exists(select from auth.users where email is null or
       email !~ '^sf-(alpha|beta|viewer|botone|bottwo)-[a-f0-9]+@example[.]test$')
     or exists(select from auth.sessions)
     or exists(select from public.research_workers where expires_at>statement_timestamp())
     or exists(select from public.research_runs where status in ('running','queued'))
     or to_regclass('public.outreach_communications') is null
     then raise exception 'Expected idle synthetic workspaces'; end if;
end $$;

-- Compare the original text inside Postgres, never in a REST URL. The
-- caller's own RLS policies apply, including current session and authorship.
create function public.save_workspace_note(workspace_id uuid, site_id text, previous_note text, new_note text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare
  site_name text;
begin
  if not sitefinder_authz.session_current()
     or not sitefinder_authz.is_tenant_member(workspace_id,'member')
     or new_note is null or length(new_note)>5000 or new_note !~ '[^[:space:]]'
     then raise exception 'Cannot edit note' using errcode='42501'; end if;
  select project_name into site_name from public.ccs_projects
    where tenant_id=workspace_id and project_id=site_id and is_active;
  if not found then return false; end if;
  if previous_note is null then
    insert into public.project_notes(tenant_id,project_id,project_name,note,updated_by)
      values(workspace_id,site_id,site_name,new_note,auth.uid())
      on conflict(tenant_id,project_id) do nothing;
  else
    update public.project_notes set note=new_note,updated_by=auth.uid()
      where tenant_id=workspace_id and project_id=site_id and note=previous_note;
  end if;
  if not found then return false; end if;
  -- No note, user or project details on the channel. This insert is
  -- committed with the edit and uses the same caller's membership.
  insert into public.workspace_refresh(tenant_id) values(workspace_id);
  return true;
end $$;
revoke all on function public.save_workspace_note(uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.save_workspace_note(uuid,text,text,text) to authenticated;
notify pgrst,'reload schema';
