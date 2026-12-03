begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(13);

insert into auth.users (id, email) values
  ('26100000-0000-0000-0000-000000000001', 'bulk-a@test.dev'),
  ('26100000-0000-0000-0000-000000000002', 'bulk-b@test.dev');

set local role anon;
select throws_ok(
  $$ select public.add_products_to_folders(array[1]::bigint[], array[1]::bigint[]) $$,
  '42501', null, '비회원은 일괄 추가할 수 없다'
);
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"26100000-0000-0000-0000-000000000002","role":"authenticated"}';

insert into public.folders (name) values ('다른폴더');
select set_config('test.bulk_foreign_folder', (select id::text from public.folders where kind = 'custom'), true);
select set_config('test.bulk_foreign_product', product_id::text, true)
from public.save_product('https://shop.com/foreign', '다른 회원 상품', null, null, null, null, null);

set local request.jwt.claims = '{"sub":"26100000-0000-0000-0000-000000000001","role":"authenticated"}';

insert into public.folders (name) values ('기존'), ('대상1'), ('대상2'), ('미사용');
select * from public.save_product(
  'https://shop.com/bulk-1', '첫 상품', null, null, null, 'high',
  array[(select id from public.folders where name = '기존')]
);
select * from public.save_product('https://shop.com/bulk-2', '둘째 상품', null, null, null, 'medium', null);

select throws_ok(
  $$ select public.add_products_to_folders(array[]::bigint[], array(select id from public.folders)) $$,
  '22023', 'invalid_folder_selection', '빈 상품 선택은 거절한다'
);
select throws_ok(
  $$ select public.add_products_to_folders(array(select id from public.products), array[null]::bigint[]) $$,
  '22023', 'invalid_folder_selection', 'null 폴더는 거절한다'
);

select lives_ok(
  $$ select public.add_products_to_folders(
    array(select id from public.products), array(select id from public.folders where name in ('대상1', '대상2'))
  ) $$,
  '여러 상품을 여러 폴더에 담는다'
);
select results_eq(
  $$ select f.name, count(*) from public.product_folders pf
     join public.folders f on f.id = pf.folder_id group by f.name order by f.name $$,
  $$ values ('기존'::text, 1::bigint), ('대상1'::text, 2::bigint), ('대상2'::text, 2::bigint) $$,
  '기존 소속을 유지하면서 각 대상 폴더에 두 상품이 담긴다'
);
select is(
  (select count(*) from public.products where wish_level is not null),
  2::bigint, '일반 폴더에 추가할 때 위시레벨을 유지한다'
);
select lives_ok(
  $$ select public.add_products_to_folders(
    array(select id from public.products cross join generate_series(1, 2)),
    array(select id from public.folders cross join generate_series(1, 2) where name in ('대상1', '대상2'))
  ) $$,
  '중복된 ID가 포함된 동일 요청도 성공한다'
);
select is((select count(*) from public.product_folders), 5::bigint, '재시도는 관계를 중복 생성하지 않는다');

select throws_ok(
  $$ select public.add_products_to_folders(
    array(select id from public.products),
    array(select id from public.folders where kind = 'owned' or name = '미사용')
      || current_setting('test.bulk_foreign_folder')::bigint
  ) $$,
  '22023', 'folder_not_found', '다른 회원의 폴더가 섞이면 모두 거절한다'
);
select throws_ok(
  $$ select public.add_products_to_folders(
    array(select id from public.products) || current_setting('test.bulk_foreign_product')::bigint,
    array(select id from public.folders where kind = 'owned' or name = '미사용')
  ) $$,
  '22023', 'product_not_found', '다른 회원의 상품이 섞이면 모두 거절한다'
);
select is(
  (select row(count(*) filter (where wish_level is not null),
    (select count(*) from public.product_folders))::text from public.products),
  row(2::bigint, 5::bigint)::text, '요청이 실패하면 소속과 위시레벨이 함께 유지된다'
);

select lives_ok(
  $$ select public.add_products_to_folders(
    array(select id from public.products), array(select id from public.folders where kind = 'owned')
  ) $$,
  '나의 소장템에도 일괄 추가할 수 있다'
);
select is(
  (select row(count(*) filter (where wish_level is null),
    (select count(*) from public.product_folders pf join public.folders f on f.id = pf.folder_id where f.kind = 'owned'),
    (select count(*) from public.product_folders))::text from public.products),
  row(2::bigint, 2::bigint, 7::bigint)::text, '소장템에 담으면 위시레벨이 비워지고 일반 폴더는 유지된다'
);

select * from finish();
rollback;
