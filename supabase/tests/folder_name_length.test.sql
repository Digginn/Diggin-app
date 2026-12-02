begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(11);

insert into auth.users (id, email) values
  ('26300000-0000-0000-0000-000000000001', 'folder-name@test.dev');

set local role authenticated;
set local request.jwt.claims = '{"sub":"26300000-0000-0000-0000-000000000001","role":"authenticated"}';

select lives_ok(
  $$ insert into public.folders (name) values ('  ' || repeat('가', 29) || '👨‍👩‍👧‍👦  ') $$,
  '앞뒤 공백을 제거하고 조합형 이모지를 한 글자로 세어 30자까지 만든다'
);
select throws_ok(
  $$ insert into public.folders (name) values (repeat('가', 30) || '👨‍👩‍👧‍👦') $$,
  '23514', null, '31자 이름으로 만들 수 없다'
);
select lives_ok(
  $$ update public.folders set name = repeat('나', 30) where kind = 'custom' $$,
  '30자 이름으로 바꿀 수 있다'
);
select throws_ok(
  $$ update public.folders set name = repeat('나', 31) where kind = 'custom' $$,
  '23514', null, '31자 이름으로 바꿀 수 없다'
);
select is((select name from public.folders where kind = 'custom'), repeat('나', 30),
  '실패한 이름 변경 뒤에도 이전 이름을 유지한다');
select lives_ok(
  $$ update public.folders set name = U&'\00A0' || repeat('กิ', 30) || U&'\3000' where kind = 'custom' $$,
  '앱처럼 유니코드 공백을 제거하고 태국어 결합 문자를 30자로 센다'
);
select is((select name from public.folders where kind = 'custom'), repeat('กิ', 30),
  '유니코드 공백을 이름에 저장하지 않는다');
select throws_ok(
  $$ update public.folders set name = repeat('กิ', 31) where kind = 'custom' $$,
  '23514', null, '결합 문자도 31자를 거부한다'
);
select throws_ok(
  $$ insert into public.folders (name) values (repeat(U&'a\200Db', 16)) $$,
  '23514', null, '문자 사이 ZWJ가 허용 글자 수를 늘리지 않는다'
);

reset role;
alter table public.folders disable trigger folders_normalize_name;
insert into public.folders (user_id, name)
values ('26300000-0000-0000-0000-000000000001', 'a' || repeat(U&'\200D', 25) || repeat('b', 31));
alter table public.folders enable trigger folders_normalize_name;
select lives_ok(
  $$ update public.folders set last_added_at = now() where name = 'a' || repeat(U&'\200D', 25) || repeat('b', 31) $$,
  '이전 검사가 허용했던 이름을 보존하고 다른 필드는 갱신할 수 있다'
);
select is((select count(*) from public.folders where name = 'a' || repeat(U&'\200D', 25) || repeat('b', 31)),
  1::bigint, '기존 이름을 변경하지 않는다');

select * from finish();
rollback;
