export type UpdateNoticeKind = "available" | "required" | "updated";

export type ReleaseNotes = {
  title: string;
  changes: readonly string[];
  minorChange?: string;
};

type VersionContext = {
  installedVersion: string;
  previousVersion: string | null;
  latestVersion: string;
  minimumSupportedVersion: string;
};

function versionParts(version: string) {
  if (!/^\d+\.\d+\.\d+$/u.test(version)) return null;
  const parts = version.split(".").map(Number);
  return parts.every(Number.isSafeInteger) ? parts : null;
}

function compareVersions(left: number[], right: number[]) {
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

export function getUpdateNotice({
  installedVersion,
  previousVersion,
  latestVersion,
  minimumSupportedVersion,
}: VersionContext): UpdateNoticeKind | null {
  const installed = versionParts(installedVersion);
  const latest = versionParts(latestVersion);
  const minimum = versionParts(minimumSupportedVersion);
  if (!installed || !latest || !minimum || compareVersions(minimum, latest) > 0) return null;
  if (compareVersions(installed, minimum) < 0) return "required";

  const previous = previousVersion ? versionParts(previousVersion) : null;
  if (!previous) return null;
  if (compareVersions(installed, previous) > 0) return "updated";
  return compareVersions(installed, latest) < 0 ? "available" : null;
}

function cleanChange(change: string) {
  return change
    .trim()
    .replace(/[.。]+$/u, "")
    .trimEnd();
}

export function getReleaseNoteLines({ changes, minorChange }: ReleaseNotes) {
  const minor = minorChange ? cleanChange(minorChange) : "";
  const lines = changes
    .map(cleanChange)
    .filter(Boolean)
    .slice(0, minor ? 3 : 4)
    .map((text) => ({ text, isMinor: false }));
  return minor ? [...lines, { text: minor, isMinor: true }] : lines;
}

export async function openUpdateStore(
  platform: string,
  openURL: (url: string) => Promise<unknown>,
) {
  const url =
    platform === "ios"
      ? "https://apps.apple.com/kr/app/id6821486710"
      : platform === "android"
        ? "https://play.google.com/store/apps/details?id=com.diggin.app"
        : null;
  if (!url) return false;
  try {
    await openURL(url);
    return true;
  } catch {
    return false;
  }
}
