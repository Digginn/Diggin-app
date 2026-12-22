begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(19);

select is((select min_monthly_responses from private.withdrawal_survey_stats_settings), 3,
  'MY-007 월 응답 수 기준값은 3건으로 시작한다');

-- 배포용 최초 집계 SQL을 그대로 실행해, 정리 작업 전 남아 있는 만료 응답까지 세지 않는지 확인한다.
delete from private.withdrawal_surveys;
delete from private.withdrawal_survey_finalized_months;
insert into private.withdrawal_surveys (reasons, created_at) values
  ('{rarely_used}', now() - interval '30 days' - interval '1 second'),
  ('{rarely_used}', now() - interval '30 days'),
  ('{rarely_used}', now() - interval '30 days' + interval '1 second');
select unnest(statements) from supabase_migrations.schema_migrations where version = '20261222140021'
\gexec
select is((select sum(count) from private.withdrawal_survey_monthly_counts where item = 'responses'),
  2::bigint, '최초 집계는 정확히 30일 전 응답을 포함하고 그보다 오래된 응답은 제외한다');

delete from private.withdrawal_survey_monthly_counts;
delete from private.withdrawal_survey_finalized_months;
select set_config('test.month', (date_trunc('month', now() at time zone 'Asia/Seoul'))::date::text, true);
create or replace function pg_temp.count_of(target text) returns integer language sql as $$
  select coalesce((select count from private.withdrawal_survey_monthly_counts
    where month = current_setting('test.month')::date and item = target), 0)
$$;

select public.record_withdrawal_survey('{rarely_used,hard_to_use}', ' 직접 쓴 이유 ');
select public.record_withdrawal_survey('{rarely_used,rarely_used}', null);
select public.record_withdrawal_survey('{}', '사유 없이 직접 작성만');

select is(pg_temp.count_of('responses'), 3, '제출할 때마다 이번 달 응답 수를 더한다');
select is(pg_temp.count_of('selections'), 3, '선택 수는 응답마다 고른 사유 수를 더하고 같은 사유는 한 번만 센다');
select is(pg_temp.count_of('rarely_used'), 2, '사유별 선택 건수를 행으로 쌓는다');
select is(pg_temp.count_of('hard_to_use'), 1, '고른 사유만 더한다');
select is(pg_temp.count_of('custom_text'), 2, '직접 작성은 내용 없이 건수만 남긴다');
select is((select count(*)::int from private.withdrawal_survey_monthly_counts
  where month = current_setting('test.month')::date and item = 'missing_feature'), 0,
  '고르지 않은 사유는 행을 만들지 않는다');

-- 끝난 달: 기준 미만이면 응답 수만, 기준 이상이면 그대로. 3달 전은 정리 작업이 빠져 아직 확정 안 된 달,
-- 4달 전은 이미 확정된 달이다. 3년 지난 달은 지운다.
insert into private.withdrawal_survey_finalized_months (month) values
  ((current_setting('test.month')::date - interval '4 months')::date),
  ((current_setting('test.month')::date - interval '37 months')::date);
insert into private.withdrawal_survey_monthly_counts (month, item, count) values
  ((current_setting('test.month')::date - interval '1 month')::date, 'responses', 3),
  ((current_setting('test.month')::date - interval '1 month')::date, 'rarely_used', 3),
  ((current_setting('test.month')::date - interval '2 months')::date, 'responses', 2),
  ((current_setting('test.month')::date - interval '2 months')::date, 'rarely_used', 2),
  ((current_setting('test.month')::date - interval '3 months')::date, 'responses', 1),
  ((current_setting('test.month')::date - interval '3 months')::date, 'rarely_used', 1),
  ((current_setting('test.month')::date - interval '4 months')::date, 'responses', 1),
  ((current_setting('test.month')::date - interval '4 months')::date, 'rarely_used', 1),
  ((current_setting('test.month')::date - interval '36 months')::date, 'responses', 5),
  ((current_setting('test.month')::date - interval '37 months')::date, 'responses', 5);
select private.delete_expired_records();

select is((select array_agg(item order by item) from private.withdrawal_survey_monthly_counts
  where month = (current_setting('test.month')::date - interval '2 months')::date), '{responses}'::text[],
  '응답 수가 기준보다 적은 끝난 달은 응답 수만 남긴다');
select is((select count(*)::int from private.withdrawal_survey_monthly_counts
  where month = (current_setting('test.month')::date - interval '1 month')::date), 2,
  '응답 수가 기준 이상인 달은 사유별 건수를 남긴다');
select is(pg_temp.count_of('rarely_used'), 2, '진행 중인 달은 기준을 적용하지 않는다');
select is((select array_agg(item order by item) from private.withdrawal_survey_monthly_counts
  where month = (current_setting('test.month')::date - interval '3 months')::date), '{responses}'::text[],
  '정리 작업이 빠져 확정 못 한 달도 다음 실행에서 기준을 적용한다');
select is((select count(*)::int from private.withdrawal_survey_monthly_counts
  where month = (current_setting('test.month')::date - interval '4 months')::date), 2,
  '이미 확정된 달은 다시 판정하지 않는다');
select is((select array_agg(month order by month) from private.withdrawal_survey_finalized_months
  where month >= (current_setting('test.month')::date - interval '3 months')::date),
  array[(current_setting('test.month')::date - interval '3 months')::date,
    (current_setting('test.month')::date - interval '2 months')::date,
    (current_setting('test.month')::date - interval '1 month')::date],
  '끝난 달만 확정으로 기록하고 진행 중인 달은 기록하지 않는다');
select is((select array_agg(month order by month) from private.withdrawal_survey_monthly_counts
  where month < (current_setting('test.month')::date - interval '4 months')::date),
  array[(current_setting('test.month')::date - interval '36 months')::date],
  '3년이 지난 달만 지운다');
select is((select count(*)::int from private.withdrawal_survey_finalized_months
  where month < (current_setting('test.month')::date - interval '36 months')::date), 0,
  '3년이 지난 달의 확정 기록도 지운다');

-- 기준값을 4건으로 올리고 다시 정리해도 3건으로 확정된 지난달 건수는 남는다.
update private.withdrawal_survey_stats_settings set min_monthly_responses = 4;
select private.delete_expired_records();
select is((select count(*)::int from private.withdrawal_survey_monthly_counts
  where month = (current_setting('test.month')::date - interval '1 month')::date), 2,
  '기준값을 올린 뒤 다시 실행해도 확정된 달의 사유별 건수를 지우지 않는다');

set local role authenticated;
select throws_ok($$ select * from private.withdrawal_survey_monthly_counts $$, '42501', null,
  '앱 사용자는 집계를 읽을 수 없다');
reset role;
set local role anon;
select throws_ok($$ select private.withdrawal_survey_counts('{rarely_used}', null) $$, '42501', null,
  '비회원은 집계 함수를 부를 수 없다');
reset role;

select * from finish();
rollback;
