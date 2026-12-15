begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select no_plan();

insert into auth.users (id, email) values
 ('f8600000-0000-0000-0000-000000000001', 'memo-a@test.dev'),
 ('f8600000-0000-0000-0000-000000000002', 'memo-b@test.dev');
insert into public.products (user_id, url, name) values
 ('f8600000-0000-0000-0000-000000000001', 'https://memo.test/a', '내 상품'),
 ('f8600000-0000-0000-0000-000000000001', 'https://memo.test/cascade', '삭제할 상품'),
 ('f8600000-0000-0000-0000-000000000002', 'https://memo.test/b', '남의 상품');
select set_config('test.memo_own', (select id::text from public.products where url = 'https://memo.test/a'), true);
select set_config('test.memo_cascade', (select id::text from public.products where url = 'https://memo.test/cascade'), true);
select set_config('test.memo_other', (select id::text from public.products where url = 'https://memo.test/b'), true);

set local role anon;
select throws_ok(
  $$select public.get_product_memo(current_setting('test.memo_own')::bigint)$$,
  '42501', null, '비회원은 메모를 읽을 수 없음'
);
select throws_ok(
  $$select public.set_product_memo(current_setting('test.memo_own')::bigint, '메모')$$,
  '42501', null, '비회원은 메모를 쓸 수 없음'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"f8600000-0000-0000-0000-000000000001","role":"authenticated"}';
select is(public.get_product_memo(current_setting('test.memo_own')::bigint), null::text, '기존 상품에는 메모가 없음');
select throws_ok(
  $$select body from private.product_memos$$, '42501', null, '회원도 메모 테이블에 직접 접근할 수 없음'
);
select is(
  public.set_product_memo(current_setting('test.memo_own')::bigint, repeat('가', 499) || E'\r\n\r\n' || '👩‍👩‍👦'),
  repeat('가', 499) || E'\n\n' || '👩‍👩‍👦',
  '조합 이모지는 한 자로 세고 줄바꿈은 보존하되 글자 수에서는 제외'
);
select is(
  public.get_product_memo(current_setting('test.memo_own')::bigint),
  repeat('가', 499) || E'\n\n' || '👩‍👩‍👦',
  '나중에 같은 상품의 메모를 다시 읽을 수 있음'
);
select throws_ok(
  $$select public.set_product_memo(current_setting('test.memo_own')::bigint, repeat('가', 501))$$,
  '22023', 'invalid_product_memo', '서버 직접 호출에서도 501자 거부'
);
select throws_ok(
  $$select public.set_product_memo(current_setting('test.memo_own')::bigint, E' \n\t' || U&'\3000')$$,
  '22023', 'invalid_product_memo', '공백·줄바꿈만 있는 저장을 거부'
);
select is(
  public.get_product_memo(current_setting('test.memo_own')::bigint),
  repeat('가', 499) || E'\n\n' || '👩‍👩‍👦',
  '검증 실패 후 마지막으로 저장된 메모가 남음'
);
select is(
  public.set_product_memo(current_setting('test.memo_own')::bigint, repeat('👨‍👩‍👧‍👦', 500)),
  repeat('👨‍👩‍👧‍👦', 500),
  '바이트 상한을 추가해도 조합 이모지 500자는 저장할 수 있음'
);
select is(
  octet_length(public.set_product_memo(
    current_setting('test.memo_own')::bigint, 'memo' || repeat(E'\n', 32764)
  )),
  32768,
  '정확히 32 KiB인 메모는 저장할 수 있음'
);
select throws_ok(
  $$select public.set_product_memo(current_setting('test.memo_own')::bigint, 'a' || repeat(E'\r\n', 16384))$$,
  '22023', 'invalid_product_memo', '정규화하면 줄어드는 입력도 원본이 상한을 넘으면 거부'
);
select is(
  public.get_product_memo(current_setting('test.memo_own')::bigint),
  'memo' || repeat(E'\n', 32764),
  '바이트 상한 초과 요청은 기존 메모를 변경하지 않음'
);
reset role;
select throws_ok(
  $$update private.product_memos set body = 'memo' || repeat(E'\n', 32765)
    where product_id = current_setting('test.memo_own')::bigint$$,
  '23514', 'new row for relation "product_memos" violates check constraint "product_memos_body_size_check"',
  '테이블 제약도 상한을 넘는 메모의 저장을 막음'
);
set local role authenticated;
select throws_ok(
  $$select public.get_product_memo(current_setting('test.memo_other')::bigint)$$,
  '42501', 'product_not_found', '다른 회원의 상품 메모 조회 차단'
);
select throws_ok(
  $$select public.set_product_memo(current_setting('test.memo_other')::bigint, '남의 메모')$$,
  '42501', 'product_not_found', '다른 회원의 상품 메모 저장 차단'
);
select throws_ok(
  $$select public.delete_product_memo(current_setting('test.memo_other')::bigint)$$,
  '42501', 'product_not_found', '다른 회원의 상품 메모 삭제 차단'
);
select is(public.set_product_memo(current_setting('test.memo_own')::bigint, U&'e\0301'), 'é', '저장 시 NFC 정규화');
select throws_ok(
  $$select public.set_product_memo(current_setting('test.memo_own')::bigint, null)$$,
  '22023', 'invalid_product_memo', '빈 저장 요청이 기존 메모를 삭제하지 않음'
);
select is(public.delete_product_memo(current_setting('test.memo_own')::bigint), null::text, '명시적 삭제');
select is(public.get_product_memo(current_setting('test.memo_own')::bigint), null::text, '삭제한 메모를 다시 읽으면 비어 있음');
select is(public.delete_product_memo(current_setting('test.memo_own')::bigint), null::text, '삭제를 재시도할 수 있음');
select is(public.set_product_memo(current_setting('test.memo_own')::bigint, '계정과 함께 삭제'), '계정과 함께 삭제', '탈퇴 확인용 메모 저장');
select is(public.set_product_memo(current_setting('test.memo_cascade')::bigint, '상품과 함께 삭제'), '상품과 함께 삭제', '상품 삭제 확인용 메모 저장');
delete from public.products where id = current_setting('test.memo_cascade')::bigint;
reset role;
select ok(
  not exists (select 1 from private.product_memos where product_id = current_setting('test.memo_cascade')::bigint),
  '상품 삭제 시 연결된 메모 삭제'
);

update public.profiles set status = 'suspended', suspended_at = now()
where id = 'f8600000-0000-0000-0000-000000000001';
set local role authenticated;
select throws_ok(
  $$select public.get_product_memo(current_setting('test.memo_own')::bigint)$$,
  '42501', null, '정지 계정은 기존 메모를 읽을 수 없음'
);
select throws_ok(
  $$select public.delete_product_memo(current_setting('test.memo_own')::bigint)$$,
  '42501', null, '정지 계정은 기존 메모를 삭제할 수 없음'
);
reset role;
delete from auth.users where id = 'f8600000-0000-0000-0000-000000000001';
select ok(
  not exists (select 1 from private.product_memos where product_id = current_setting('test.memo_own')::bigint),
  '탈퇴로 상품이 삭제될 때 메모도 삭제'
);

select * from finish();
rollback;
