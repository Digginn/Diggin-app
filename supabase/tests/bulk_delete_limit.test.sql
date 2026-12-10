begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);

insert into auth.users (id, email) values
  ('27000000-0000-0000-0000-000000000001', 'bulk-a@test.dev'),
  ('27000000-0000-0000-0000-000000000002', 'bulk-b@test.dev');

set local role anon;
select throws_ok(
  $$ select public.delete_products(array[1]::bigint[]) $$,
  '42501', null, '비회원은 아이템을 삭제할 수 없다'
);
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"27000000-0000-0000-0000-000000000002","role":"authenticated"}';
select set_config('test.bulk_foreign_product', product_id::text, true)
from public.save_product('https://shop.com/bulk-foreign', '다른 회원 상품', null, null, null, null, null);

set local request.jwt.claims = '{"sub":"27000000-0000-0000-0000-000000000001","role":"authenticated"}';
insert into public.folders (name) values ('일괄');
select set_config('test.bulk_folder', (select id::text from public.folders where name = '일괄'), true);
select set_config('test.bulk_p1', product_id::text, true)
from public.save_product('https://shop.com/bulk-1', '첫 상품', null, null, null, null,
  array[current_setting('test.bulk_folder')::bigint]);
select set_config('test.bulk_p2', product_id::text, true)
from public.save_product('https://shop.com/bulk-2', '둘째 상품', null, null, null, null,
  array[current_setting('test.bulk_folder')::bigint]);

select throws_ok(
  $$ select public.remove_products_from_folder(
       array[current_setting('test.bulk_p1')::bigint]
         || array(select g::bigint from generate_series(1000001, 1000100) g),
       current_setting('test.bulk_folder')::bigint) $$,
  '22023', 'bulk_limit_exceeded', '폴더에서 빼기는 101개부터 전체를 거절한다'
);
select is(
  (select count(*)::int from public.product_folders
   where folder_id = current_setting('test.bulk_folder')::bigint),
  2, '거절된 빼기 요청은 아무것도 빼지 않는다'
);

select throws_ok(
  $$ select public.delete_products(
       array[current_setting('test.bulk_p1')::bigint]
         || array(select g::bigint from generate_series(1000001, 1000100) g)) $$,
  '22023', 'bulk_limit_exceeded', '아이템 삭제는 101개부터 전체를 거절한다'
);
select is(
  (select count(*)::int from public.products), 2, '거절된 삭제 요청은 아무것도 지우지 않는다'
);
select throws_ok(
  $$ select public.delete_products(array[]::bigint[]) $$,
  '22023', 'invalid_product_selection', '빈 선택은 거절한다'
);
select throws_ok(
  $$ select public.delete_products(
       array[current_setting('test.bulk_p1')::bigint]
         || array(select g::bigint from generate_series(1000001, 1000099) g)) $$,
  '22023', 'product_not_found', '100개까지는 상한에 걸리지 않고, 없는 아이템이 섞이면 전체를 거절한다'
);
select throws_ok(
  $$ select public.delete_products(array[
       current_setting('test.bulk_p1')::bigint,
       current_setting('test.bulk_foreign_product')::bigint]) $$,
  '22023', 'product_not_found', '다른 회원의 아이템이 섞이면 전체를 거절한다'
);
select is(
  (select count(*)::int from public.products), 2, '거절된 요청은 본인 아이템도 지우지 않는다'
);
select throws_ok(
  $$ select public.delete_products(array[current_setting('test.bulk_p1')::bigint, null]) $$,
  '22023', 'invalid_product_selection', '빈 ID가 섞이면 거절한다'
);
select is(
  public.delete_products(array[
    current_setting('test.bulk_p1')::bigint, current_setting('test.bulk_p2')::bigint,
    current_setting('test.bulk_p2')::bigint]),
  2, '본인 아이템을 지우고 지운 개수를 돌려준다(중복 ID는 한 번으로 센다)'
);

reset role;
select is(
  (select count(*)::int from public.products
   where id = current_setting('test.bulk_foreign_product')::bigint),
  1, '다른 회원의 아이템은 남아 있다'
);

select * from finish();
rollback;
