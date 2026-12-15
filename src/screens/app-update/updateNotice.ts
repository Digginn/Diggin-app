export type UpdateNoticeKind = "available" | "required" | "updated";

export type AppPlatform = "ios" | "android";

export type AppVersion = { version: string; build: string };

export type ReleaseNotes = {
  title: string;
  changes: readonly string[];
  minorChange?: string;
};

export type AppUpdatePolicy = {
  latestVersion: AppVersion;
  minimumSupportedVersion: AppVersion | null;
};

export type AppUpdatePresentation =
  | { kind: "available" | "required"; notes: ReleaseNotes }
  | ({ kind: "updated"; notes: ReleaseNotes } & AppVersion);

export const REQUIRED_UPDATE_FALLBACK: AppUpdatePresentation = {
  kind: "required",
  notes: {
    title: "필수 업데이트",
    changes: ["앱을 계속 사용하려면 최신 버전으로 업데이트해 주세요."],
  },
};

type VersionContext = AppUpdatePolicy & {
  installedVersion: AppVersion;
  previousVersion: AppVersion | null;
};

const versionPattern = /^(0|[1-9][0-9]{0,8})(\.(0|[1-9][0-9]{0,8})){2}$/u;
const buildPattern = /^(0|[1-9][0-9]{0,9})(\.(0|[1-9][0-9]{0,9})){0,2}$/u;

export function isAppVersion(value: unknown): value is AppVersion {
  return (
    typeof value === "object" &&
    value !== null &&
    "version" in value &&
    typeof value.version === "string" &&
    versionPattern.test(value.version) &&
    "build" in value &&
    typeof value.build === "string" &&
    buildPattern.test(value.build)
  );
}

function compareParts(left: string, right: string) {
  const [leftMajor, leftMinor = 0, leftPatch = 0] = left.split(".").map(Number);
  const [rightMajor, rightMinor = 0, rightPatch = 0] = right.split(".").map(Number);
  return leftMajor - rightMajor || leftMinor - rightMinor || leftPatch - rightPatch;
}

function compareVersions(left: AppVersion, right: AppVersion) {
  return compareParts(left.version, right.version) || compareParts(left.build, right.build);
}

export function isAppUpdatePolicy(policy: AppUpdatePolicy | null): policy is AppUpdatePolicy {
  if (!policy || !isAppVersion(policy.latestVersion)) return false;
  const minimum = policy.minimumSupportedVersion;
  return (
    minimum === null ||
    (isAppVersion(minimum) && compareVersions(minimum, policy.latestVersion) <= 0)
  );
}

export function getUpdateNotice({
  installedVersion,
  previousVersion,
  latestVersion,
  minimumSupportedVersion,
}: VersionContext): UpdateNoticeKind | null {
  if (
    !isAppVersion(installedVersion) ||
    !isAppUpdatePolicy({ latestVersion, minimumSupportedVersion })
  )
    return null;
  if (minimumSupportedVersion && compareVersions(installedVersion, minimumSupportedVersion) < 0)
    return "required";
  if (!isAppVersion(previousVersion)) return null;
  if (compareVersions(installedVersion, previousVersion) > 0) return "updated";
  return compareVersions(installedVersion, latestVersion) < 0 ? "available" : null;
}

export async function resolveUpdateNotice(
  versions: VersionContext,
  getNotes: (version: AppVersion) => Promise<ReleaseNotes | null>,
): Promise<AppUpdatePresentation | null> {
  const kind = getUpdateNotice(versions);
  if (!kind) return null;

  if (kind === "updated") {
    const notes = await getNotes(versions.installedVersion);
    return notes ? { kind, notes, ...versions.installedVersion } : null;
  }
  if (kind === "required") {
    try {
      const notes = await getNotes(versions.latestVersion);
      return notes ? { kind, notes } : REQUIRED_UPDATE_FALLBACK;
    } catch {
      return REQUIRED_UPDATE_FALLBACK;
    }
  }
  const notes = await getNotes(versions.latestVersion);
  return notes ? { kind, notes } : null;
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
