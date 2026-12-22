-- Separate from tenant_limits, which can also be edited by settings operators.
create table private.admin_mfa_policy (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  required boolean not null,
  changed_by uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default now()
);
revoke all on private.admin_mfa_policy from public, anon, authenticated;

create or replace function public.my_session_security()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  enrolled boolean;
  compulsory boolean;
  elevated boolean := coalesce(auth.jwt()->>'aal' = 'aal2', false);
begin
  if actor is null or not exists (
    select 1 from auth.sessions s where s.id = (auth.jwt()->>'session_id')::uuid
      and s.user_id = actor and (s.not_after is null or s.not_after > now())
  ) then
    raise sqlstate 'PT403' using message = 'SESSION_REVOKED';
  end if;
  select exists (select 1 from auth.mfa_factors f where f.user_id = actor
    and f.status = 'verified' and f.factor_type = 'totp') into enrolled;
  select exists (
    select 1 from public.tenant_members m join private.admin_mfa_policy p using (tenant_id)
    where m.user_id = actor and m.role in ('owner','admin') and p.required
  ) into compulsory;
  return jsonb_build_object(
    'enrolled', enrolled, 'elevated', elevated,
    'blocked', (enrolled or compulsory) and not (enrolled and elevated),
    'policies', coalesce((
      select jsonb_object_agg(m.tenant_id, coalesce(p.required,false))
      from public.tenant_members m left join private.admin_mfa_policy p using (tenant_id)
      where m.user_id = actor and m.role = 'owner'
    ), '{}'::jsonb)
  );
end;
$$;

create or replace function private.session_guard()
returns void language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.role() = 'authenticated' and (public.my_session_security()->>'blocked')::boolean then
    raise sqlstate 'PT403' using message = 'MFA_REQUIRED';
  end if;
end;
$$;

create or replace function public.erp_pre_request()
returns void language plpgsql stable security invoker set search_path = ''
as $$
begin
  -- The status RPC itself validates the session; Auth handles the challenge.
  if current_user = 'authenticated' and current_setting('request.path',true) is distinct from '/rpc/my_session_security' then
    perform private.session_guard();
  end if;
end;
$$;

create or replace function public.list_my_sessions()
returns table (id uuid, device text, signed_in timestamptz, refreshed timestamptz, is_current boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.session_guard();
  return query select s.id, left(s.user_agent, 512), s.created_at,
    coalesce(s.refreshed_at, s.created_at), s.id = (auth.jwt()->>'session_id')::uuid
    from auth.sessions s where s.user_id = auth.uid()
    and (s.not_after is null or s.not_after > now())
    order by 5 desc, 4 desc;
end;
$$;

create or replace function public.revoke_my_session(_session_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  perform private.session_guard();
  if _session_id = (auth.jwt()->>'session_id')::uuid then
    raise sqlstate 'PT400' using message = 'CURRENT_SESSION';
  end if;
  delete from auth.sessions where id = _session_id and user_id = auth.uid();
  return found;
end;
$$;

create or replace function public.set_admin_mfa(_tenant_id uuid, _required boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not (public.my_session_security()->>'enrolled')::boolean
     or auth.jwt()->>'aal' is distinct from 'aal2'
     or not exists (select 1 from public.tenant_members where tenant_id = _tenant_id
       and user_id = auth.uid() and role = 'owner') then
    raise sqlstate 'PT403' using message = 'VERIFIED_OWNER_REQUIRED';
  end if;
  insert into private.admin_mfa_policy(tenant_id, required, changed_by)
  values (_tenant_id, _required, auth.uid())
  on conflict (tenant_id) do update set required = excluded.required,
    changed_by = excluded.changed_by, changed_at = now();
end;
$$;

revoke all on function public.my_session_security(), public.list_my_sessions(),
  public.revoke_my_session(uuid), public.set_admin_mfa(uuid,boolean),
  private.session_guard(), public.erp_pre_request() from public, anon, authenticated;
grant execute on function public.my_session_security(), public.list_my_sessions(),
  public.revoke_my_session(uuid), public.set_admin_mfa(uuid,boolean) to authenticated;
grant execute on function private.session_guard() to authenticated;
grant execute on function public.erp_pre_request() to authenticated, anon, service_role;

do $$
begin
  if exists (select 1 from pg_catalog.pg_db_role_setting s, unnest(s.setconfig) c
    where s.setrole = 'authenticator'::regrole and c like 'pgrst.db_pre_request=%'
      and c <> 'pgrst.db_pre_request=public.erp_pre_request') then
    raise exception 'Existing PostgREST hook must be composed before installation';
  end if;
  alter role authenticator set pgrst.db_pre_request = 'public.erp_pre_request';
end;
$$;
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
