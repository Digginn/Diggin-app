import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Clipboard from "expo-clipboard";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform, type AppStateStatus } from "react-native";

import { isLinkDetectionPaused, onLinkDetectionResume } from "@/hooks/useLinkDetectionPause";
import { isNativeModalBusy, whenNativeModalIdle } from "@/hooks/useNativeModalVisible";
import { findItemLink } from "@/utils/itemLink";

import { DigginPasteboard } from "../../modules/diggin-pasteboard";

// 불러오기를 시작했거나 감지 모달에서 답한 링크. 같은 앱 실행 동안 다시 묻지 않는다.
const handledLinks = new Set<string>();
// Android는 복사 횟수가 없어 마지막으로 답한 링크를 기기에 둔다. 취소한 링크는 재실행해도 다시 묻지 않는다(SAVE-017, BUG-266).
const HANDLED_LINK_KEY = "link-detection-handled-link";
let handledLinkLoad: Promise<void> | null = null;

function loadHandledLink() {
  handledLinkLoad ??= AsyncStorage.getItem(HANDLED_LINK_KEY)
    .then((value) => {
      if (value) handledLinks.add(value);
    })
    .catch(() => {});
  return handledLinkLoad;
}

function rememberLink(url: string) {
  handledLinks.add(url);
  if (!DigginPasteboard) void AsyncStorage.setItem(HANDLED_LINK_KEY, url).catch(() => {});
}
// '허용'이면 수십 ms 안에 읽힌다. 사람이 팝업에 답하려면 이보다 오래 걸린다.
const PASTE_PROMPT_MIN_MS = 300;
// iOS는 복사 횟수로 같은 복사를 가린다. 답한 복사는 다시 읽지 않아 팝업도 다시 띄우지 않는다.
// 복사 횟수는 앱을 다시 켜도 유지돼 기기에 저장한다. 재부팅하면 처음부터 다시 센다.
const HANDLED_CHANGE_COUNT_KEY = "link-detection-handled-change-count";
let handledChangeCount: number | null = null;
// 붙여넣기를 거부한 복사는 이번 실행 동안만 다시 묻지 않는다. 앱을 다시 켜면 다시 묻는다(SAVE-017).
let deniedChangeCount: number | null = null;
let handledChangeCountLoad: Promise<void> | null = null;

function loadHandledChangeCount() {
  handledChangeCountLoad ??= AsyncStorage.getItem(HANDLED_CHANGE_COUNT_KEY)
    .then((value) => {
      if (value !== null && handledChangeCount === null) handledChangeCount = Number(value);
    })
    .catch(() => {});
  return handledChangeCountLoad;
}

function saveHandledChangeCount(changeCount: number) {
  handledChangeCount = changeCount;
  void AsyncStorage.setItem(HANDLED_CHANGE_COUNT_KEY, String(changeCount)).catch(() => {});
}

// BUG-103 앞서 팝업 없이 바로 읽힌 기기는 '허용'으로 보고, 감지 모달 전에 읽어 https가 아니면 모달을 띄우지 않는다.
// shortcut: 설정을 조회하는 API가 없어 마지막으로 읽은 결과로 추정한다. 나중에 '묻기'로 바꾸면 복귀 때 한 번은 팝업이 먼저 뜬다.
const PASTE_ALLOWED_KEY = "link-detection-paste-allowed";
let isPasteAllowed: boolean | null = null;
let pasteAllowedLoad: Promise<void> | null = null;

function loadPasteAllowed() {
  pasteAllowedLoad ??= AsyncStorage.getItem(PASTE_ALLOWED_KEY)
    .then((value) => {
      if (isPasteAllowed === null) isPasteAllowed = value === "1";
    })
    .catch(() => {});
  return pasteAllowedLoad;
}

function savePasteAllowed(allowed: boolean) {
  isPasteAllowed = allowed;
  void AsyncStorage.setItem(PASTE_ALLOWED_KEY, allowed ? "1" : "0").catch(() => {});
}

