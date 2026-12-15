SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION private.set_product_memo (
  target_product_id bigint,
  memo_body         text
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  actor_id uuid := (select auth.uid());
  normalized_body text;
begin
  if actor_id is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  perform private.assert_account_access();

  -- 원본 크기는 정규화나 상품 잠금을 수행하기 전에 제한한다.
  if octet_length(memo_body) > 32768 then
    raise exception 'invalid_product_memo' using errcode = '22023';
  end if;

  -- 같은 상품에 대한 저장·삭제를 직렬화하고, 저장 중 상품 삭제를 막는다.
  perform 1 from public.products
  where id = target_product_id and user_id = actor_id
  for no key update;

  if not found then
    raise exception 'product_not_found' using errcode = '42501';
  end if;

  if memo_body is null then
    delete from private.product_memos where product_id = target_product_id;
    return null;
  end if;

  normalized_body := normalize(replace(replace(memo_body, E'\r\n', E'\n'), E'\r', E'\n'), NFC);
  if octet_length(normalized_body) > 32768
    or normalized_body !~ U&'[^\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]'
    or not private.folder_name_within_limit(replace(normalized_body, E'\n', ''), 500) then
    raise exception 'invalid_product_memo' using errcode = '22023';
  end if;

  insert into private.product_memos (product_id, body)
  values (target_product_id, normalized_body)
  on conflict (product_id) do update set body = excluded.body;
  return normalized_body;
end;
$function$;

ALTER TABLE "private"."product_memos"
  ADD CONSTRAINT "product_memos_body_size_check" CHECK ((octet_length(body) <= 32768));
