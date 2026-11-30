CREATE OR REPLACE FUNCTION private.add_products_to_folders (
  target_product_ids bigint[],
  folder_ids         bigint[]
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  current_user_id uuid := (select auth.uid());
  locked_count bigint;
begin
  perform private.assert_account_access();
  if coalesce(cardinality(target_product_ids), 0) = 0 or coalesce(cardinality(folder_ids), 0) = 0
     or exists (select 1 from unnest(target_product_ids) as picked(id) where picked.id is null)
     or exists (select 1 from unnest(folder_ids) as picked(id) where picked.id is null) then
    raise exception 'invalid_folder_selection' using errcode = '22023';
  end if;

  -- 단건 변경과 같은 상품 행을 먼저 잠근다. 일괄 요청끼리는 ID 순서로 잠근다.
  perform p.id from public.products p
  where p.user_id = current_user_id and p.id = any(target_product_ids)
  order by p.id for update;
  get diagnostics locked_count = row_count;
  if locked_count <> (select count(distinct picked.id) from unnest(target_product_ids) as picked(id)) then
    raise exception 'product_not_found' using errcode = '22023';
  end if;

  -- 담는 동안 폴더 삭제와 last_added_at 변경을 직렬화한다.
  perform f.id from public.folders f
  where f.user_id = current_user_id and f.id = any(folder_ids)
  order by f.id for no key update;
  get diagnostics locked_count = row_count;
  if locked_count <> (select count(distinct picked.id) from unnest(folder_ids) as picked(id)) then
    raise exception 'folder_not_found' using errcode = '22023';
  end if;

  -- set_owned와 같이 소장템에 담기 전에 위시레벨을 비운다.
  if exists (select 1 from public.folders f where f.id = any(folder_ids) and f.kind = 'owned') then
    update public.products p set wish_level = null
    where p.user_id = current_user_id and p.id = any(target_product_ids) and p.wish_level is not null;
  end if;

  insert into public.product_folders (product_id, folder_id, user_id)
  select p.id, f.id, current_user_id
  from public.products p cross join public.folders f
  where p.user_id = current_user_id and p.id = any(target_product_ids)
    and f.user_id = current_user_id and f.id = any(folder_ids)
  on conflict (product_id, folder_id) do nothing;
end;
$function$;

CREATE OR REPLACE FUNCTION public.add_products_to_folders (
  target_product_ids bigint[],
  folder_ids         bigint[]
)
  RETURNS void
  LANGUAGE sql
  SET search_path TO ''
  AS $function$
  select private.add_products_to_folders(target_product_ids, folder_ids);
$function$;

revoke execute on function private.add_products_to_folders(bigint[], bigint[]),
  public.add_products_to_folders(bigint[], bigint[]) from public, anon, service_role;
grant execute on function private.add_products_to_folders(bigint[], bigint[]),
  public.add_products_to_folders(bigint[], bigint[]) to authenticated;
