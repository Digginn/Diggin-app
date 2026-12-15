import { supabase } from "@/lib/supabase";

import type { AppPlatform, AppUpdatePolicy, AppVersion, ReleaseNotes } from "../updateNotice";

export async function fetchAppUpdatePolicy(
  platform: AppPlatform,
  signal: AbortSignal,
): Promise<AppUpdatePolicy | null> {
  const { data, error } = await supabase
    .from("app_update_policies")
    .select("latest_version,latest_build,minimum_supported_version,minimum_supported_build")
    .eq("platform", platform)
    .abortSignal(signal)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;

  return {
    latestVersion: { version: data.latest_version, build: data.latest_build },
    minimumSupportedVersion:
      data.minimum_supported_version === null && data.minimum_supported_build === null
        ? null
        : {
            version: data.minimum_supported_version ?? "",
            build: data.minimum_supported_build ?? "",
          },
  };
}

export async function fetchAppReleaseNotes(
  platform: AppPlatform,
  version: AppVersion,
  signal: AbortSignal,
): Promise<ReleaseNotes | null> {
  const { data, error } = await supabase
    .from("app_update_releases")
    .select("title,changes,minor_change")
    .eq("platform", platform)
    .eq("version", version.version)
    .eq("build", version.build)
    .abortSignal(signal)
    .maybeSingle();
  if (error) throw error;
  return data
    ? { title: data.title, changes: data.changes, minorChange: data.minor_change ?? undefined }
    : null;
}
