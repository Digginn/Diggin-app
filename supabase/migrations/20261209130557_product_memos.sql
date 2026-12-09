-- Generated with Supabase pg-delta. Scope: item memo table and RPCs only.

CREATE TABLE "private"."product_memos" (
  "product_id" bigint NOT NULL,
  "body"       text   NOT NULL,
  CONSTRAINT "product_memos_pkey" PRIMARY KEY (product_id)
);

ALTER TABLE "private"."product_memos"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "private"."product_memos" FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION private.get_product_memo (
  target_product_id bigint
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  actor_id uuid := (select auth.uid());
  memo text;
begin
  if actor_id is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  perform private.assert_account_access();

  select m.body into memo
  from public.products p
  left join private.product_memos m on m.product_id = p.id
  where p.id = target_product_id and p.user_id = actor_id;

  if not found then
    raise exception 'product_not_found' using errcode = '42501';
  end if;
  return memo;
end;
$function$;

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
  if normalized_body !~ U&'[^\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]'
    or not private.folder_name_within_limit(replace(normalized_body, E'\n', ''), 500) then
    raise exception 'invalid_product_memo' using errcode = '22023';
  end if;

  insert into private.product_memos (product_id, body)
  values (target_product_id, normalized_body)
  on conflict (product_id) do update set body = excluded.body;
  return normalized_body;
end;
$function$;

CREATE OR REPLACE FUNCTION public.delete_product_memo (
  target_product_id bigint
)
  RETURNS text
  LANGUAGE sql
  SET search_path TO ''
  AS $function$
  select private.set_product_memo(target_product_id, null);
$function$;

REVOKE ALL ON FUNCTION "public"."delete_product_memo"(bigint) FROM PUBLIC, "anon";

CREATE OR REPLACE FUNCTION public.get_product_memo (
  target_product_id bigint
)
  RETURNS text
  LANGUAGE sql
  SET search_path TO ''
  AS $function$
  select private.get_product_memo(target_product_id);
$function$;

REVOKE ALL ON FUNCTION "public"."get_product_memo"(bigint) FROM PUBLIC, "anon";

CREATE OR REPLACE FUNCTION public.set_product_memo (
  target_product_id bigint,
  memo_body         text
)
  RETURNS text
  LANGUAGE sql
  SET search_path TO ''
  AS $function$
  select private.set_product_memo(target_product_id, coalesce(memo_body, ''));
$function$;

REVOKE ALL ON FUNCTION "public"."set_product_memo"(bigint, text) FROM PUBLIC, "anon";

ALTER TABLE "private"."product_memos"
  ADD CONSTRAINT "product_memos_product_id_fkey" FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;

REVOKE ALL ON FUNCTION "private"."get_product_memo"(bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."get_product_memo"(bigint) TO "authenticated";

REVOKE ALL ON FUNCTION "private"."set_product_memo"(bigint, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."set_product_memo"(bigint, text) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."delete_product_memo"(bigint) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."delete_product_memo"(bigint) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."delete_product_memo"(bigint) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."delete_product_memo"(bigint) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."get_product_memo"(bigint) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."get_product_memo"(bigint) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_product_memo"(bigint) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_product_memo"(bigint) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."set_product_memo"(bigint, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."set_product_memo"(bigint, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_product_memo"(bigint, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_product_memo"(bigint, text) TO "service_role";

ALTER TABLE "private"."product_memos"
  ADD CONSTRAINT "product_memos_body_check" CHECK (
    body = normalize(body, NFC)
    and strpos(body, E'\r') = 0
    and body ~ U&'[^\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]'
    and private.folder_name_within_limit(replace(body, E'\n', ''), 500)
  );
