create table public.app_update_releases (
  id bigint generated always as identity primary key,
  platform text not null,
  version text not null,
  build text not null,
  title text not null,
  changes text[] not null,
  minor_change text,
  published_at timestamptz,
  constraint app_update_releases_platform_check check (platform in ('ios', 'android')),
  constraint app_update_releases_version_check check (
    version ~ '^(0|[1-9][0-9]{0,8})([.](0|[1-9][0-9]{0,8})){2}$'
  ),
  constraint app_update_releases_build_check check (
    case
      when platform = 'android' then build ~ '^[1-9][0-9]{0,9}$'
      else build ~ '^(0|[1-9][0-9]{0,9})([.](0|[1-9][0-9]{0,9})){0,2}$'
    end
  ),
  constraint app_update_releases_title_check check (char_length(btrim(title)) between 1 and 80),
  constraint app_update_releases_changes_check check (
    array_ndims(changes) = 1
    and array_position(changes, null) is null
    and cardinality(changes) between 1 and case when minor_change is null then 4 else 3 end
  ),
  constraint app_update_releases_minor_change_check check (
    minor_change is null or char_length(btrim(minor_change)) > 0
  ),
  constraint app_update_releases_platform_version_build_key unique (platform, version, build)
);

alter table public.app_update_releases enable row level security;
revoke all on table public.app_update_releases from public, anon, authenticated;
revoke all on sequence public.app_update_releases_id_seq from public, anon, authenticated;
grant select on table public.app_update_releases to anon, authenticated;

create policy "app_update_releases_select_published"
on public.app_update_releases
for select
to anon, authenticated
using (published_at <= now());

create table public.app_update_policies (
  id bigint generated always as identity primary key,
  platform text not null unique,
  latest_version text not null,
  latest_build text not null,
  minimum_supported_version text,
  minimum_supported_build text,
  constraint app_update_policies_platform_check check (platform in ('ios', 'android')),
  constraint app_update_policies_minimum_pair_check check (
    (minimum_supported_version is null) = (minimum_supported_build is null)
  ),
  constraint app_update_policies_version_order_check check (
    minimum_supported_version is null
    or row(
      string_to_array(minimum_supported_version, '.')::integer[],
      (string_to_array(minimum_supported_build || '.0.0', '.')::bigint[])[1:3]
    ) <= row(
      string_to_array(latest_version, '.')::integer[],
      (string_to_array(latest_build || '.0.0', '.')::bigint[])[1:3]
    )
  ),
  constraint app_update_policies_latest_release_fkey
    foreign key (platform, latest_version, latest_build)
    references public.app_update_releases (platform, version, build),
  constraint app_update_policies_minimum_release_fkey
    foreign key (platform, minimum_supported_version, minimum_supported_build)
    references public.app_update_releases (platform, version, build)
);

alter table public.app_update_policies enable row level security;
revoke all on table public.app_update_policies from public, anon, authenticated;
revoke all on sequence public.app_update_policies_id_seq from public, anon, authenticated;
grant select on table public.app_update_policies to anon, authenticated;

-- 미공개 버전을 가리키는 정책은 앱에 노출하지 않는다.
create policy "app_update_policies_select_published"
on public.app_update_policies
for select
to anon, authenticated
using (
  exists (
    select 1
    from public.app_update_releases as latest
    where latest.platform = app_update_policies.platform
      and latest.version = app_update_policies.latest_version
      and latest.build = app_update_policies.latest_build
      and latest.published_at <= now()
  )
  and (
    minimum_supported_version is null
    or exists (
      select 1
      from public.app_update_releases as minimum_supported
      where minimum_supported.platform = app_update_policies.platform
        and minimum_supported.version = app_update_policies.minimum_supported_version
        and minimum_supported.build = app_update_policies.minimum_supported_build
        and minimum_supported.published_at <= now()
    )
  )
);
