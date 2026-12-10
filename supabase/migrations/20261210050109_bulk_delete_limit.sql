SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION private.remove_products_from_folder (
  target_product_ids bigint[],
  folder_id          bigint
)
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  current_user_id uuid := (select auth.uid());
  locked_count bigint;
  removed_count integer;
begin
  perform private.assert_account_access();
  if coalesce(cardinality(target_product_ids), 0) = 0 or folder_id is null
     or exists (select 1 from unnest(target_product_ids) as picked(id) where picked.id is null) then
    raise exception 'invalid_folder_selection' using errcode = '22023';
  end if;
  -- FLD-014 한 번에 100개까지만 처리하고 넘으면 전체를 거절한다(ISS-153).
  if cardinality(target_product_ids) > 100 then
    raise exception 'bulk_limit_exceeded' using errcode = '22023';
  end if;

  perform p.id from public.products p
  where p.user_id = current_user_id and p.id = any(target_product_ids)
  order by p.id for update;
  get diagnostics locked_count = row_count;
  if locked_count <> (select count(distinct picked.id) from unnest(target_product_ids) as picked(id)) then
    raise exception 'product_not_found' using errcode = '22023';
  end if;

  perform f.id from public.folders f
  where f.user_id = current_user_id and f.id = remove_products_from_folder.folder_id
  for no key update;
  if not found then
    raise exception 'folder_not_found' using errcode = '22023';
  end if;

  delete from public.product_folders pf
  where pf.folder_id = remove_products_from_folder.folder_id and pf.product_id = any(target_product_ids);
  get diagnostics removed_count = row_count;
  return removed_count;
end;
$function$;

CREATE OR REPLACE FUNCTION public.delete_products (
  target_product_ids bigint[]
)
  RETURNS integer
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
declare
  deleted_count integer;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if coalesce(cardinality(target_product_ids), 0) = 0
     or exists (select 1 from unnest(target_product_ids) as picked(id) where picked.id is null) then
    raise exception 'invalid_product_selection' using errcode = '22023';
  end if;
  if cardinality(target_product_ids) > 100 then
    raise exception 'bulk_limit_exceeded' using errcode = '22023';
  end if;
  delete from public.products p
  where p.user_id = (select auth.uid()) and p.id = any(target_product_ids);
  get diagnostics deleted_count = row_count;
  -- 이미 지워졌거나 다른 회원의 아이템이 있으면 예외로 위 삭제까지 되돌린다.
  if deleted_count <> (select count(distinct picked.id) from unnest(target_product_ids) as picked(id)) then
    raise exception 'product_not_found' using errcode = '22023';
  end if;
  return deleted_count;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."delete_products"(bigint[]) FROM PUBLIC, "anon", "service_role";

GRANT EXECUTE ON FUNCTION "public"."delete_products"(bigint[]) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."delete_products"(bigint[]) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."delete_products"(bigint[]) TO "postgres";
