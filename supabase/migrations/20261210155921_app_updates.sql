CREATE TABLE "public"."app_update_policies" (
  "id"                        bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  "platform"                  text   NOT NULL,
  "latest_version"            text   NOT NULL,
  "latest_build"              text   NOT NULL,
  "minimum_supported_version" text,
  "minimum_supported_build"   text,
  CONSTRAINT "app_update_policies_minimum_pair_check" CHECK (((minimum_supported_version IS NULL) = (minimum_supported_build IS NULL))),
  CONSTRAINT "app_update_policies_pkey" PRIMARY KEY (id),
  CONSTRAINT "app_update_policies_platform_check" CHECK ((platform = ANY (ARRAY['ios'::text, 'android'::text]))),
  CONSTRAINT "app_update_policies_platform_key" UNIQUE (platform),
  CONSTRAINT "app_update_policies_version_order_check"
    CHECK
    (((minimum_supported_version IS NULL) OR (ROW((string_to_array(minimum_supported_version, '.'::text))::integer[], ((string_to_array((minimum_supported_build || '.0.0'::text),
    '.'::text))::bigint[])[1:3]) <= ROW((string_to_array(latest_version, '.'::text))::integer[], ((string_to_array((latest_build || '.0.0'::text), '.'::text))::bigint[])[1:3]))))
);

ALTER TABLE "public"."app_update_policies"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."app_update_releases" (
  "id"           bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "platform"     text                     NOT NULL,
  "version"      text                     NOT NULL,
  "build"        text                     NOT NULL,
  "title"        text                     NOT NULL,
  "changes"      text[]                   NOT NULL,
  "minor_change" text,
  "published_at" timestamp with time zone,
  CONSTRAINT "app_update_releases_build_check" CHECK (
CASE
    WHEN (platform = 'android'::text) THEN (build ~ '^[1-9][0-9]{0,9}$'::text)
    ELSE (build ~ '^(0|[1-9][0-9]{0,9})([.](0|[1-9][0-9]{0,9})){0,2}$'::text)
END),
  CONSTRAINT "app_update_releases_changes_check"
    CHECK (((array_ndims(changes) = 1) AND (array_position(changes, NULL::text) IS NULL) AND ((cardinality(changes) >= 1) AND (cardinality(changes) <=
CASE
    WHEN (minor_change IS NULL) THEN 4
    ELSE 3
END)))),
  CONSTRAINT "app_update_releases_minor_change_check" CHECK (((minor_change IS NULL) OR (char_length(btrim(minor_change)) > 0))),
  CONSTRAINT "app_update_releases_pkey" PRIMARY KEY (id),
  CONSTRAINT "app_update_releases_platform_check" CHECK ((platform = ANY (ARRAY['ios'::text, 'android'::text]))),
  CONSTRAINT "app_update_releases_platform_version_build_key" UNIQUE (platform, VERSION, build),
  CONSTRAINT "app_update_releases_title_check" CHECK (((char_length(btrim(title)) >= 1) AND (char_length(btrim(title)) <= 80))),
  CONSTRAINT "app_update_releases_version_check" CHECK ((version ~ '^(0|[1-9][0-9]{0,8})([.](0|[1-9][0-9]{0,8})){2}$'::text))
);

ALTER TABLE "public"."app_update_releases"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON SEQUENCE "public"."app_update_policies_id_seq" FROM "anon";

REVOKE ALL ON SEQUENCE "public"."app_update_policies_id_seq" FROM "authenticated";

REVOKE ALL ON SEQUENCE "public"."app_update_releases_id_seq" FROM "anon";

REVOKE ALL ON SEQUENCE "public"."app_update_releases_id_seq" FROM "authenticated";

ALTER TABLE "public"."app_update_policies"
  ADD CONSTRAINT "app_update_policies_latest_release_fkey" FOREIGN KEY (platform, latest_version, latest_build) REFERENCES public.app_update_releases(platform, VERSION, build);

ALTER TABLE "public"."app_update_policies"
  ADD CONSTRAINT "app_update_policies_minimum_release_fkey" FOREIGN KEY (platform, minimum_supported_version, minimum_supported_build)
    REFERENCES public.app_update_releases(platform, VERSION, build);

CREATE POLICY "app_update_policies_select_published" ON "public"."app_update_policies"
  FOR SELECT
  TO "anon", "authenticated"
  USING (((EXISTS ( SELECT 1
   FROM public.app_update_releases latest
  WHERE
    ((latest.platform = app_update_policies.platform) AND (latest.version = app_update_policies.latest_version) AND (latest.build = app_update_policies.latest_build) AND
    (latest.published_at <= now())))) AND ((minimum_supported_version IS NULL) OR (EXISTS ( SELECT 1
   FROM public.app_update_releases minimum_supported
  WHERE
    ((minimum_supported.platform = app_update_policies.platform) AND (minimum_supported.version = app_update_policies.minimum_supported_version) AND (minimum_supported.build =
    app_update_policies.minimum_supported_build) AND (minimum_supported.published_at <= now())))))));

CREATE POLICY "app_update_releases_select_published" ON "public"."app_update_releases"
  FOR SELECT
  TO "anon", "authenticated"
  USING ((published_at <= now()));

REVOKE ALL ON SEQUENCE "public"."app_update_policies_id_seq" FROM "postgres";

REVOKE ALL ON SEQUENCE "public"."app_update_policies_id_seq" FROM PUBLIC, "anon", "authenticated";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."app_update_policies_id_seq" TO "postgres";

REVOKE ALL ON SEQUENCE "public"."app_update_policies_id_seq" FROM "service_role";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."app_update_policies_id_seq" TO "service_role";

REVOKE ALL ON SEQUENCE "public"."app_update_releases_id_seq" FROM "postgres";

REVOKE ALL ON SEQUENCE "public"."app_update_releases_id_seq" FROM PUBLIC, "anon", "authenticated";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."app_update_releases_id_seq" TO "postgres";

REVOKE ALL ON SEQUENCE "public"."app_update_releases_id_seq" FROM "service_role";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."app_update_releases_id_seq" TO "service_role";

REVOKE ALL ON TABLE "public"."app_update_policies" FROM "anon";

GRANT SELECT ON TABLE "public"."app_update_policies" TO "anon";

REVOKE ALL ON TABLE "public"."app_update_policies" FROM "authenticated";

GRANT SELECT ON TABLE "public"."app_update_policies" TO "authenticated";

REVOKE ALL ON TABLE "public"."app_update_policies" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."app_update_policies" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."app_update_policies" TO "service_role";

REVOKE ALL ON TABLE "public"."app_update_releases" FROM "anon";

GRANT SELECT ON TABLE "public"."app_update_releases" TO "anon";

REVOKE ALL ON TABLE "public"."app_update_releases" FROM "authenticated";

GRANT SELECT ON TABLE "public"."app_update_releases" TO "authenticated";

REVOKE ALL ON TABLE "public"."app_update_releases" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."app_update_releases" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."app_update_releases" TO "service_role";