/** 클립보드를 읽고, 읽는 데 걸린 시간으로 '묻기' 팝업을 거쳤는지 알려 준다. */
async function readPasteboardText() {
  const startedAt = Date.now();
  let text: string | null = null;
  try {
    // 메인 스레드에서 읽어야 '묻기' 팝업에 대한 사용자의 답을 기다린다. 모듈이 없는 빌드는 expo-clipboard로 읽는다.
    // URL 형식으로만 복사되면 문자열이 비어 있어 URL로 한 번 더 읽는다.
    text = DigginPasteboard?.readLinkTextAsync
      ? await DigginPasteboard.readLinkTextAsync()
      : (await Clipboard.getStringAsync()) || (await Clipboard.getUrlAsync());
  } catch {
    text = null;
  }
  // shortcut: 설정값을 읽는 API가 없어 읽기 시간으로 '묻기' 팝업 여부를 가린다. iOS가 설정 조회 API를 주면 그걸로 바꾼다.
  const isPrompted = Date.now() - startedAt >= PASTE_PROMPT_MIN_MS;
  // 비어 있으면 거부한 것이다. 바로 읽혔을 때만 '허용'으로 기억한다.
  savePasteAllowed(!!text && !isPrompted);
  return { text, isPrompted };
}

export function markLinkHandled(url: string) {
  rememberLink(url);
  if (DigginPasteboard) saveHandledChangeCount(DigginPasteboard.getChangeCount());
}

/** url이 null이면 iOS에서 아직 읽지 않은 링크다. 불러오기를 누를 때 읽는다. */
type DetectedLink = { url: string | null; changeCount: number | null };
/** 불러오기 결과. 링크가 없으면 거부했는지, https가 아닌지 알려 준다. */
export type ReadLinkResult = { link: string } | { link: null; reason: "denied" | "not_https" };

