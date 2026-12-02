begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(5);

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

select * from finish();
rollback;
