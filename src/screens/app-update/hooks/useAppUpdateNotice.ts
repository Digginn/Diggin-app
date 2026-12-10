import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Application from "expo-application";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";

import { fetchAppReleaseNotes, fetchAppUpdatePolicy } from "../api/appUpdates";
import {
  isAppVersion,
  resolveUpdateNotice,
  type AppUpdatePresentation,
  type AppVersion,
} from "../updateNotice";

const LAST_RUN_VERSION_KEY = "@diggin/app-update/last-run-version";
const VERSION_CHECK_TIMEOUT_MS = 2500;
const noop = () => {};
const platform = Platform.OS;
const installedVersion = {
  version: Application.nativeApplicationVersion,
  build: Application.nativeBuildVersion,
};
const supportsUpdatePolicy =
  (platform === "ios" || platform === "android") && isAppVersion(installedVersion);

async function rememberInstalledVersion(installedVersion: AppVersion): Promise<AppVersion | null> {
  try {
    const stored = await AsyncStorage.getItem(LAST_RUN_VERSION_KEY);
    const value = JSON.stringify(installedVersion);
    // 새 설치나 아직 버전 기록이 없는 기기는 현재 버전부터 기록한다.
    if (stored !== value) await AsyncStorage.setItem(LAST_RUN_VERSION_KEY, value);
    const previous: unknown = stored ? JSON.parse(stored) : null;
    return isAppVersion(previous) ? previous : null;
  } catch {
    return null;
  }
}

export function useAppUpdateNotice() {
  const [state, setState] = useState<{ isReady: boolean; notice: AppUpdatePresentation | null }>({
    isReady: !supportsUpdatePolicy,
    notice: null,
  });
  const lastRunVersion = useRef<Promise<AppVersion | null> | null>(null);

  const check = useCallback((isResuming: boolean) => {
    if (!supportsUpdatePolicy) return noop;

    const controller = new AbortController();
    const { signal } = controller;
    let isCurrent = true;
    const finish = (notice: AppUpdatePresentation | null) => {
      if (!isCurrent) return;
      isCurrent = false;
      clearTimeout(timeout);
      setState({ isReady: true, notice });
    };
    const timeout = setTimeout(() => {
      finish(null);
      controller.abort();
    }, VERSION_CHECK_TIMEOUT_MS);

    const previousVersion = isResuming
      ? Promise.resolve(installedVersion)
      : (lastRunVersion.current ??= rememberInstalledVersion(installedVersion));
    void Promise.all([previousVersion, fetchAppUpdatePolicy(platform, signal)])
      .then(([previousVersion, policy]) => {
        if (signal.aborted || !policy) return null;
        return resolveUpdateNotice({ ...policy, installedVersion, previousVersion }, (version) =>
          fetchAppReleaseNotes(platform, version, signal),
        );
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
  return { ...state, dismiss };
}
