import { Redirect, type Href } from "expo-router";

import { useAuth } from "@/contexts/AuthContext";
import { useOnboardingCompleted } from "@/screens/onboarding/hooks/useOnboardingCompleted";
import { OnboardingScreen } from "@/screens/onboarding/OnboardingScreen";

export default function IndexRoute() {
  const { session } = useAuth();
  const isOnboardingCompleted = useOnboardingCompleted();
  // AUTH-009 로그인 상태가 복원되면 시작 Flow를 건너뛰고 Main으로 간다.
  if (session) return <Redirect href={"/(tabs)/all" as Href} />;
  if (isOnboardingCompleted === undefined) return null;
  // ONB-002 같은 기기에서 캐러셀을 마쳤으면 로그아웃 뒤에도 로그인 화면으로 바로 간다(BUG-171).
  if (isOnboardingCompleted) return <Redirect href={"/login" as Href} />;
  return <OnboardingScreen />;
}