export function useDetectedLink() {
  const [detected, setDetected] = useState<DetectedLink | null>(null);
  // '허용' 설정이 아니어서 팝업을 거쳤거나 막힌 경우에 켠다. '허용'이면 바로 읽혀 안내가 뜨지 않는다.
  const [needsPasteGuide, setNeedsPasteGuide] = useState(false);
  const deniedRef = useRef(false);
  const checkingRef = useRef(false);

  const check = useCallback(async () => {
    if (deniedRef.current || checkingRef.current) return;
    // 시트·모달 위에는 감지 모달이 뜨지 못해 화면이 막힌다. 다음 복귀 때 다시 본다.
    if (isLinkDetectionPaused() || isNativeModalBusy()) return;
    checkingRef.current = true;
    try {
      // SAVE-017 iOS는 진입·복귀 때 읽지 않고 링크 유무만 봐 감지 모달을 먼저 띄운다. 읽는 순간 '묻기' 팝업이 뜬다.
      if (DigginPasteboard) {
        await loadHandledChangeCount();
        const changeCount = DigginPasteboard.getChangeCount();
        if (changeCount === handledChangeCount || changeCount === deniedChangeCount) return;
        if (!(await DigginPasteboard.hasWebUrlAsync())) return;
        if (isLinkDetectionPaused() || isNativeModalBusy()) return;
        await loadPasteAllowed();
        if (!isPasteAllowed) {
          setDetected({ url: null, changeCount });
          return;
        }
        const { text, isPrompted } = await readPasteboardText();
        if (!text) {
          deniedChangeCount = changeCount;
          return;
        }
        const url = findItemLink(text);
        // http 링크는 감지 모달 없이 넘긴다(BUG-103). 같은 복사는 다시 읽지 않는다.
        if (!url) {
          saveHandledChangeCount(changeCount);
          return;
        }
        if (isPrompted) setNeedsPasteGuide(true);
        if (handledLinks.has(url) || isLinkDetectionPaused() || isNativeModalBusy()) return;
        setDetected({ url, changeCount });
        return;
      }

      await loadHandledLink();
      if (!(await Clipboard.hasStringAsync())) return;
      const text = await Clipboard.getStringAsync();
      if (!text) {
        // 내용이 있다는데 빈 값이면 붙여넣기를 거부한 것임
        deniedRef.current = true;
        setNeedsPasteGuide(true);
        return;
      }
      const url = findItemLink(text);
      // https 링크가 없으면 불러올 것도 없으니 붙여넣기 안내도 띄우지 않는다.
      if (!url) return;
      if (handledLinks.has(url) || isLinkDetectionPaused() || isNativeModalBusy()) return;
      setDetected({ url, changeCount: null });
    } catch {
      deniedRef.current = true;
    } finally {
      checkingRef.current = false;
    }
  }, []);

  /** 감지한 링크를 돌려준다. iOS는 여기서 클립보드를 읽어 '묻기'면 붙여넣기 팝업이 뜬다. */
  const readLink = useCallback(async (): Promise<ReadLinkResult> => {
    if (!detected) return { link: null, reason: "denied" };
    if (detected.url) return { link: detected.url };
    const { changeCount } = detected;
    setNeedsPasteGuide(false);
    const { text, isPrompted } = await readPasteboardText();
    if (!text) {
      // 거부한 복사는 이번 실행 동안만 다시 묻지 않는다. 앱을 다시 켜면 다시 묻는다.
      if (changeCount != null) deniedChangeCount = changeCount;
      return { link: null, reason: "denied" };
    }
    const link = findItemLink(text);
    if (!link) {
      // https가 아니면 불러오지 않는다(BUG-016). 같은 복사로 다시 묻지 않는다.
      if (changeCount != null) saveHandledChangeCount(changeCount);
      return { link: null, reason: "not_https" };
    }
    if (isPrompted) setNeedsPasteGuide(true);
    return { link };
  }, [detected]);

  const handle = useCallback(
    (url: string | null) => {
      // 취소는 url 없이 온다. 이미 읽은 링크(Android)는 취소한 것도 기록한다.
      const answered = url ?? detected?.url;
      if (answered) rememberLink(answered);
      if (detected?.changeCount != null) saveHandledChangeCount(detected.changeCount);
      setDetected(null);
    },
    [detected],
  );

  useEffect(() => {
    // Android 10부터 화면에 포커스가 와야 클립보드를 읽을 수 있다. active는 포커스보다 먼저 와서 복귀 때 못 읽었다(BUG-225).
    const isAndroid = Platform.OS === "android";
    // 붙여넣기 허용 경고는 inactive 라 복귀로 세면 모달이 두 번 뜸
    // Android는 앱을 켤 때도 포커스 전에 읽어 빈 값일 수 있어 첫 포커스 때 한 번 더 본다.
    let wasBackground = AppState.currentState !== "active" || isAndroid;
    const checkReturn = () => {
      if (!wasBackground) return;
      wasBackground = false;
      deniedRef.current = false;
      void check();
    };

    const subscription = AppState.addEventListener("change", (state: AppStateStatus) => {
      if (state === "background") {
        wasBackground = true;
        return;
      }
      if (state === "active" && !isAndroid) checkReturn();
    });
    const focusSubscription = isAndroid ? AppState.addEventListener("focus", checkReturn) : null;

    void Promise.resolve().then(() => check());

    // 안내 모달이 닫히는 중이면 iOS가 감지 모달을 무시하니 다 닫힌 뒤에 본다.
    let cancelIdle = () => {};
    const stopResume = onLinkDetectionResume(() => {
      cancelIdle();
      cancelIdle = whenNativeModalIdle(() => void check());
    });

    return () => {
      subscription.remove();
      focusSubscription?.remove();
      stopResume();
      cancelIdle();
    };
  }, [check]);

  // 링크를 못 읽었을 때 닫는다. 기록은 readLink가 사유에 맞게 남긴다.
  const close = useCallback(() => setDetected(null), []);

  return { isDetected: detected !== null, readLink, handle, close, needsPasteGuide };
}
