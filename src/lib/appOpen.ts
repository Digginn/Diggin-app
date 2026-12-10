import { AppState } from "react-native";

import { trackAppOpen } from "@/lib/analytics";

// ISS-146 백그라운드에서 5분 넘게 있다가 돌아오면 warm으로 다시 보낸다.
const WARM_AFTER_MS = 5 * 60 * 1000;
// 푸시·공유로 열린 표시는 앱이 앞으로 온 직후에 들어와, 잠깐 기다렸다가 경로를 정한다.
const SOURCE_SETTLE_MS = 1000;
const SOURCE_WINDOW_MS = 3000;

let noted: { source: "push" | "share"; at: number } | null = null;
let isStarted = false;

/** 푸시 알림을 눌러 열었거나 다른 앱에서 공유로 열렸을 때 부른다. */
export function noteAppOpenSource(source: "push" | "share") {
  noted = { source, at: Date.now() };
}

function report(launchType: "cold" | "warm") {
  setTimeout(() => {
    const isRecent = noted !== null && Date.now() - noted.at < SOURCE_WINDOW_MS;
    trackAppOpen({ launch_type: launchType, source: isRecent && noted ? noted.source : "direct" });
    noted = null;
  }, SOURCE_SETTLE_MS);
}

/** 앱 실행 시 한 번 부른다. SDK 자동 수집은 쓰지 않아 직접 보낸다(ISS-083). */
export function startAppOpenTracking() {
  if (isStarted) return;
  isStarted = true;
  report("cold");
  let backgroundAt: number | null = null;
  AppState.addEventListener("change", (state) => {
    if (state === "background") backgroundAt = Date.now();
    else if (state === "active" && backgroundAt !== null) {
      if (Date.now() - backgroundAt > WARM_AFTER_MS) report("warm");
      backgroundAt = null;
    }
  });
}
