-- MY-007 월 응답 수 기준값(ISS-144). 분기마다 재검토한다.
insert into private.withdrawal_survey_stats_settings (min_monthly_responses) values (3)
on conflict (id) do nothing;

-- 배포 시점에 남아 있는 최근 30일 응답을 최초 1회 집계한다.
-- 앞 마이그레이션 적용 뒤 들어온 응답도 원본에 있어, 비우고 원본에서 다시 세면 중복 없이 정확하다.
delete from private.withdrawal_survey_monthly_counts;
insert into private.withdrawal_survey_monthly_counts (month, item, count)
select (date_trunc('month', s.created_at at time zone 'Asia/Seoul'))::date, c.item, sum(c.count)::integer
from private.withdrawal_surveys s
cross join lateral private.withdrawal_survey_counts(s.reasons, s.custom_text) c
group by 1, 2;
