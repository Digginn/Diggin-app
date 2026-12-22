SET local check_function_bodies = off;

CREATE TABLE "private"."withdrawal_survey_finalized_months" (
  "month"        date                     NOT NULL,
  "finalized_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "withdrawal_survey_finalized_months_pkey" PRIMARY KEY (month)
);

ALTER TABLE "private"."withdrawal_survey_finalized_months"
  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.delete_expired_records()
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  delete from private.withdrawal_surveys where created_at < now() - interval '30 days';

  -- 탈퇴 설문 월간 집계(MY-007): 끝났지만 확정하지 않은 달마다 응답 수가 기준보다 적으면 응답 수만 남기고 확정한다.
  -- 확정한 달은 다시 보지 않아 기준값을 올려도 지워지지 않고, 작업이 빠진 달도 다음 실행에서 처리한다.
  with due as (
    select distinct c.month from private.withdrawal_survey_monthly_counts c
    where c.month < (date_trunc('month', now() at time zone 'Asia/Seoul'))::date
      and not exists (select 1 from private.withdrawal_survey_finalized_months f where f.month = c.month)
  ), trimmed as (
    delete from private.withdrawal_survey_monthly_counts c
    using due d
    where c.month = d.month and c.item <> 'responses'
      and coalesce((select r.count from private.withdrawal_survey_monthly_counts r
        where r.month = c.month and r.item = 'responses'), 0)
        < (select s.min_monthly_responses from private.withdrawal_survey_stats_settings s)
  )
  insert into private.withdrawal_survey_finalized_months (month)
  select month from due
  on conflict (month) do nothing;
  delete from private.withdrawal_survey_monthly_counts
  where month < (date_trunc('month', now() at time zone 'Asia/Seoul') - interval '3 years')::date;
  delete from private.withdrawal_survey_finalized_months
  where month < (date_trunc('month', now() at time zone 'Asia/Seoul') - interval '3 years')::date;

  -- 신고 대상 콘텐츠 사본: 처리 완료(resolved·rejected) 후 30일. 처리 완료 뒤에는 상태가 바뀌지 않아 updated_at이 완료 시각이다.
  update private.reports r set reported_content = null
  where r.reported_content is not null and r.status in ('resolved', 'rejected')
    and r.updated_at < now() - interval '30 days'
    and not exists (select 1 from private.retention_holds h where h.target_type in ('report', 'report_group') and h.target_id = r.id);

  -- 해제되지 않은 영구 제한은 기간을 세지 않고 남긴다.
  delete from private.user_sanctions s
  where ((s.kind = 'warning' and s.created_at < now() - interval '6 months') or
    (s.kind = 'community_restricted' and s.restricted_until < now() - interval '6 months') or
    (s.kind = 'suspended' and s.released_at < now() - interval '6 months'))
    and not exists (select 1 from private.retention_holds h where h.target_type = 'sanction' and h.target_id = s.id);

  -- 아직 남은 제재와 보관 유지 중인 신고의 조치 기록은 1년이 지나도 남긴다.
  delete from private.moderation_requests m
  where m.state <> 'pending' and m.created_at < now() - interval '1 year'
    and (m.action_id is null or private.is_admin_action_expired(m.action_id));
  perform pg_catalog.set_config('private.retention_cleanup', 'on', true);
  delete from private.admin_actions a
  where private.is_admin_action_expired(a.id)
    and not exists (select 1 from private.moderation_requests m where m.action_id = a.id);
  perform pg_catalog.set_config('private.retention_cleanup', '', true);
  delete from private.admin_access_logs l where l.created_at < now() - interval '1 year'
    and not exists (select 1 from private.retention_holds h where h.target_type in ('report', 'report_group') and h.target_id = l.report_id);
  delete from private.admin_console_access_logs where created_at < now() - interval '1 year';
  delete from private.retention_holds h
  where (h.target_type in ('report', 'report_group') and not exists (select 1 from private.reports r where r.id = h.target_id)) or
    (h.target_type = 'sanction' and not exists (select 1 from private.user_sanctions s where s.id = h.target_id));
end;
$function$;

