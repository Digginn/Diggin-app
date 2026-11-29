SET local check_function_bodies = off;

ALTER TABLE "private"."admin_console_access_logs"
  DROP CONSTRAINT "admin_console_access_logs_resource_check";

CREATE OR REPLACE FUNCTION private.admin_find_analytics_consent_member (
  actor         uuid,
  actor_session uuid,
  search_query  text
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  matches uuid[];
begin
  perform private.assert_moderator(actor, actor_session);
  if search_query is null or btrim(search_query) = '' or length(search_query) > 320 then
    raise exception 'invalid_search_query' using errcode = '22023';
  end if;
  select array_agg(profile.id) into matches
  from public.profiles as profile
  join auth.users as account on account.id = profile.id
  where lower(profile.nickname) = lower(btrim(search_query))
    or lower(account.email) = lower(btrim(search_query));
  if matches is null then
    return null;
  end if;
  if cardinality(matches) > 1 then
    raise exception 'user_email_conflict' using errcode = 'P0001';
  end if;
  -- 이메일과 동의 상태를 보여 주므로 다른 관리자 조회처럼 누가 어떤 회원을 봤는지 남긴다.
  insert into private.admin_console_access_logs (admin_id, resource, session_ip, subject_ids)
  values (
    actor, 'analytics_consent',
    (select s.ip from auth.sessions as s where s.id = actor_session and s.user_id = actor),
    array[matches[1]]
  );
  return private.analytics_consent_member(matches[1]);
end;
$function$;

CREATE OR REPLACE FUNCTION private.admin_withdraw_analytics_consent (
  actor                      uuid,
  actor_session              uuid,
  target_email               text,
  withdraw_usage_analysis    boolean DEFAULT true,
  withdraw_overseas_transfer boolean DEFAULT true
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  matches uuid[];
begin
  perform private.assert_moderator(actor, actor_session);
  if target_email is null or btrim(target_email) !~ '^[^[:space:]@]+@[^[:space:]@]+$' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  if not coalesce(withdraw_usage_analysis or withdraw_overseas_transfer, false) then
    raise exception 'invalid_analytics_consent' using errcode = '22023';
  end if;
  select array_agg(account.id) into matches
  from auth.users as account
  join public.profiles as profile on profile.id = account.id
  where lower(account.email) = lower(btrim(target_email));
  if matches is null then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;
  if cardinality(matches) > 1 then
    raise exception 'user_email_conflict' using errcode = 'P0001';
  end if;
  return jsonb_build_object('user_id', matches[1]) || private.withdraw_analytics_consent(
    matches[1], actor, withdraw_usage_analysis, withdraw_overseas_transfer
  );
end;
$function$;

CREATE OR REPLACE FUNCTION private.admin_withdraw_analytics_consent_member (
  actor                      uuid,
  actor_session              uuid,
  target_user                uuid,
  withdraw_usage_analysis    boolean,
  withdraw_overseas_transfer boolean
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  perform private.assert_moderator(actor, actor_session);
  if target_user is null then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;
  perform private.withdraw_analytics_consent(
    target_user, actor, withdraw_usage_analysis, withdraw_overseas_transfer
  );
  return private.analytics_consent_member(target_user);
end;
$function$;

CREATE OR REPLACE FUNCTION private.analytics_consent_member (
  target_user uuid
)
  RETURNS jsonb
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select jsonb_build_object(
    'user_id', profile.id,
    'nickname', profile.nickname,
    'provider', account.raw_app_meta_data ->> 'provider',
    'email', case when account.raw_app_meta_data ->> 'provider' = 'apple' then null else account.email end,
    'usage_analysis', private.analytics_consent_status(profile.id, 'usage_analysis'),
    'overseas_transfer', private.analytics_consent_status(profile.id, 'overseas_transfer')
  )
  from public.profiles as profile
  join auth.users as account on account.id = profile.id
  where profile.id = target_user;
$function$;

CREATE OR REPLACE FUNCTION private.analytics_consent_status (
  target_user  uuid,
  consent_item text
)
  RETURNS text
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select case
    when (
      select log.is_agreed from private.analytics_consent_logs as log
      where log.user_id = target_user and log.item = consent_item
      order by log.created_at desc, log.id desc limit 1
    ) then 'agreed'
    when exists (
      select 1 from private.analytics_consent_logs as log
      where log.user_id = target_user and log.item = consent_item and log.is_agreed
    ) then 'withdrawn'
    else 'none'
  end;
$function$;

CREATE OR REPLACE FUNCTION private.withdraw_analytics_consent (
  target_user                uuid,
  actor                      uuid,
  withdraw_usage_analysis    boolean,
  withdraw_overseas_transfer boolean
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  previous jsonb;
  state jsonb;
begin
  if not coalesce(withdraw_usage_analysis or withdraw_overseas_transfer, false) then
    raise exception 'invalid_analytics_consent' using errcode = '22023';
  end if;
  -- 읽기 전에 잠가야 앱에서 동시에 철회한 값을 덮어쓰지 않는다.
  perform 1 from public.profiles where id = target_user for update;
  if not found then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;
  previous := private.analytics_consent_state(target_user);
  state := private.record_analytics_consent(
    target_user,
    (previous ->> 'usage_analysis')::boolean and not coalesce(withdraw_usage_analysis, false),
    (previous ->> 'overseas_transfer')::boolean and not coalesce(withdraw_overseas_transfer, false),
    'operator', actor
  );
  -- 한 항목만 철회해도 수집이 멈춘다. 동의 이력이 없는 이전 빌드 수집분도 지워야 해 항상 삭제를 요청한다.
  perform private.enqueue_amplitude_deletion(target_user, 'consent_withdrawn');
  return state;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_find_analytics_consent_member (
  actor         uuid,
  actor_session uuid,
  search_query  text
)
  RETURNS jsonb
  LANGUAGE sql
  SET search_path TO ''
  AS $function$
  select private.admin_find_analytics_consent_member(actor, actor_session, search_query);
$function$;

REVOKE ALL ON FUNCTION "public"."admin_find_analytics_consent_member"(uuid, uuid, text) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.admin_withdraw_analytics_consent_member (
  actor                      uuid,
  actor_session              uuid,
  target_user                uuid,
  withdraw_usage_analysis    boolean,
  withdraw_overseas_transfer boolean
)
  RETURNS jsonb
  LANGUAGE sql
  SET search_path TO ''
  AS $function$
  select private.admin_withdraw_analytics_consent_member(
    actor, actor_session, target_user, withdraw_usage_analysis, withdraw_overseas_transfer
  );
$function$;

REVOKE ALL ON FUNCTION "public"."admin_withdraw_analytics_consent_member"(uuid, uuid, uuid, boolean, boolean) FROM PUBLIC, "anon", "authenticated";

ALTER TABLE "private"."admin_console_access_logs"
  ADD CONSTRAINT "admin_console_access_logs_resource_check" CHECK ((resource = ANY (ARRAY['reports'::text, 'members'::text, 'sanctions'::text, 'analytics_consent'::text])));

REVOKE ALL ON FUNCTION "private"."admin_find_analytics_consent_member"(uuid, uuid, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."admin_find_analytics_consent_member"(uuid, uuid, text) TO "service_role";

REVOKE ALL ON FUNCTION "private"."admin_withdraw_analytics_consent_member"(uuid, uuid, uuid, boolean, boolean) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."admin_withdraw_analytics_consent_member"(uuid, uuid, uuid, boolean, boolean) TO "service_role";

REVOKE ALL ON FUNCTION "private"."analytics_consent_member"(uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION "private"."analytics_consent_status"(uuid, text) FROM PUBLIC;

REVOKE ALL ON FUNCTION "private"."withdraw_analytics_consent"(uuid, uuid, boolean, boolean) FROM PUBLIC;

REVOKE ALL ON FUNCTION "public"."admin_find_analytics_consent_member"(uuid, uuid, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."admin_find_analytics_consent_member"(uuid, uuid, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."admin_find_analytics_consent_member"(uuid, uuid, text) TO "service_role";

REVOKE ALL ON FUNCTION "public"."admin_withdraw_analytics_consent_member"(uuid, uuid, uuid, boolean, boolean) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."admin_withdraw_analytics_consent_member"(uuid, uuid, uuid, boolean, boolean) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."admin_withdraw_analytics_consent_member"(uuid, uuid, uuid, boolean, boolean) TO "service_role";
