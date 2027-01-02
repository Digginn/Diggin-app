begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(14);

insert into auth.users (id, email) values ('27900000-0000-0000-0000-000000000001', 'owned@test.dev');

set local role authenticated;
set local request.jwt.claims = '{"sub":"27900000-0000-0000-0000-000000000001","role":"authenticated"}';

insert into public.folders (name) values ('일반');
select set_config('test.owned', (select id::text from public.folders where kind = 'owned'), true);
select set_config('test.custom', (select id::text from public.folders where name = '일반'), true);
select set_config('test.p1', product_id::text, true)
from public.save_product('https://shop.com/owned-1', '첫 상품', null, null, null, 'high',
  array[current_setting('test.custom')::bigint]);
select set_config('test.p2', product_id::text, true)
from public.save_product('https://shop.com/owned-2', '둘째 상품', null, null, null, 'medium');
select set_config('test.p3', product_id::text, true)
from public.save_product('https://shop.com/owned-3', '위시레벨 없는 상품');

create function pg_temp.level(product text) returns text language sql as $$
  select wish_level::text from public.products where id = current_setting(product)::bigint
$$;

-- 바구니로 소장·해제
select public.set_owned(current_setting('test.p1')::bigint, true);
select is(pg_temp.level('test.p1'), null, '소장하면 위시레벨을 비운다');
select is(
  (select count(*)::int from public.product_folders where product_id = current_setting('test.p1')::bigint),
  2, '바구니 소장은 기존 일반 폴더를 유지한다'
);
select public.set_owned(current_setting('test.p1')::bigint, true);
select public.set_owned(current_setting('test.p1')::bigint, false);
select is(pg_temp.level('test.p1'), 'high', '소장을 해제하면 소장 직전 위시레벨로 되돌린다(다시 소장을 눌러도 값은 지킨다)');
select is(
  (select owned_previous_wish_level::text from public.products where id = current_setting('test.p1')::bigint),
  null, '되돌린 뒤 저장해 둔 값은 비운다'
);

-- 해제하며 새 위시레벨을 고르면 그 값을 쓴다
select public.set_owned(current_setting('test.p1')::bigint, true);
select public.set_owned(current_setting('test.p1')::bigint, false, true, 'low');
select is(pg_temp.level('test.p1'), 'low', '해제하며 고른 위시레벨이 우선한다');

-- 폴더 관리 시트에서 소장 해제
select public.set_product_folders(current_setting('test.p1')::bigint,
  array[current_setting('test.owned')::bigint, current_setting('test.custom')::bigint]);
select is(pg_temp.level('test.p1'), null, '폴더 관리 시트로 소장해도 위시레벨을 비운다');
select public.set_product_folders(current_setting('test.p1')::bigint,
  array[current_setting('test.custom')::bigint]);
select is(pg_temp.level('test.p1'), 'low', '폴더 관리 시트로 해제해도 위시레벨을 되돌린다');

-- ALL 일괄 담기 → 폴더 상세에서 빼기(FLD-014)
select public.add_products_to_folders(
  array[current_setting('test.p2')::bigint, current_setting('test.p3')::bigint],
  array[current_setting('test.owned')::bigint]);
select is(pg_temp.level('test.p2'), null, 'ALL에서 소장템에 담으면 위시레벨을 비운다');
select public.remove_products_from_folder(
  array[current_setting('test.p2')::bigint, current_setting('test.p3')::bigint],
  current_setting('test.owned')::bigint);
select is(pg_temp.level('test.p2'), 'medium', '폴더 상세에서 소장템에서 빼면 위시레벨을 되돌린다');
select is(pg_temp.level('test.p3'), null, '소장 전 위시레벨이 없었으면 미선택으로 둔다');

-- 앱은 저장해 둔 값을 직접 고칠 수 없다
select throws_ok(
  $$ update public.products set owned_previous_wish_level = 'high'
     where id = current_setting('test.p3')::bigint $$,
  '42501', null, '앱은 소장 직전 위시레벨을 고칠 수 없다'
);

-- 소장 중인 상품을 지워도 위시레벨 복구 트리거가 삭제를 막지 않는다.
select public.set_owned(current_setting('test.p2')::bigint, true);
select is(
  public.delete_products(array[current_setting('test.p2')::bigint]),
  1, '소장 중인 상품도 지울 수 있다'
);

-- PDT-008 ? 툴팁을 닫은 기록
select public.dismiss_first_visit_guide(
  '27900000-0000-0000-0000-000000000001', 'owned-tooltip');
select ok(
  'owned-tooltip' = any(public.get_first_visit_guides('27900000-0000-0000-0000-000000000001')),
  '나의 소장템 툴팁을 닫은 기록을 계정에 남긴다'
);
-- BUG-221 말풍선을 본 기록은 계정 기준으로 남긴다
select public.dismiss_first_visit_guide(
  '27900000-0000-0000-0000-000000000001', 'owned-tooltip-seen');
select ok(
  'owned-tooltip-seen' = any(public.get_first_visit_guides('27900000-0000-0000-0000-000000000001')),
  '나의 소장템 말풍선을 본 기록을 계정에 남긴다'
);

select * from finish();
rollback;
