-- Existing installs have legacy reporting objects and old batch tables.
-- Fresh installs do not. Do not create them or assume they exist.
do $harden$
declare
  name text;
  obj regclass;
  legacy constant text[] := array[
    'agent_definitions','agent_tasks','applications','clients','communications',
    'compliance','contacts','documents','invoices','projects','variations','workforce'
  ];
  scratch constant text[] := array[
    '_p3_batch_scratch','_p3_co7','_p3_hist_scratch','_p3_send_batch'
  ];
  reports constant text[] := array[
    'v_aged_by_contractor','v_commercial_opportunities','v_profitability_dashboard',
    'v_programme_risks','v_relationship_health'
  ];
begin
  perform set_config('lock_timeout','3s',true);
  foreach name in array (scratch || legacy || reports) loop
    obj := to_regclass(format('public.%I',name));
    if obj is null then continue; end if;
    if name = any(reports) then
      execute format('alter view public.%I set (security_invoker = true)',name);
    else
      execute format('alter table public.%I enable row level security',name);
      if name = any(legacy) then
        execute format('drop policy if exists %I on public.%I','anon_read_'||name,name);
      end if;
    end if;
    execute format('revoke all privileges on table public.%I from public, anon, authenticated',name);
    if has_any_column_privilege('anon',obj,'SELECT,INSERT,UPDATE,REFERENCES')
       or has_any_column_privilege('authenticated',obj,'SELECT,INSERT,UPDATE,REFERENCES')
       or has_table_privilege('anon',obj,'DELETE,TRUNCATE,TRIGGER')
       or has_table_privilege('authenticated',obj,'DELETE,TRUNCATE,TRIGGER') then
      raise exception 'Unexpected inherited or column grants on %',name;
    end if;
  end loop;

  -- The current server reads these published dates without a user session.
  revoke all privileges on public.ccs_project_schedule from public, anon, authenticated;
  grant select on public.ccs_project_schedule to anon, authenticated;

  -- Legacy trigger bodies use only row fields and built-in expressions.
  foreach name in array array['set_days_outstanding','set_updated_at',
                               'set_application_days_outstanding','set_invoice_ageing_days'] loop
    if exists (select from pg_proc where oid=to_regprocedure(format('public.%I()',name))
                and prorettype='trigger'::regtype and not prosecdef) then
      execute format('alter function public.%I() set search_path = pg_catalog, pg_temp',name);
    end if;
  end loop;
end
$harden$;
