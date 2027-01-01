import { isAuthRetryableFetchError, type Session } from "@supabase/supabase-js";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState } from "react-native";

import { fetchAccountAccess, type AccountAccess } from "@/api/accountAccess";
import { syncAnalyticsConsent } from "@/lib/analytics";
import { GoogleSignin } from "@/lib/googleSignIn";
import { finishDeviceSignOut, unregisterDevicePush } from "@/lib/pushNotifications";
import { queryClient } from "@/lib/queryClient";
import { checkSession } from "@/lib/sessionCheck";
import { readStoredSession, supabase } from "@/lib/supabase";

type Auth = {
  session: Session | null;
  getSessionGeneration: (viewer: string) => number | null;
  /** 저장된 세션을 아직 읽는 중이다(AUTH-009). 끝나기 전에는 첫 화면을 정하지 않는다. */
  isRestoring: boolean;
  /** 사용자가 로그아웃하지 않았는데 세션이 끊겼다(AUTH-010). */
  isSessionExpired: boolean;
  confirmSessionExpired: () => void;
  signOut: () => Promise<void>;
  suspension: AccountAccess | null;
  confirmSuspension: () => void;
  endSuspendedSession: (access: AccountAccess) => Promise<void>;
};

const AuthContext = createContext<Auth | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [isRestoring, setIsRestoring] = useState(true);
  const [isSessionExpired, setIsSessionExpired] = useState(false);
  const isSigningOutRef = useRef(false);
  const sessionRef = useRef<Session | null>(null);
  const sessionGeneration = useRef(0);
  const revision = useRef(0);
  const [suspension, setSuspension] = useState<AccountAccess | null>(null);

  const updateSession = useCallback((nextSession: Session | null) => {
    if (sessionRef.current?.user.id !== nextSession?.user.id) sessionGeneration.current += 1;
    sessionRef.current = nextSession;
    setSession(nextSession);
  }, []);
  // 캐시를 비우는 인증 콜백 직후에도 렌더를 기다리지 않고 이전 세션의 응답을 구분한다.
  const getSessionGeneration = useCallback(
    (viewer: string) => (sessionRef.current?.user.id === viewer ? sessionGeneration.current : null),
    [],
  );

  useEffect(() => {
    // 복원하는 사이 로그인·로그아웃하면 늦게 끝난 복원이 새 세션을 덮지 않게 한다. 시작 알림(INITIAL_SESSION)은 세지 않는다.
    let authChanges = 0;
    void supabase.auth.getSession().then(async ({ data, error }) => {
      // 오프라인에서 만료된 토큰을 갱신하지 못하면 SDK는 저장된 세션을 두고 null만 돌려준다.
      // 로그아웃이 아니므로 저장된 세션으로 로그인 상태를 유지하고, 연결되면 SDK가 갱신한다.
      const restored =
        data.session ?? (isAuthRetryableFetchError(error) ? await readStoredSession() : null);
      if (authChanges === 0 && (restored || !sessionRef.current)) updateSession(restored);
      setIsRestoring(false);
      // 저장된 토큰이 아직 유효해도 다른 곳에서 끊긴 세션일 수 있다.
      if (data.session) void checkSession();
    });
    // 갱신 토큰이 만료·철회되면 SDK가 SIGNED_OUT을 보낸다. 네트워크 오류는 세션을 유지한다.
    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event !== "INITIAL_SESSION") authChanges += 1;
      const previous = sessionRef.current;
      // 오프라인에서 갱신하지 못한 INITIAL_SESSION 등은 세션 없이 온다. 로그아웃(SIGNED_OUT)만 세션을 지운다.
      if (event !== "SIGNED_OUT" && !nextSession && previous) return;
      const currentRevision = ++revision.current;
      updateSession(nextSession);
      if (event !== "SIGNED_OUT") {
        if (nextSession) void syncAnalyticsConsent(nextSession.user.id);
        return;
      }
      void syncAnalyticsConsent(null);
      // 다음에 로그인한 계정에 이전 계정의 상품이 잠깐이라도 보이지 않게 비운다.
      queryClient.clear();
      if (!isSigningOutRef.current) {
        // 직접 로그아웃 외의 세션 만료·철회에서도 Google 상태를 비운다.
        void GoogleSignin.signOut().catch(() => undefined);
        if (!previous) {
          setIsSessionExpired(true);
          return;
        }
        // SDK 콜백 안에서 Auth API를 기다리지 않는다. 이전 JWT는 본인 안내 조회에만 쓴다.
        setTimeout(() => {
          void fetchAccountAccess(previous.access_token)
            .then((access) => {
              if (revision.current !== currentRevision) return;
              if (access.status === "suspended") {
                setSuspension(access);
                setIsSessionExpired(false);
              } else setIsSessionExpired(true);
            })
            .catch(() => {
              if (revision.current === currentRevision) setIsSessionExpired(true);
            });
        }, 0);
      }
    });
    return () => data.subscription.unsubscribe();
  }, [updateSession]);

  // 운영자가 이메일 철회 요청으로 바꾼 동의는 앱을 다시 열거나 앱으로 돌아올 때 반영한다.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      void syncAnalyticsConsent(sessionRef.current?.user.id ?? null);
      if (sessionRef.current) void checkSession();
    });
    return () => subscription.remove();
  }, []);

  async function signOut() {
    isSigningOutRef.current = true;
    try {
      await unregisterDevicePush();
      // 앱 세션이 사라져 로그인 화면으로 이동하기 전에 Google 로그인 상태도 비운다.
      try {
        await GoogleSignin.signOut();
      } catch {
        console.warn("Google 로그인 상태를 해제하지 못했습니다.");
      }
      // MY-005 이 기기 세션만 끊는다. 기본값(global)은 다른 기기까지 로그아웃시킨다.
      const { error } = await supabase.auth.signOut({ scope: "local" });
      if (error) throw error;
    } finally {
      finishDeviceSignOut();
      isSigningOutRef.current = false;
    }
  }

  async function endSuspendedSession(access: AccountAccess) {
    setSuspension(access);
    setIsSessionExpired(false);
    try {
      await signOut();
    } finally {
      updateSession(null);
      queryClient.clear();
    }
  }

  return (
    <AuthContext.Provider
      value={{
        session,
        getSessionGeneration,
        isRestoring,
        isSessionExpired,
        confirmSessionExpired: () => setIsSessionExpired(false),
        signOut,
        suspension,
        confirmSuspension: () => setSuspension(null),
        endSuspendedSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth must be used within AuthProvider");
  return auth;
}
