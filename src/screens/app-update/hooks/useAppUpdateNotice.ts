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

  useEffect(() => {
    if (!supportsUpdatePolicy) return;

    let isUpdateRequired = false;
    let cancelCheck = noop;
    const finishStartup = () => {
      setState((current) => (current.isReady ? current : { ...current, isReady: true }));
    };

    const check = async (isResuming: boolean) => {
      cancelCheck();
      const controller = new AbortController();
      const { signal } = controller;
      const timeout = setTimeout(() => {
        controller.abort();
        finishStartup();
      }, VERSION_CHECK_TIMEOUT_MS);
      cancelCheck = () => {
        controller.abort();
        clearTimeout(timeout);
      };

      const previousVersion = isResuming
        ? installedVersion
        : (startupPreviousVersion.current ??= loadPreviousVersion(installedVersion));
      try {
        const policy = await fetchAppUpdatePolicy(platform, signal);
        if (signal.aborted || !isAppUpdatePolicy(policy)) return;
        const context = { ...policy, installedVersion, previousVersion: null };
        const required = getUpdateNotice(context) === "required";
        isUpdateRequired = required;
        // 정책만으로 진입 여부를 결정한다. 저장된 버전과 안내 문구는 화면을 연 뒤 반영한다.
        setState((current) => {
          if (required && current.notice?.kind === "required") return current;
          return { isReady: true, notice: required ? REQUIRED_UPDATE_FALLBACK : null };
        });
        const previous = required ? null : await previousVersion;
        if (signal.aborted) return;
        const notice = await resolveUpdateNotice(
          { ...context, previousVersion: previous },
          (version) => fetchAppReleaseNotes(platform, version, signal),
        );
        if (!signal.aborted && notice) setState({ isReady: true, notice });
      } catch {
        // 조회 실패 시에는 마지막으로 확인한 강제 화면 또는 이미 열린 앱을 유지한다.
      } finally {
        clearTimeout(timeout);
        if (!signal.aborted) finishStartup();
      }
    };

    void check(false);
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active" && isUpdateRequired) void check(true);
    });
    return () => {
      subscription.remove();
      cancelCheck();
    };
  }, []);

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
