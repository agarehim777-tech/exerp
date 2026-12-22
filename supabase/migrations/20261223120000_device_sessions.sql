-- Reject a revoked bearer immediately, not just on its next refresh.
create or replace function private.session_guard()
returns void language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from auth.sessions s where s.id = (auth.jwt()->>'session_id')::uuid
      and s.user_id = auth.uid() and (s.not_after is null or s.not_after > now())
  ) then
    raise sqlstate 'PT403' using message = 'SESSION_REVOKED';
  end if;
end;
$$;

create or replace function public.erp_pre_request()
returns void language plpgsql stable security invoker set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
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
    coalesce(s.refreshed_at::timestamptz, s.created_at), s.id = (auth.jwt()->>'session_id')::uuid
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


revoke all on function public.list_my_sessions(), public.revoke_my_session(uuid),
  private.session_guard(), public.erp_pre_request() from public, anon, authenticated;
grant execute on function public.list_my_sessions(), public.revoke_my_session(uuid) to authenticated;
grant execute on function private.session_guard() to authenticated;
grant execute on function public.erp_pre_request() to authenticated, anon, service_role;

do $$
begin
  -- Plain PostgreSQL schema replays have no PostgREST or Auth service.
  if to_regrole('authenticator') is null and to_regclass('auth.sessions') is null then return; end if;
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
