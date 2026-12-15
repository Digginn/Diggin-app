SET local check_function_bodies = off;

ALTER TABLE "private"."first_visit_guides"
  DROP CONSTRAINT "first_visit_guides_guide_kind_check";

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
  if target_guide_kind is null or target_guide_kind not in ('all', 'folder', 'item-detail', 'folder-detail') then
    raise exception 'invalid_guide_kind' using errcode = '22023';
  end if;
  insert into private.first_visit_guides (user_id, guide_kind)
  values (viewer_id, target_guide_kind)
  on conflict (user_id, guide_kind) do nothing;
end;
$function$;

ALTER TABLE "private"."first_visit_guides"
  ADD CONSTRAINT "first_visit_guides_guide_kind_check" CHECK ((guide_kind = ANY (ARRAY['all'::text, 'folder'::text, 'item-detail'::text, 'folder-detail'::text])));
