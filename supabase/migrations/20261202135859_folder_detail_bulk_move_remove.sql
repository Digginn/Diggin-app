SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION private.move_products_to_folder (
  target_product_ids bigint[],
  source_folder_id   bigint,
  target_folder_id   bigint,
  keep_other_folders boolean  DEFAULT NULL::boolean
)
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  current_user_id uuid := (select auth.uid());
  locked_count bigint;
  is_owned_target boolean;
  moving_ids bigint[];
begin
  perform private.assert_account_access();
  if coalesce(cardinality(target_product_ids), 0) = 0
     or exists (select 1 from unnest(target_product_ids) as picked(id) where picked.id is null)
     or source_folder_id is null or target_folder_id is null or source_folder_id = target_folder_id then
    raise exception 'invalid_folder_selection' using errcode = '22023';
  end if;

  -- add_products_to_folders와 같은 순서(상품 → 폴더, ID 순)로 잠근다.
  perform p.id from public.products p
  where p.user_id = current_user_id and p.id = any(target_product_ids)
  order by p.id for update;
  get diagnostics locked_count = row_count;
  if locked_count <> (select count(distinct picked.id) from unnest(target_product_ids) as picked(id)) then
    raise exception 'product_not_found' using errcode = '22023';
  end if;

  perform f.id from public.folders f
  where f.user_id = current_user_id and f.id in (source_folder_id, target_folder_id)
  order by f.id for no key update;
  get diagnostics locked_count = row_count;
  if locked_count <> 2 then
    raise exception 'folder_not_found' using errcode = '22023';
  end if;

  -- 다른 기기에서 이미 원래 폴더에서 빠진 상품은 건드리지 않는다. 옛 목록에서 보낸 요청이 다른 소속을 지우지 않게 한다.
  moving_ids := array(
    select pf.product_id from public.product_folders pf
    where pf.folder_id = source_folder_id and pf.product_id = any(target_product_ids)
  );
  if cardinality(moving_ids) = 0 then
    return 0;
  end if;

  select f.kind = 'owned' into is_owned_target from public.folders f where f.id = target_folder_id;
  if is_owned_target then
    if keep_other_folders is null and exists (
      select 1 from public.product_folders pf
      join public.folders f on f.id = pf.folder_id
      where pf.product_id = any(moving_ids) and f.kind = 'custom' and pf.folder_id <> source_folder_id
    ) then
      raise exception 'keep_other_folders_required' using errcode = 'P0001';
    end if;
    update public.products p set wish_level = null
    where p.user_id = current_user_id and p.id = any(moving_ids) and p.wish_level is not null;
    if not coalesce(keep_other_folders, true) then
      delete from public.product_folders pf
      using public.folders f
      where f.id = pf.folder_id and f.kind = 'custom' and pf.product_id = any(moving_ids);
    end if;
  end if;

  -- 나의 소장템에서 빼면 소장 해제다. 위시레벨은 비운 채로 둔다(PDT-008).
  delete from public.product_folders pf
  where pf.folder_id = source_folder_id and pf.product_id = any(moving_ids);

  insert into public.product_folders (product_id, folder_id, user_id)
  select moving.id, target_folder_id, current_user_id
  from unnest(moving_ids) as moving(id)
  on conflict (product_id, folder_id) do nothing;
  return cardinality(moving_ids);
end;
$function$;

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

CREATE OR REPLACE FUNCTION public.move_products_to_folder (
  target_product_ids bigint[],
  source_folder_id   bigint,
  target_folder_id   bigint,
  keep_other_folders boolean  DEFAULT NULL::boolean
)
  RETURNS integer
  LANGUAGE sql
  SET search_path TO ''
  AS $function$
  select private.move_products_to_folder(target_product_ids, source_folder_id, target_folder_id, keep_other_folders);
$function$;

REVOKE ALL ON FUNCTION "public"."move_products_to_folder"(bigint[], bigint, bigint, boolean) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.remove_products_from_folder (
  target_product_ids bigint[],
  folder_id          bigint
)
  RETURNS integer
  LANGUAGE sql
  SET search_path TO ''
  AS $function$
  select private.remove_products_from_folder(target_product_ids, folder_id);
$function$;

REVOKE ALL ON FUNCTION "public"."remove_products_from_folder"(bigint[], bigint) FROM PUBLIC, "anon", "service_role";

REVOKE ALL ON FUNCTION "private"."move_products_to_folder"(bigint[], bigint, bigint, boolean) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."move_products_to_folder"(bigint[], bigint, bigint, boolean) TO "authenticated";

REVOKE ALL ON FUNCTION "private"."remove_products_from_folder"(bigint[], bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."remove_products_from_folder"(bigint[], bigint) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."move_products_to_folder"(bigint[], bigint, bigint, boolean) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."move_products_to_folder"(bigint[], bigint, bigint, boolean) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."move_products_to_folder"(bigint[], bigint, bigint, boolean) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."remove_products_from_folder"(bigint[], bigint) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."remove_products_from_folder"(bigint[], bigint) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."remove_products_from_folder"(bigint[], bigint) TO "postgres";
