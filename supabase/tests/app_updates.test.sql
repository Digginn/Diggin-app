begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(18);

insert into public.app_update_releases (platform, version, build, title, changes, published_at)
values
  ('android', '1.0.9', '10', '이전 Android 출시', array['안정성 개선'], now()),
  ('android', '1.0.10', '11', 'Android 출시', array['사용성 개선'], now()),
  ('android', '1.0.10', '12', 'Android 오류 수정', array['오류 수정'], now()),
  ('ios', '1.0.10', '11', 'iOS 출시', array['사용성 개선'], now()),
  ('ios', '1.0.11', '1.2', '공개 예정 iOS 출시', array['오류 수정'], now() + interval '1 day');

insert into public.app_update_policies
  (platform, latest_version, latest_build, minimum_supported_version, minimum_supported_build)
values
  ('android', '1.0.10', '12', '1.0.9', '10'),
  ('ios', '1.0.11', '1.2', null, null);

select throws_ok(
  $$update public.app_update_policies set minimum_supported_build = null where platform = 'android'$$,
  '23514', null, 'a minimum version requires a build number'
);
select throws_ok(
  $$update public.app_update_policies set minimum_supported_version = '1.0.11', minimum_supported_build = '1'
    where platform = 'android'$$,
  '23514', null, 'minimum version cannot be newer than the latest version'
);
select throws_ok(
  $$update public.app_update_policies set minimum_supported_version = '1.0.10', minimum_supported_build = '13'
    where platform = 'android'$$,
  '23514', null, 'minimum build cannot be newer than the latest build of the same version'
);
select throws_ok(
  $$update public.app_update_policies set latest_build = '12' where platform = 'ios'$$,
  '23503', null, 'the latest release must belong to the same platform'
);
select throws_ok(
  $$insert into public.app_update_releases (platform, version, build, title, changes)
    values ('android', '1.0.11', '1.2', '잘못된 빌드', array['테스트'])$$,
  '23514', null, 'an Android build must have a single integer component'
);
select lives_ok(
  $$insert into public.app_update_releases (platform, version, build, title, changes, minor_change)
    values ('ios', '1.0.12', '13', '다섯 줄', array['1','2','3','4'], '5')$$,
  'four main changes can have a separate minor change'
);
select throws_ok(
  $$insert into public.app_update_releases (platform, version, build, title, changes)
    values ('ios', '1.0.13', '14', '주요 다섯 개', array['1','2','3','4','5'])$$,
  '23514', null, 'five main changes are rejected without a minor change'
);
select throws_ok(
  $$insert into public.app_update_releases (platform, version, build, title, changes, minor_change)
    values ('ios', '1.0.13', '14', '주요 다섯 개와 요약', array['1','2','3','4','5'], '6')$$,
  '23514', null, 'five main changes are rejected with a minor change'
);

set local role anon;
select is(
  (select latest_build from public.app_update_policies where platform = 'android'),
  '12', 'guests can read a published Android policy'
);
select is(
  (select title from public.app_update_releases where platform = 'android' and version = '1.0.10' and build = '11'),
  'Android 출시', 'guests can read notes for an installed non-latest build'
);
select is(
  (select count(*) from public.app_update_policies where platform = 'ios'),
  0::bigint, 'a policy pointing at an unpublished release is hidden'
);
select is(
  (select count(*) from public.app_update_releases where platform = 'ios' and version = '1.0.11'),
  0::bigint, 'an unpublished release is hidden'
);
select throws_ok(
  $$delete from public.app_update_policies where platform = 'android'$$,
  '42501', null, 'guests cannot modify policies'
);
select ok(
  not has_sequence_privilege('public.app_update_policies_id_seq', 'USAGE'),
  'guests cannot use the policy identity sequence'
);

set local role authenticated;
select is(
  (select minimum_supported_version from public.app_update_policies where platform = 'android'),
  '1.0.9', 'members can read the minimum supported version'
);
select throws_ok(
  $$update public.app_update_policies set minimum_supported_version = null where platform = 'android'$$,
  '42501', null, 'members cannot change the minimum supported version'
);
select throws_ok(
  $$update public.app_update_releases set title = '변경' where platform = 'android'$$,
  '42501', null, 'members cannot edit release notes'
);
select ok(
  not has_sequence_privilege('public.app_update_releases_id_seq', 'USAGE'),
  'members cannot use the release identity sequence'
);

select * from finish();
rollback;
