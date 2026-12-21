ALTER TABLE "public"."app_update_releases"
  DROP CONSTRAINT "app_update_releases_changes_check";

ALTER TABLE "public"."app_update_releases"
  ADD CONSTRAINT "app_update_releases_changes_check"
    CHECK (((array_ndims(changes) = 1) AND (array_position(changes, NULL::text) IS NULL) AND ((cardinality(changes) >= 1) AND (cardinality(changes) <= 4))));
