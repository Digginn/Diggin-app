begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(6);

insert into auth.users (id, email) values ('27800000-0000-0000-0000-000000000001', 'source@test.dev');

set local role authenticated;
set local request.jwt.claims = '{"sub":"27800000-0000-0000-0000-000000000001","role":"authenticated"}';

select * from public.save_product(
  'https://shop.com/share', '공유 상품', null, null, null, null, null, '{}', 'share');
select is(
  (select source from public.products where url = 'https://shop.com/share'),
  'share', '저장 경로를 출처로 남긴다(ISS-146)'
);

-- 이전 버전 앱처럼 출처 없이 부르면 null로 두고 분석에서는 unknown으로 보낸다.
select * from public.save_product('https://shop.com/old-app', '이전 앱 상품');
select is(
  (select source from public.products where url = 'https://shop.com/old-app'),
  null, '출처를 보내지 않은 저장은 null이다'
);

select throws_ok(
  $$ select * from public.save_product(
       'https://shop.com/bad', '잘못된 출처', null, null, null, null, null, '{}', 'unknown') $$,
  '23514', null, '정의된 출처 외의 값은 저장하지 않는다'
);

select is(
  (select is_duplicate from public.save_product(
     'https://shop.com/share', '공유 상품', null, null, null, null, null, '{}', 'community')),
  true, '이미 저장한 링크는 중복으로 돌려준다'
);
select is(
  (select source from public.products where url = 'https://shop.com/share'),
  'share', '중복 저장은 처음 출처를 바꾸지 않는다'
);

select throws_ok(
  $$ update public.products set source = 'community' where url = 'https://shop.com/share' $$,
  '42501', null, '앱은 저장 출처를 고칠 수 없다'
);

select * from finish();
rollback;
