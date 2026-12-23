-- MY-007 월 응답 수 기준값(ISS-144). 분기마다 재검토한다.
insert into private.withdrawal_survey_stats_settings (min_monthly_responses) values (3)
on conflict (id) do nothing;

-- 배포 시점에 남아 있는 최근 30일 응답을 최초 1회 집계한다.
-- 앞 마이그레이션 적용 뒤 들어온 응답도 원본에 있어, 비우고 원본에서 다시 세면 중복 없이 정확하다.
-- 다시 세는 동안 새 제출이 같은 월·항목을 먼저 넣으면 중복 키로 실패하므로, 끝날 때까지 원본 저장을 막는다.
-- 마이그레이션 도구가 문장마다 따로 실행해도 잠금이 유지되도록 한 블록으로 묶는다.
do $$
begin
  lock table private.withdrawal_surveys in share mode;
  delete from private.withdrawal_survey_monthly_counts;
  insert into private.withdrawal_survey_monthly_counts (month, item, count)
  select (date_trunc('month', s.created_at at time zone 'Asia/Seoul'))::date, c.item, sum(c.count)::integer
  from private.withdrawal_surveys s
  cross join lateral private.withdrawal_survey_counts(s.reasons, s.custom_text) c
  where s.created_at >= now() - interval '30 days'
  group by 1, 2;
  -- 끝난 달은 다음 매일 작업까지 기다리지 않고 바로 확정해, 기준 미만인 달의 사유별 건수를 남기지 않는다.
  perform private.finalize_withdrawal_survey_months();
end;
$$;

