import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";

const STORAGE_KEY = "onboarding-completed";

// 앱 실행 중에는 한 번 읽은 값을 써서 로그아웃 뒤 시작 화면이 깜빡이지 않게 한다.
let isCompletedCache: boolean | undefined;

/** ONB-002 캐러셀 완료 여부는 계정이 아니라 기기 기준이다. 읽는 중에는 undefined다. */
export function useOnboardingCompleted() {
  const [isCompleted, setCompleted] = useState(isCompletedCache);

  useEffect(() => {
    if (isCompletedCache !== undefined) return;
    let isActive = true;
    AsyncStorage.getItem(STORAGE_KEY)
      // 읽지 못하면 처음 실행으로 보고 캐러셀을 한 번 더 보여 준다.
      .then(
        (value) => value === "true",
        () => false,
      )
      .then((value) => {
        isCompletedCache = value;
        if (isActive) setCompleted(value);
      });
    return () => {
      isActive = false;
    };
  }, []);

  return isCompleted;
}

/** 시작하기를 누르면 같은 기기에서는 다시 보여 주지 않는다. 저장 실패는 이번 실행에만 반영된다. */
export function completeOnboarding() {
  isCompletedCache = true;
  void AsyncStorage.setItem(STORAGE_KEY, "true").catch(() => {});
}
