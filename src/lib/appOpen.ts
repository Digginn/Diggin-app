import { AppState } from "react-native";

import { trackAppOpen } from "@/lib/analytics";

// ISS-146 백그라운드에서 5분 넘게 있다가 돌아오면 warm으로 다시 보낸다.
const WARM_AFTER_MS = 5 * 60 * 1000;
// 푸시·공유로 열린 표시는 앱이 앞으로 온 직후에 들어와, 잠깐 기다렸다가 경로를 정한다.
const SOURCE_SETTLE_MS = 1000;
// 콜드 스타트는 초기 알림 응답 확인이 끝난 뒤 정한다. 확인 자체가 없을 때(웹 등)를 대비해 이만큼만 기다린다.
const COLD_PUSH_CHECK_MAX_MS = 5000;

let noted: { source: "push" | "share"; at: number } | null = null;
let isStarted = false;
let isPushChecked = false;
let pendingCold: (() => void) | null = null;

/** 푸시 알림을 눌러 열었거나 다른 앱에서 공유로 열렸을 때 부른다. */
export function noteAppOpenSource(source: "push" | "share") {
  noted = { source, at: Date.now() };
}

/** 콜드 스타트의 초기 알림 응답 확인이 끝나면 부른다. 응답이 늦게 와도 push로 집계한다. */
export function notePushOpenChecked() {
  isPushChecked = true;
  pendingCold?.();
}

/** 열린 시점 직전부터 남은 표시만 이번 실행의 경로로 본다. 실행 중에 누른 알림은 다음 실행에 남지 않는다. */
function send(launchType: "cold" | "warm", openedAt: number) {
  const source = noted && noted.at >= openedAt - SOURCE_SETTLE_MS ? noted.source : "direct";
  trackAppOpen({ launch_type: launchType, source });
  noted = null;
}

function report(launchType: "cold" | "warm") {
  const openedAt = Date.now();
  setTimeout(() => {
    if (launchType === "warm" || isPushChecked) return send(launchType, openedAt);
    const fallback = setTimeout(() => pendingCold?.(), COLD_PUSH_CHECK_MAX_MS - SOURCE_SETTLE_MS);
    pendingCold = () => {
      pendingCold = null;
      clearTimeout(fallback);
      send("cold", openedAt);
    };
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
