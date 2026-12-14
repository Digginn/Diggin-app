begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(19);

insert into auth.users (id, email) values
  ('26400000-0000-0000-0000-000000000001', 'move-a@test.dev'),
  ('26400000-0000-0000-0000-000000000002', 'move-b@test.dev');

set local role anon;
select throws_ok(
  $$ select public.move_products_to_folder(array[1]::bigint[], 1, 2) $$,
  '42501', null, '비회원은 폴더 이동을 할 수 없다'
);
select throws_ok(
  $$ select public.remove_products_from_folder(array[1]::bigint[], 1) $$,
  '42501', null, '비회원은 폴더에서 뺄 수 없다'
);
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"26400000-0000-0000-0000-000000000002","role":"authenticated"}';

insert into public.folders (name) values ('다른폴더');
select set_config('test.move_foreign_folder', (select id::text from public.folders where kind = 'custom'), true);
select set_config('test.move_foreign_product', product_id::text, true)
from public.save_product('https://shop.com/move-foreign', '다른 회원 상품', null, null, null, null, null);

set local request.jwt.claims = '{"sub":"26400000-0000-0000-0000-000000000001","role":"authenticated"}';

insert into public.folders (name) values ('원래'), ('대상'), ('기타');
select * from public.save_product(
  'https://shop.com/move-1', '첫 상품', null, null, null, 'high',
  array(select id from public.folders where name in ('원래', '기타'))
);
select * from public.save_product(
  'https://shop.com/move-2', '둘째 상품', null, null, null, 'medium',
  array(select id from public.folders where name in ('원래', '대상'))
);
-- 이미 대상 폴더에 든 관계는 담은 시각을 유지하는지 보려고 과거 시각으로 둔다.
reset role;
update public.product_folders set created_at = '2026-01-01T00:00:00Z'
where folder_id = (select id from public.folders where name = '대상');
set local role authenticated;

create temp table ids on commit drop as
select
  (select id from public.products where name = '첫 상품') as p1,
  (select id from public.products where name = '둘째 상품') as p2,
  (select id from public.folders where name = '원래') as source,
  (select id from public.folders where name = '대상') as target,
  (select id from public.folders where name = '기타') as other,
  (select id from public.folders where kind = 'owned') as owned;
grant select on ids to authenticated;

select throws_ok(
  $$ select public.move_products_to_folder(array[p1], source, source) from ids $$,
  '22023', 'invalid_folder_selection', '같은 폴더로는 옮길 수 없다'
);
select throws_ok(
  $$ select public.move_products_to_folder(array[p1, current_setting('test.move_foreign_product')::bigint], source, target) from ids $$,
  '22023', 'product_not_found', '다른 회원의 상품이 섞이면 모두 거절한다'
);
select throws_ok(
  $$ select public.move_products_to_folder(array[p1, p2], source, current_setting('test.move_foreign_folder')::bigint) from ids $$,
  '22023', 'folder_not_found', '다른 회원의 폴더로는 옮길 수 없다'
);
select is((select count(*) from public.product_folders), 4::bigint, '거절된 요청은 아무 관계도 바꾸지 않는다');

select is(
  (select public.move_products_to_folder(array[p1, p2], source, target) from ids),
  2, '선택한 상품을 다른 폴더로 옮기고 옮긴 개수를 돌려준다'
);
select results_eq(
  $$ select p.name, f.name from public.product_folders pf
     join public.products p on p.id = pf.product_id join public.folders f on f.id = pf.folder_id
     order by p.name, f.name $$,
  $$ values ('둘째 상품'::text, '대상'::text), ('첫 상품'::text, '기타'::text), ('첫 상품'::text, '대상'::text) $$,
  '원래 폴더에서만 빠지고 다른 폴더 소속은 유지된다'
);
select is(
  (select created_at from public.product_folders pf join ids on pf.product_id = ids.p2 and pf.folder_id = ids.target),
  '2026-01-01T00:00:00Z'::timestamptz, '이미 대상 폴더에 있던 상품은 담은 시각을 유지한다'
);
select is((select count(*) from public.products where wish_level is not null), 2::bigint, '일반 폴더로 옮기면 위시레벨을 유지한다');

select throws_ok(
  $$ select public.move_products_to_folder(array[p1, p2], target, owned) from ids $$,
  'P0001', 'keep_other_folders_required', '다른 일반 폴더에도 든 상품을 소장템으로 옮기면 유지 여부를 먼저 받는다'
);
select lives_ok(
  $$ select public.move_products_to_folder(array[p1, p2], target, owned, false) from ids $$,
  '기존 폴더에서도 빼고 소장템으로 옮긴다'
);
select is(
  (select row(
    (select count(*) from public.product_folders pf join ids on pf.folder_id = ids.owned),
    (select count(*) from public.product_folders),
    (select count(*) from public.products where wish_level is null))::text),
  row(2::bigint, 2::bigint, 2::bigint)::text, '소장템에만 남고 위시레벨이 비워진다'
);

select lives_ok(
  $$ select public.move_products_to_folder(array[p1], owned, other) from ids $$,
  '소장템에서 일반 폴더로 옮기면 소장 해제된다'
);
select lives_ok(
  $$ select public.move_products_to_folder(array[p1], other, owned) from ids $$,
  '다른 일반 폴더 소속이 없으면 유지 여부 없이 소장템으로 옮긴다'
);

-- 다른 기기에서 이미 원래 폴더에서 빠진 상품을 옛 목록에서 옮겨도 다른 소속을 건드리지 않는다.
select public.add_products_to_folders(array[p1], array[target]) from ids;
select is(
  (select public.move_products_to_folder(array[p1], source, owned, false) from ids),
  0, '원래 폴더에 없는 상품을 옮기는 요청은 실패하지 않고 0개를 돌려준다'
);
select ok(
  exists (select 1 from public.product_folders pf join ids on pf.product_id = ids.p1 and pf.folder_id = ids.target),
  '원래 폴더에 없던 상품은 다른 일반 폴더 소속이 지워지지 않는다'
);

select is(
  (select public.remove_products_from_folder(array[p1, p2], owned) from ids),
  2, '소장템에서 선택한 상품을 빼고 뺀 개수를 돌려준다'
);
select is(
  (select row(
    (select count(*) from public.product_folders),
    (select count(*) from public.products),
    (select count(*) from public.products where wish_level is null))::text),
  row(1::bigint, 2::bigint, 0::bigint)::text,
  '폴더 관계만 지워지고 다른 폴더 소속·상품은 유지하며, 위시레벨은 소장 직전 값으로 되돌린다(FLD-014 2026.12.09)'
);

select * from finish();
rollback;
