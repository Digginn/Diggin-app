import { useEffect, useRef, useState } from "react";
import { Linking, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/Button";
import { Modal } from "@/components/modal";
import { ToastText } from "@/components/ToastText";
import { TOAST_MESSAGES } from "@/constants/messages";

import { AppUpdateIcon } from "./AppUpdateIcon";
import { getReleaseNoteLines, openUpdateStore, type ReleaseNotes } from "./updateNotice";

type Props = {
  notes: ReleaseNotes;
  onDismiss: () => void;
} & ({ kind: "available" | "required" } | { kind: "updated"; version: string; build: string });

const UPDATE_ACTION_LABEL = "업데이트하러 가기";

function UpdateHeading({ title }: { title: string }) {
  return (
    <View className="w-full items-center gap-[3px]">
      <Text className="text-center text-gray-600 font-b3">{title}</Text>
      <Text accessibilityRole="header" className="text-center text-gray-900 font-label-20">
        업데이트가 준비됐어요!
      </Text>
    </View>
  );
}

function ReleaseChangeList({
  notes,
  showLabel = false,
}: {
  notes: ReleaseNotes;
  showLabel?: boolean;
}) {
  const lines = getReleaseNoteLines(notes);
  if (!lines.length) return null;

  return (
    <View className={`w-full gap-2 bg-gray-100 p-4 ${showLabel ? "rounded-2xl" : "rounded-xl"}`}>
      {showLabel && <Text className="text-gray-600 font-tag">주요 업데이트 내용</Text>}
      {lines.map(({ text, isMinor }, index) => (
        <Text
          key={`${index}:${text}`}
          className={isMinor ? "text-gray-500 font-b3" : "text-gray-700 font-b3"}
        >
          • {text}
        </Text>
      ))}
    </View>
  );
}

export function AppUpdateNotice(props: Props) {
  const { kind, notes, onDismiss } = props;
  const { top, bottom } = useSafeAreaInsets();
  const [hasStoreError, setHasStoreError] = useState(false);
  const errorTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const isMounted = useRef(false);
  const isOpeningStore = useRef(false);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      clearTimeout(errorTimer.current);
    };
  }, []);

  const openStore = async () => {
    if (isOpeningStore.current) return;
    isOpeningStore.current = true;
    const opened = await openUpdateStore(Platform.OS, (url) => Linking.openURL(url));
    isOpeningStore.current = false;
    if (opened || !isMounted.current) return;

    setHasStoreError(true);
    clearTimeout(errorTimer.current);
    errorTimer.current = setTimeout(() => setHasStoreError(false), 4000);
  };
  const updateAction = () => void openStore();
  const overlay = hasStoreError ? (
    <View pointerEvents="none" className="absolute inset-x-0 bottom-[160px] items-center px-margin">
      <ToastText message={TOAST_MESSAGES.SYS_002} variant="error" />
    </View>
  ) : null;

  if (kind === "required") {
    return (
      <SafeAreaView edges={["left", "right"]} className="flex-1 bg-gray-0">
        <ScrollView
          className="flex-1"
          contentContainerClassName="grow items-center justify-center px-margin pb-6"
          contentContainerStyle={{ paddingTop: Math.max(46, top) }}
          bounces={false}
        >
          <View className="w-full max-w-[327px] items-center gap-6">
            <View className="w-full items-center gap-3">
              <AppUpdateIcon />
              <UpdateHeading title={notes.title} />
            </View>
            <ReleaseChangeList notes={notes} showLabel />
          </View>
        </ScrollView>
        <View
          className="items-center px-margin"
          style={{ paddingBottom: Math.max(40, bottom + 6) }}
        >
          <View className="w-full max-w-[327px]">
            <Button size="large" onPress={updateAction}>
              {UPDATE_ACTION_LABEL}
            </Button>
          </View>
        </View>
        {overlay}
      </SafeAreaView>
    );
  }

  return (
    <Modal
      visible
      isFullScreen
      isScrollable
      onRequestClose={onDismiss}
      insetClassName={kind === "updated" ? "px-4 pb-[72px]" : "px-4"}
      cardClassName="max-w-[343px] rounded-[24px]"
      className="p-6"
      contentClassName="w-full max-w-[295px] items-center gap-4"
      scrimOpacity={0.36}
      overlay={overlay}
    >
      <View className="items-center gap-2">
        <AppUpdateIcon />
        {props.kind === "updated" && (
          <View className="rounded-full bg-gray-100 px-2.5 py-1">
            <Text className="text-gray-700 font-label-12-semibold">
              {`v${props.version}(${props.build})`}
            </Text>
          </View>
        )}
      </View>
      <View className="w-full items-center gap-6">
        {kind === "updated" ? (
          <Text accessibilityRole="header" className="text-center text-gray-900 font-label-20">
            {notes.title}
          </Text>
        ) : (
          <UpdateHeading title={notes.title} />
        )}
        <ReleaseChangeList notes={notes} showLabel={kind === "available"} />
      </View>
      {kind === "updated" ? (
        <Button onPress={onDismiss}>확인</Button>
      ) : (
        <View className="w-full gap-1">
          <Button onPress={updateAction}>{UPDATE_ACTION_LABEL}</Button>
          <Pressable
            accessibilityRole="button"
            className="h-12 items-center justify-center"
            onPress={onDismiss}
          >
            <Text className="text-gray-600 font-label-14">나중에 할게요</Text>
          </Pressable>
        </View>
      )}
    </Modal>
  );
}
