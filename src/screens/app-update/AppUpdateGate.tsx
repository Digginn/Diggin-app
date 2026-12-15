import { StatusBar } from "expo-status-bar";
import { useEffect, useState, type ReactNode } from "react";
import { BackHandler, Platform } from "react-native";

import { whenNativeModalIdle } from "@/hooks/useNativeModalVisible";

import { AppUpdateNotice } from "./AppUpdateNotice";
import type { AppUpdatePresentation } from "./updateNotice";

type NoticeProps = {
  notice: AppUpdatePresentation;
  dismiss: () => void;
  markUpdateShown: () => void;
};

function UpdateModal({ notice, dismiss, markUpdateShown }: NoticeProps) {
  const [isVisible, setIsVisible] = useState(false);
  useEffect(() => whenNativeModalIdle(() => setIsVisible(true)), []);
  return isVisible ? (
    <AppUpdateNotice
      {...notice}
      onDismiss={dismiss}
      onShown={notice.kind === "updated" ? markUpdateShown : undefined}
    />
  ) : null;
}

export function AppUpdateGate({
  notice,
  dismiss,
  markUpdateShown,
  children,
}: {
  notice: AppUpdatePresentation | null;
  dismiss: () => void;
  markUpdateShown: () => void;
  children: ReactNode;
}) {
  const isRequired = notice?.kind === "required";
  useEffect(() => {
    if (!isRequired || Platform.OS !== "android") return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => subscription.remove();
  }, [isRequired]);

  if (notice?.kind === "required") {
    return (
      <>
        <StatusBar style="dark" />
        <AppUpdateNotice {...notice} onDismiss={dismiss} />
      </>
    );
  }
  return (
    <>
      {children}
      {notice && (
        <UpdateModal
          key={notice.kind}
          notice={notice}
          dismiss={dismiss}
          markUpdateShown={markUpdateShown}
        />
      )}
    </>
  );
}
