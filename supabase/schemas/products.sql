create table public.products (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  url text not null,
  name text not null,
  brand text,
  -- null은 가격 정보 없음, 0은 사용자가 직접 입력한 0원(SAVE-005).
  price integer,
  -- null이면 Placeholder. 저장 뒤에는 바꿀 수 없다(PDT-006). CSV 상품만 fill_product_image로 한 번 채운다.
  image_url text,
  -- 이미지를 읽어 본 시각. null이면 아직 시도하지 않은 CSV 상품이다.
  image_checked_at timestamptz,
  -- 추출된 카테고리·연령 표시. 상품명 수정으로 원래 제한 표시를 지우지 않는다.
  restriction_labels text[] not null default '{}',
  -- 나의 소장템에 든 상품은 null이다(PDT-008).
  wish_level public.wish_level,
  -- 소장 직전 위시레벨. 소장을 해제하면 wish_level로 되돌리고 비운다(PDT-008·FLD-014, #279).
  owned_previous_wish_level public.wish_level,
  -- CSV로 가져온 상품은 원래 등록일을 넣는다.
  saved_at timestamptz not null default now(),
  -- ISS-146 저장 출처. 컬럼 추가 전 상품과 이전 버전 앱이 저장한 상품은 null이고 분석에는 unknown으로 보낸다.
  source text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint products_id_user_id_key unique (id, user_id),
  constraint products_user_id_url_key unique (user_id, url),
  constraint products_url_https check (url ~* '^https://'),
  -- 상품명·브랜드는 명세가 NFC 정규화 후 문자 수라 char_length로 센다.
  constraint products_name_length check (char_length(name) between 1 and 100),
  constraint products_brand_length check (char_length(brand) between 1 and 30),
  constraint products_price_non_negative check (price >= 0),
  constraint products_source_check check (source in ('direct', 'share', 'community', 'import'))
);

create index products_user_id_saved_at_idx on public.products (user_id, saved_at desc, id desc);

create table public.product_folders (
  product_id bigint not null,
  folder_id bigint not null,
  user_id uuid not null default auth.uid(),
  -- FLD-001 최근 담은 순, PDT-008 소장 처리 시각으로 쓴다.
  created_at timestamptz not null default now(),
  primary key (product_id, folder_id),
  -- 본인 상품을 본인 폴더에만 담을 수 있게 소유자까지 묶는다.
  constraint product_folders_product_fkey foreign key (product_id, user_id)
    references public.products (id, user_id) on delete cascade,
  constraint product_folders_folder_fkey foreign key (folder_id, user_id)
    references public.folders (id, user_id) on delete cascade
);

create index product_folders_folder_id_created_at_idx
on public.product_folders (folder_id, created_at desc);
create index product_folders_user_id_idx on public.product_folders (user_id);

create trigger products_set_updated_at
before update on public.products
for each row execute function private.set_updated_at();

create or replace function private.is_restricted_product(product_name text, labels text[] default '{}')
returns boolean language sql immutable set search_path = '' as $$
  select exists (
    select 1
    from unnest(array[coalesce(product_name, '')] || coalesce(labels, '{}')) as source(value)
    cross join unnest(array[
      '성인','19금','19세','19+','18+','성인인증','청소년유해','청소년 구매불가','미성년자 구매불가',
      '주류','소주','맥주','와인','위스키','보드카','막걸리','사케','리큐르','칵테일',
      '담배','전자담배','니코틴','궐련','시가','vape','cigarette',
      '성인용품','섹스토이','섹스 토이','딜도','바이브레이터','자위기구','애널플러그',
      '성인영상','성인만화','성인잡지','adult','sex toy'
    ]) as keyword(value)
    where strpos(
      regexp_replace(lower(normalize(source.value, NFKC)), '[[:space:]]+', '', 'g'),
      regexp_replace(lower(normalize(keyword.value, NFKC)), '[[:space:]]+', '', 'g')
    ) > 0
  );
$$;

create or replace function private.normalize_product()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.url := btrim(new.url);
  new.name := normalize(btrim(new.name), NFC);
  new.brand := nullif(normalize(btrim(new.brand), NFC), '');
  if private.is_restricted_product(new.name, new.restriction_labels) then
    raise exception 'restricted_product' using errcode = '22023';
  end if;
  -- 원문 전체를 검사한 뒤에만 저장 크기를 줄여 뒤쪽의 제한 키워드를 놓치지 않는다.
  new.restriction_labels := array(
    select left(normalize(btrim(label), NFC), 100)
    from unnest(new.restriction_labels) with ordinality as source(label, position)
    where btrim(label) <> ''
    order by position
    limit 10
  );
  return new;
end;
$$;

create trigger products_normalize
before insert or update of url, name, brand, restriction_labels on public.products
for each row execute function private.normalize_product();

-- 저장(save_product)과 CSV 가져오기가 같은 기준으로 검사하도록 한곳에 둔다.
-- 상품명·브랜드는 정규화한 값으로 센다. 넘으면 직접 입력은 거부하고, 자동 추출·CSV는 호출하는 쪽에서 상한까지 잘라 넘긴다.
create or replace function private.product_input_error(
  product_url text,
  product_name text,
  product_brand text,
  product_price integer
)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  clean_name text := normalize(btrim(coalesce(product_name, '')), NFC);
  clean_brand text := normalize(btrim(coalesce(product_brand, '')), NFC);
begin
  if product_url is null or btrim(product_url) !~* '^https://' then
    return 'invalid_url';
  end if;
  if clean_name = '' then
    return 'name_required';
  end if;
  if private.is_restricted_product(clean_name) then
    return 'restricted_product';
  end if;
  if char_length(clean_name) > 100 then
    return 'name_too_long';
  end if;
  if char_length(clean_brand) > 30 then
    return 'brand_too_long';
  end if;
  if product_price < 0 then
    return 'invalid_price';
  end if;
  return null;
end;
$$;

-- FLD-001 상품을 담은 시각만 순서를 바꾼다. 빼거나 지워도 되돌리지 않는다.
create or replace function private.touch_folder_last_added()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.folders set last_added_at = new.created_at where id = new.folder_id;
  return new;
end;
$$;

create trigger product_folders_touch_folder
after insert on public.product_folders
for each row execute function private.touch_folder_last_added();

-- PDT-008 나의 소장템에 든 상품은 위시레벨이 없다. 소장 처리는 set_owned가 위시레벨을 먼저 비운다.
create or replace function private.reject_owned_product_wish_level()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.product_folders pf
    join public.folders f on f.id = pf.folder_id
    where pf.product_id = new.id and f.kind = 'owned'
  ) then
    raise exception 'owned_product_wish_level' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger products_reject_owned_wish_level
