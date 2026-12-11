import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Application from "expo-application";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";

import { fetchAppReleaseNotes, fetchAppUpdatePolicy } from "../api/appUpdates";
import {
  getUpdateNotice,
  isAppUpdatePolicy,
  isAppVersion,
  REQUIRED_UPDATE_FALLBACK,
  resolveUpdateNotice,
  type AppUpdatePresentation,
  type AppVersion,
} from "../updateNotice";

const FIRST_RUN_VERSION_KEY = "@diggin/app-update/last-run-version";
const LAST_SHOWN_UPDATE_KEY = "@diggin/app-update/last-shown-version";
const VERSION_CHECK_TIMEOUT_MS = 2500;
const noop = () => {};
const platform = Platform.OS;
const installedVersion = {
  version: Application.nativeApplicationVersion,
  build: Application.nativeBuildVersion,
};
const supportsUpdatePolicy =
  (platform === "ios" || platform === "android") && isAppVersion(installedVersion);

function parseStoredVersion(stored: string | null): AppVersion | null {
  if (!stored) return null;
  try {
    const parsed: unknown = JSON.parse(stored);
    return isAppVersion(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function loadPreviousVersion(installedVersion: AppVersion): Promise<AppVersion | null> {
  try {
    const lastShown = parseStoredVersion(await AsyncStorage.getItem(LAST_SHOWN_UPDATE_KEY));
    if (lastShown) return lastShown;
    const firstRun = parseStoredVersion(await AsyncStorage.getItem(FIRST_RUN_VERSION_KEY));
    if (firstRun) return firstRun;
    // 기존 실행 기록 키를 최초 비교 기준으로 사용하고, 표시 이후에는 별도 버전을 기록한다.
    await AsyncStorage.setItem(FIRST_RUN_VERSION_KEY, JSON.stringify(installedVersion));
    return null;
  } catch {
    return null;
  }
}

export function useAppUpdateNotice() {
  const [state, setState] = useState<{ isReady: boolean; notice: AppUpdatePresentation | null }>({
    isReady: !supportsUpdatePolicy,
    notice: null,
  });
  const startupPreviousVersion = useRef<Promise<AppVersion | null> | null>(null);

  const check = useCallback((isResuming: boolean) => {
    if (!supportsUpdatePolicy) return noop;

    const controller = new AbortController();
    const { signal } = controller;
    let isCurrent = true;
    let hasConfirmedPolicy = false;
    let fallback: AppUpdatePresentation | null = null;
    const finish = (notice: AppUpdatePresentation | null) => {
      if (!isCurrent) return;
      isCurrent = false;
      clearTimeout(timeout);
      setState((current) => ({
        isReady: true,
        notice:
          !hasConfirmedPolicy && current.notice?.kind === "required"
            ? current.notice
            : (notice ?? fallback),
      }));
    };
    const timeout = setTimeout(() => {
      finish(null);
      controller.abort();
    }, VERSION_CHECK_TIMEOUT_MS);

    const previousVersion = isResuming
      ? Promise.resolve(installedVersion)
      : (startupPreviousVersion.current ??= loadPreviousVersion(installedVersion));
    const getNotes = (version: AppVersion) => fetchAppReleaseNotes(platform, version, signal);
    void fetchAppUpdatePolicy(platform, signal)
      .then(async (policy) => {
        if (!isCurrent || !isAppUpdatePolicy(policy)) return null;
        hasConfirmedPolicy = true;
        const context = { ...policy, installedVersion, previousVersion: null };
        if (getUpdateNotice(context) === "required") {
          fallback = REQUIRED_UPDATE_FALLBACK;
          return resolveUpdateNotice(context, getNotes);
        }
        const previous = await previousVersion;
        if (!isCurrent) return null;
        return resolveUpdateNotice({ ...context, previousVersion: previous }, getNotes);
      })
      .then(finish, () => finish(null));

    return () => {
      isCurrent = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, []);

  useEffect(() => check(false), [check]);

  const isUpdateRequired = state.notice?.kind === "required";
  useEffect(() => {
    if (!isUpdateRequired) return;
    let cancelCheck = noop;
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active") return;
      cancelCheck();
      cancelCheck = check(true);
    });
    return () => {
      subscription.remove();
      cancelCheck();
    };
  }, [check, isUpdateRequired]);

  const dismiss = useCallback(() => {
    setState((current) =>
      current.notice?.kind === "required" ? current : { ...current, notice: null },
    );
  }, []);
  const markUpdateShown = useCallback(() => {
    if (supportsUpdatePolicy) {
      void AsyncStorage.setItem(LAST_SHOWN_UPDATE_KEY, JSON.stringify(installedVersion)).catch(
        noop,
      );
    }
  }, []);
  return { ...state, dismiss, markUpdateShown };
}
