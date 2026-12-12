SET local check_function_bodies = off;

ALTER TABLE "private"."first_visit_guides"
  DROP CONSTRAINT "first_visit_guides_guide_kind_check";

ALTER TABLE "public"."products"
  ADD COLUMN "owned_previous_wish_level" public.wish_level;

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

  -- set_owned와 같이 소장템에 담기 전에 위시레벨을 비우고 해제 때 되돌릴 값으로 남긴다.
  if exists (select 1 from public.folders f where f.id = any(folder_ids) and f.kind = 'owned') then
    update public.products p set owned_previous_wish_level = p.wish_level, wish_level = null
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

CREATE OR REPLACE FUNCTION private.dismiss_first_visit_guide (
  target_user_id    uuid,
  target_guide_kind text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  viewer_id uuid := (select auth.uid());
begin
  perform private.assert_account_access();
  if target_user_id is distinct from viewer_id then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if target_guide_kind is null or target_guide_kind not in ('all', 'folder', 'item-detail', 'folder-detail', 'owned-tooltip') then
    raise exception 'invalid_guide_kind' using errcode = '22023';
  end if;
  insert into private.first_visit_guides (user_id, guide_kind)
  values (viewer_id, target_guide_kind)
  on conflict (user_id, guide_kind) do nothing;
end;
$function$;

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
    update public.products p set owned_previous_wish_level = p.wish_level, wish_level = null
    where p.user_id = current_user_id and p.id = any(moving_ids) and p.wish_level is not null;
    if not coalesce(keep_other_folders, true) then
      delete from public.product_folders pf
      using public.folders f
      where f.id = pf.folder_id and f.kind = 'custom' and pf.product_id = any(moving_ids);
    end if;
  end if;

  -- 나의 소장템에서 빼면 소장 해제다. 트리거가 소장 직전 위시레벨로 되돌린다(PDT-008).
  delete from public.product_folders pf
  where pf.folder_id = source_folder_id and pf.product_id = any(moving_ids);

  insert into public.product_folders (product_id, folder_id, user_id)
  select moving.id, target_folder_id, current_user_id
  from unnest(moving_ids) as moving(id)
  on conflict (product_id, folder_id) do nothing;
  return cardinality(moving_ids);
end;
$function$;

CREATE OR REPLACE FUNCTION private.restore_wish_level_after_unowned()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  update public.products p
  set wish_level = p.owned_previous_wish_level, owned_previous_wish_level = null
  from public.folders f
  where f.id = old.folder_id and f.kind = 'owned' and p.id = old.product_id;
  return old;
end;
$function$;

CREATE OR REPLACE FUNCTION private.set_owned (
  target_product_id  bigint,
  is_owned           boolean,
  keep_other_folders boolean           DEFAULT true,
  new_wish_level     public.wish_level DEFAULT NULL::public.wish_level
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  current_user_id uuid := (select auth.uid());
  owned_folder_id bigint;
begin
  perform private.assert_account_access();
  if current_user_id is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  perform 1 from public.products
  where id = target_product_id and user_id = current_user_id
  for update;
  if not found then
    raise exception 'product_not_found' using errcode = '22023';
  end if;

  select id into owned_folder_id
  from public.folders
  where user_id = current_user_id and kind = 'owned';

  if is_owned then
    -- 이미 소장 중이면 wish_level이 null이라 저장해 둔 값을 지키도록 coalesce한다.
    update public.products
    set owned_previous_wish_level = coalesce(wish_level, owned_previous_wish_level), wish_level = null
    where id = target_product_id;
    insert into public.product_folders (product_id, folder_id, user_id)
    values (target_product_id, owned_folder_id, current_user_id)
    on conflict do nothing;
    if not keep_other_folders then
      delete from public.product_folders
      where product_id = target_product_id and folder_id <> owned_folder_id;
    end if;
  else
    -- 관계를 지우면 트리거가 소장 직전 위시레벨로 되돌린다. 해제하며 새로 고른 위시레벨이 있으면 그 값을 쓴다.
    delete from public.product_folders
    where product_id = target_product_id and folder_id = owned_folder_id;
    if new_wish_level is not null then
      update public.products set wish_level = new_wish_level where id = target_product_id;
    end if;
  end if;
end;
$function$;

ALTER TABLE "private"."first_visit_guides"
  ADD CONSTRAINT "first_visit_guides_guide_kind_check"
    CHECK ((guide_kind = ANY (ARRAY['all'::text, 'folder'::text, 'item-detail'::text, 'folder-detail'::text, 'owned-tooltip'::text])));

CREATE TRIGGER product_folders_restore_wish_level
  AFTER DELETE ON public.product_folders
  FOR EACH ROW
  EXECUTE FUNCTION private.restore_wish_level_after_unowned();

REVOKE ALL ON FUNCTION "private"."restore_wish_level_after_unowned"() FROM PUBLIC;