before update of wish_level on public.products
for each row
when (new.wish_level is not null)
execute function private.reject_owned_product_wish_level();

create or replace function private.reject_wish_level_in_owned_folder()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.folders f
    join public.products p on p.id = new.product_id
    where f.id = new.folder_id and f.kind = 'owned' and p.wish_level is not null
  ) then
    raise exception 'owned_product_wish_level' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger product_folders_reject_owned_wish_level
before insert on public.product_folders
for each row execute function private.reject_wish_level_in_owned_folder();

-- PDT-008·FLD-014 나의 소장템에서 빠지면(바구니·폴더 관리·폴더 상세 빼기 등 경로와 무관) 소장 직전 위시레벨로 되돌린다.
create or replace function private.restore_wish_level_after_unowned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.products p
  set wish_level = p.owned_previous_wish_level, owned_previous_wish_level = null
  from public.folders f
  where f.id = old.folder_id and f.kind = 'owned' and p.id = old.product_id;
  return old;
end;
$$;

create trigger product_folders_restore_wish_level
after delete on public.product_folders
for each row execute function private.restore_wish_level_after_unowned();

create or replace function private.save_product(
  product_url text,
  product_name text,
  product_brand text default null,
  product_price integer default null,
  product_image_url text default null,
  product_wish_level public.wish_level default null,
  folder_ids bigint[] default null,
  product_restriction_labels text[] default '{}',
  product_source text default null
)
returns table (product_id bigint, is_duplicate boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  input_error text;
  saved_id bigint;
  is_owned boolean;
begin
  perform private.assert_account_access();
  if current_user_id is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  input_error := private.product_input_error(product_url, product_name, product_brand, product_price);
  if private.is_restricted_product(product_name, product_restriction_labels) then
    input_error := 'restricted_product';
  end if;
  if input_error is not null then
    raise exception '%', input_error using errcode = '22023';
  end if;

  select p.id into saved_id
  from public.products p
  where p.user_id = current_user_id and p.url = btrim(product_url);
  if saved_id is not null then
    return query select saved_id, true;
    return;
  end if;

  is_owned := exists (
    select 1 from public.folders f
    where f.id = any (coalesce(folder_ids, '{}')) and f.user_id = current_user_id and f.kind = 'owned'
  );

  insert into public.products (user_id, url, name, brand, price, image_url, image_checked_at, wish_level, restriction_labels, source)
  values (
    current_user_id,
    product_url,
    product_name,
    product_brand,
    product_price,
    product_image_url,
    now(),
    case when is_owned then null else product_wish_level end,
    coalesce(product_restriction_labels, '{}'),
    product_source
  )
  on conflict on constraint products_user_id_url_key do nothing
  returning id into saved_id;

  -- 같은 링크를 동시에 저장하면 먼저 들어간 상품을 돌려준다.
  if saved_id is null then
    select p.id into saved_id
    from public.products p
    where p.user_id = current_user_id and p.url = btrim(product_url);
    return query select saved_id, true;
    return;
  end if;

  insert into public.product_folders (product_id, folder_id, user_id)
  select saved_id, folder_id, current_user_id
  from unnest(coalesce(folder_ids, '{}')) as folder_id
  on conflict do nothing;

  return query select saved_id, false;
end;
$$;

create or replace function private.set_owned(
  target_product_id bigint,
  is_owned boolean,
  keep_other_folders boolean default true,
  new_wish_level public.wish_level default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

create or replace function public.save_product(
  product_url text,
  product_name text,
  product_brand text default null,
  product_price integer default null,
  product_image_url text default null,
  product_wish_level public.wish_level default null,
  folder_ids bigint[] default null,
  product_restriction_labels text[] default '{}',
  product_source text default null
)
returns table (product_id bigint, is_duplicate boolean)
language sql
security invoker
set search_path = ''
as $$
  select * from private.save_product(
    product_url,
    product_name,
    product_brand,
    product_price,
    product_image_url,
    product_wish_level,
    folder_ids,
    product_restriction_labels,
    product_source
  );
$$;

create or replace function public.set_owned(
  target_product_id bigint,
  is_owned boolean,
  keep_other_folders boolean default true,
  new_wish_level public.wish_level default null
)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.set_owned(target_product_id, is_owned, keep_other_folders, new_wish_level);
$$;

-- PDT-003·008 폴더 관리 시트의 최종 선택을 한 트랜잭션으로 반영한다. 앱은 이전 상태를 들고 계산하지 않고
-- 최종 폴더 목록만 넘긴다. 상품 행을 잠가 같은 상품을 동시에 저장해도 차례로 처리된다.
create or replace function private.set_product_folders(
  target_product_id bigint,
  folder_ids bigint[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  selected bigint[] := coalesce(folder_ids, '{}');
  owned_folder_id bigint;
  is_owned boolean;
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

  -- 남의 폴더나 없는 폴더가 섞이면 아무것도 바꾸지 않는다.
  if exists (
    select 1 from unnest(selected) as picked(id)
    where not exists (
      select 1 from public.folders f where f.id = picked.id and f.user_id = current_user_id
    )
  ) then
    raise exception 'folder_not_found' using errcode = '22023';
  end if;

  select id into owned_folder_id
  from public.folders
  where user_id = current_user_id and kind = 'owned';

  select exists (
    select 1 from public.product_folders
    where product_id = target_product_id and folder_id = owned_folder_id
  ) into is_owned;

  -- 나의 소장템은 위시레벨 규칙이 있어 set_owned로만 넣고 뺀다.
  if (owned_folder_id = any(selected)) is distinct from is_owned then
    perform private.set_owned(target_product_id, owned_folder_id = any(selected));
  end if;

  delete from public.product_folders pf
  using public.folders f
  where pf.product_id = target_product_id
    and f.id = pf.folder_id
    and f.kind = 'custom'
    and not (pf.folder_id = any(selected));

  insert into public.product_folders (product_id, folder_id, user_id)
  select target_product_id, f.id, current_user_id
  from public.folders f
  where f.user_id = current_user_id and f.kind = 'custom' and f.id = any(selected)
  on conflict do nothing;
end;
$$;

create or replace function public.set_product_folders(
  target_product_id bigint,
  folder_ids bigint[]
)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.set_product_folders(target_product_id, folder_ids);
$$;

-- ALL에서 선택한 상품을 대상 폴더에 추가한다. 기존 소속은 그대로 둔다.
create or replace function private.add_products_to_folders(
  target_product_ids bigint[],
  folder_ids bigint[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

create or replace function public.add_products_to_folders(
  target_product_ids bigint[],
  folder_ids bigint[]
)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.add_products_to_folders(target_product_ids, folder_ids);
$$;

-- FLD-013 폴더 상세에서 선택한 상품을 다른 폴더 1개로 옮긴다. 원래 폴더 외 소속은 그대로 둔다.
-- 실제로 옮긴 개수를 돌려줘 앱이 전부 건너뛴 요청을 완료로 알리지 않게 한다.
-- 나의 소장템으로 옮길 때 다른 일반 폴더에도 든 상품이 있으면 keep_other_folders를 받아야 진행한다(MSG-PDT-009).
create or replace function private.move_products_to_folder(
  target_product_ids bigint[],
  source_folder_id bigint,
  target_folder_id bigint,
  keep_other_folders boolean default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

create or replace function public.move_products_to_folder(
  target_product_ids bigint[],
  source_folder_id bigint,
  target_folder_id bigint,
  keep_other_folders boolean default null
)
returns integer
language sql
security invoker
set search_path = ''
as $$
  select private.move_products_to_folder(target_product_ids, source_folder_id, target_folder_id, keep_other_folders);
$$;

-- FLD-014 폴더 상세에서 선택한 상품을 이 폴더에서만 뺀다. 나의 소장템이면 소장 해제다. 실제로 뺀 개수를 돌려준다.
create or replace function private.remove_products_from_folder(
  target_product_ids bigint[],
  folder_id bigint
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

create or replace function public.remove_products_from_folder(
  target_product_ids bigint[],
  folder_id bigint
)
returns integer
language sql
security invoker
set search_path = ''
as $$
  select private.remove_products_from_folder(target_product_ids, folder_id);
$$;

-- ALL-006·FLD-014 선택 아이템 삭제. 본인 상품 삭제 RLS를 그대로 쓰고 한 번에 100개까지만 받는다(ISS-153).
-- 지울 수 없는 아이템이 하나라도 섞이면 전부 되돌린다(ISS-152 전부 성공 또는 전부 미반영).
create or replace function public.delete_products(target_product_ids bigint[])
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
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
$$;

revoke execute on function private.normalize_product() from public, anon, authenticated;
revoke execute on function private.is_restricted_product(text, text[]) from public, anon;
grant execute on function private.is_restricted_product(text, text[]) to authenticated;
revoke execute on function private.touch_folder_last_added() from public, anon, authenticated;
revoke execute on function private.reject_owned_product_wish_level() from public, anon, authenticated;
revoke execute on function private.reject_wish_level_in_owned_folder() from public, anon, authenticated;
revoke execute on function private.restore_wish_level_after_unowned() from public, anon, authenticated;
revoke execute on function private.product_input_error(text, text, text, integer) from public, anon, authenticated;
revoke execute on function private.save_product(text, text, text, integer, text, public.wish_level, bigint[], text[], text) from public, anon;
revoke execute on function private.set_owned(bigint, boolean, boolean, public.wish_level) from public, anon;
revoke execute on function private.set_product_folders(bigint, bigint[]) from public, anon;
grant execute on function private.set_product_folders(bigint, bigint[]) to authenticated;
grant execute on function private.save_product(text, text, text, integer, text, public.wish_level, bigint[], text[], text) to authenticated;
grant execute on function private.set_owned(bigint, boolean, boolean, public.wish_level) to authenticated;

revoke execute on function public.save_product(text, text, text, integer, text, public.wish_level, bigint[], text[], text) from public, anon;
revoke execute on function public.set_owned(bigint, boolean, boolean, public.wish_level) from public, anon;
revoke execute on function public.set_product_folders(bigint, bigint[]) from public, anon;
grant execute on function public.set_product_folders(bigint, bigint[]) to authenticated;
revoke execute on function private.add_products_to_folders(bigint[], bigint[]),
  public.add_products_to_folders(bigint[], bigint[]) from public, anon, service_role;
grant execute on function private.add_products_to_folders(bigint[], bigint[]),
  public.add_products_to_folders(bigint[], bigint[]) to authenticated;
revoke execute on function private.move_products_to_folder(bigint[], bigint, bigint, boolean),
  public.move_products_to_folder(bigint[], bigint, bigint, boolean),
  private.remove_products_from_folder(bigint[], bigint),
  public.remove_products_from_folder(bigint[], bigint) from public, anon, service_role;
grant execute on function private.move_products_to_folder(bigint[], bigint, bigint, boolean),
  public.move_products_to_folder(bigint[], bigint, bigint, boolean),
  private.remove_products_from_folder(bigint[], bigint),
  public.remove_products_from_folder(bigint[], bigint) to authenticated;
revoke execute on function public.delete_products(bigint[]) from public, anon, service_role;
grant execute on function public.delete_products(bigint[]) to authenticated;
grant execute on function public.save_product(text, text, text, integer, text, public.wish_level, bigint[], text[], text) to authenticated;
grant execute on function public.set_owned(bigint, boolean, boolean, public.wish_level) to authenticated;

alter table public.products enable row level security;
alter table public.product_folders enable row level security;

revoke all on table public.products from anon, authenticated;
grant select, delete on table public.products to authenticated;
grant update (name, brand, price, wish_level) on table public.products to authenticated;

-- 앱은 일반 폴더에만 직접 담거나 뺀다. 나의 소장템 변경은 RPC가 처리한다.
revoke all on table public.product_folders from anon, authenticated;
grant select, delete on table public.product_folders to authenticated;
grant insert (product_id, folder_id) on table public.product_folders to authenticated;

create policy "products_select_own"
on public.products
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "products_update_own"
on public.products
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "products_delete_own"
on public.products
for delete
to authenticated
using ((select auth.uid()) = user_id);

create policy "product_folders_select_own"
on public.product_folders
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "product_folders_insert_own_custom"
on public.product_folders
for insert
to authenticated
with check (
  (select auth.uid()) = user_id
  and exists (
    select 1 from public.folders f
    where f.id = folder_id and f.user_id = (select auth.uid()) and f.kind = 'custom'
  )
);

create policy "product_folders_delete_own_custom"
on public.product_folders
for delete
to authenticated
using (
  (select auth.uid()) = user_id
  and exists (
    select 1 from public.folders f
    where f.id = folder_id and f.user_id = (select auth.uid()) and f.kind = 'custom'
  )
);

-- CSV 상품 이미지를 기기에서 읽어 한 번만 채운다. 못 읽었으면 null로 시도 시각만 남겨 다시 열지 않는다.
create or replace function private.fill_product_image(target_product_id bigint, product_image_url text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  viewer_id uuid := (select auth.uid());
  saved_url text;
begin
  perform private.assert_account_access();
  if viewer_id is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if product_image_url !~* '^https://' or char_length(product_image_url) > 2048 then
    raise exception 'invalid_image_url' using errcode = '22023';
  end if;
  update public.products
  set image_url = product_image_url, image_checked_at = now()
  where id = target_product_id and user_id = viewer_id and image_url is null and image_checked_at is null
  returning image_url into saved_url;
  if found then return saved_url; end if;
  select image_url into saved_url from public.products where id = target_product_id and user_id = viewer_id;
  if not found then
    raise exception 'product_not_found' using errcode = '42501';
  end if;
  return saved_url;
end;
$$;

create or replace function public.fill_product_image(target_product_id bigint, product_image_url text default null)
returns text
language sql
security invoker
set search_path = ''
as $$
  select private.fill_product_image(target_product_id, product_image_url);
$$;

revoke execute on function private.fill_product_image(bigint, text), public.fill_product_image(bigint, text) from public, anon;
grant execute on function private.fill_product_image(bigint, text), public.fill_product_image(bigint, text) to authenticated;

create table private.product_memos (
  product_id bigint primary key references public.products(id) on delete cascade,
  body text not null,
  constraint product_memos_body_size_check check (octet_length(body) <= 32768),
  constraint product_memos_body_check check (
    body = normalize(body, NFC)
    and strpos(body, E'\r') = 0
    and body ~ U&'[^\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]'
    and private.folder_name_within_limit(replace(body, E'\n', ''), 500)
  )
);

alter table private.product_memos enable row level security;
revoke all on table private.product_memos from public, anon, authenticated;

create or replace function private.get_product_memo(target_product_id bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

create or replace function private.set_product_memo(target_product_id bigint, memo_body text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

create or replace function public.get_product_memo(target_product_id bigint)
returns text
language sql
security invoker
set search_path = ''
as $$
  select private.get_product_memo(target_product_id);
$$;

create or replace function public.set_product_memo(target_product_id bigint, memo_body text)
returns text
language sql
security invoker
set search_path = ''
as $$
  select private.set_product_memo(target_product_id, coalesce(memo_body, ''));
$$;

create or replace function public.delete_product_memo(target_product_id bigint)
returns text
language sql
security invoker
set search_path = ''
as $$
  select private.set_product_memo(target_product_id, null);
$$;

revoke execute on function private.get_product_memo(bigint), private.set_product_memo(bigint, text),
  public.get_product_memo(bigint), public.set_product_memo(bigint, text),
  public.delete_product_memo(bigint) from public, anon;
grant execute on function private.get_product_memo(bigint), private.set_product_memo(bigint, text),
  public.get_product_memo(bigint), public.set_product_memo(bigint, text),
  public.delete_product_memo(bigint) to authenticated;
