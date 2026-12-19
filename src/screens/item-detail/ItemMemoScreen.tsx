import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Animated, Keyboard, KeyboardAvoidingView, Platform, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { deleteProductMemo, productKeys, saveProductMemo } from "@/api/products";
import { AppBar } from "@/components/app-bar";
import { Button } from "@/components/Button";
import { ErrorState } from "@/components/ErrorState";
import { LoadingDialog } from "@/components/Loading";
import { ActionModal } from "@/components/modal";
import { TextLimitCounter } from "@/components/TextLimitCounter";
import { TOAST_MESSAGES } from "@/constants/messages";
import { useAuth } from "@/contexts/AuthContext";
import { useLinkDetectionPause } from "@/hooks/useLinkDetectionPause";
import { useTextLimit } from "@/hooks/useTextLimit";
import { useToast } from "@/hooks/useToast";
import { colors } from "@/theme";
import { normalizeText } from "@/utils/text";

import { PRODUCT_MEMO_LIMIT, productMemoLength } from "./domain/productMemo";
import { useProductMemo } from "./queries/useProductMemo";

const MEMO_TOP_INSET = 20;
const SCROLL_THUMB_TOP = 18.5;
const SCROLL_THUMB_HEIGHT = 144;
const SCROLL_THUMB_HOLD_MS = 2000;
const SCROLL_THUMB_FADE_MS = 180;
const KEYBOARD_ACTION_GAP = 40;

export function ItemMemoScreen() {
  const { productId = "" } = useLocalSearchParams<{ productId?: string }>();
  const router = useRouter();
  const { session } = useAuth();
  const viewer = session?.user.id;
  const isValidId = /^[1-9]\d*$/.test(productId);
  const memo = useProductMemo(productId);

  useLinkDetectionPause(true);

  if (viewer && memo.data !== undefined) {
    return (
      <MemoEditor
        key={`${viewer}:${productId}`}
        viewer={viewer}
        productId={productId}
        initialMemo={memo.data}
      />
    );
  }

  return (
    <View className="flex-1 bg-gray-0">
      <AppBar
        title="메모"
        onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      />
      {memo.isError || !isValidId ? (
        <ErrorState
          message="메모를 불러오지 못했습니다."
          onRetry={isValidId ? () => void memo.refetch() : undefined}
        />
      ) : (
        <LoadingDialog visible message="메모를 불러오는 중입니다." />
      )}
    </View>
  );
}

function MemoEditor({
  viewer,
  productId,
  initialMemo,
}: {
  viewer: string;
  productId: string;
  initialMemo: string | null;
}) {
  const router = useRouter();
  const navigation = useNavigation();
  const { getSessionGeneration } = useAuth();
  const queryClient = useQueryClient();
  const showToast = useToast();
  const insets = useSafeAreaInsets();
  const [savedMemo] = useState(initialMemo);
  const [text, setText] = useState(initialMemo ?? "");
  const [isFocused, setFocused] = useState(false);
  const [isKeyboardVisible, setKeyboardVisible] = useState(() => Keyboard.isVisible());
  const [isExitOpen, setExitOpen] = useState(false);
  const [isDeleteOpen, setDeleteOpen] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [isLeaving, setLeaving] = useState(false);
  const [inputHeight, setInputHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const [androidInsetTop, setAndroidInsetTop] = useState(MEMO_TOP_INSET);
  const [scrollOffset] = useState(() => new Animated.Value(0));
  const [scrollThumbOpacity] = useState(() => new Animated.Value(0));
  const touchStartY = useRef<number | null>(null);
  const requestInFlight = useRef(false);
  const isMounted = useRef(false);
  const scrollRange = contentHeight - inputHeight;
  const scrollTrackHeight = Math.max(0, inputHeight - SCROLL_THUMB_TOP);
  const thumbHeight = Math.min(SCROLL_THUMB_HEIGHT, scrollTrackHeight);
  const canShowScrollThumb = isKeyboardVisible && isFocused && thumbHeight > 0 && scrollRange > 1;
  const { limitInput, onSelectionChange, ...counter } = useTextLimit(
    text,
    PRODUCT_MEMO_LIMIT,
    productMemoLength,
  );
  const isAtLimit = counter.count === PRODUCT_MEMO_LIMIT;
  const hasText = text.trim().length > 0;
  const hasDraft = normalizeText(text) !== (savedMemo ?? "") && (savedMemo !== null || hasText);

  useLayoutEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  useEffect(() => {
    const shown = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      () => setKeyboardVisible(true),
    );
    const hidden = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => setKeyboardVisible(false),
    );
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

  useEffect(() => {
    if (!canShowScrollThumb) scrollThumbOpacity.setValue(0);
    return () => scrollThumbOpacity.stopAnimation();
  }, [canShowScrollThumb, scrollThumbOpacity]);

  usePreventRemove(!isLeaving && (hasDraft || isSaving), () => {
    if (!requestInFlight.current) openExit();
  });

  useEffect(() => {
    if (!isLeaving) return;
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: "/items/[id]", params: { id: productId } });
  }, [isLeaving, productId, router]);

  function openExit() {
    Keyboard.dismiss();
    setExitOpen(true);
  }

  function requestClose() {
    if (requestInFlight.current) return;
    if (hasDraft) openExit();
    else setLeaving(true);
  }

  function requestDelete() {
    if (requestInFlight.current) return;
    Keyboard.dismiss();
    setDeleteOpen(true);
  }

  function closeDelete() {
    setDeleteOpen(false);
  }

  function changeText(next: string) {
    if (requestInFlight.current) return;
    setText(limitInput(next));
  }

  function showScrollThumb() {
    if (!canShowScrollThumb) return;
    scrollThumbOpacity.setValue(1);
    Animated.timing(scrollThumbOpacity, {
      toValue: 0,
      delay: SCROLL_THUMB_HOLD_MS,
      duration: SCROLL_THUMB_FADE_MS,
      useNativeDriver: Platform.OS !== "web",
    }).start();
  }

  async function submit(body: string | null) {
    if (requestInFlight.current) return;
    const sessionGeneration = getSessionGeneration(viewer);
    if (sessionGeneration === null) return;
    const isCurrent = () => isMounted.current && getSessionGeneration(viewer) === sessionGeneration;
    const canApplyResponse = () => isCurrent() && navigation.isFocused();
    requestInFlight.current = true;
    setSaving(true);
    Keyboard.dismiss();

    try {
      const savedMemo =
        body === null ? await deleteProductMemo(productId) : await saveProductMemo(productId, body);
      if (!canApplyResponse()) return;
      const queryKey = productKeys.memo(productId, viewer);
      await queryClient.cancelQueries({ queryKey, exact: true });
      if (!canApplyResponse()) return;
      queryClient.setQueryData(queryKey, savedMemo);
      showToast(body === null ? TOAST_MESSAGES.PDT_014 : TOAST_MESSAGES.PDT_012, "success");
      setLeaving(true);
    } catch {
      if (canApplyResponse())
        showToast(body === null ? TOAST_MESSAGES.PDT_015 : TOAST_MESSAGES.PDT_013, "error");
    } finally {
      requestInFlight.current = false;
      if (isCurrent()) setSaving(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior="padding" className="flex-1 bg-gray-0">
      <AppBar title="메모" onBack={requestClose} isDisabled={isSaving || isLeaving} />
      <View
        className="flex-1 gap-6 px-6 pt-4"
        style={{
          paddingBottom: isKeyboardVisible ? KEYBOARD_ACTION_GAP : Math.max(insets.bottom + 6, 24),
        }}
      >
        <View
          className={`min-h-0 flex-1 rounded border-field px-4 pb-4 ${isFocused || isAtLimit ? "border-gray-600" : "border-gray-300"}`}
        >
          <TextInput
            accessibilityLabel="메모 입력"
            className="min-h-0 flex-1 text-gray-900 font-b1"
            style={{
              padding: 0,
              paddingTop: Platform.OS === "android" ? androidInsetTop : MEMO_TOP_INSET,
              // Android는 상단 패딩만 줄이면 스크롤 범위도 줄어서 짧은 글이 위아래로 튈 수 있다.
              paddingBottom: Platform.OS === "android" ? MEMO_TOP_INSET - androidInsetTop : 0,
              ...(Platform.OS === "ios" ? { marginRight: -8, paddingRight: 8 } : {}),
            }}
            editable={!isSaving && !isLeaving}
            multiline
            onBlur={() => setFocused(false)}
            onChangeText={changeText}
            onSelectionChange={onSelectionChange}
            onContentSizeChange={(event) => setContentHeight(event.nativeEvent.contentSize.height)}
            onFocus={() => setFocused(true)}
            onLayout={(event) => setInputHeight(event.nativeEvent.layout.height)}
            onScroll={(event) => {
              const { y } = event.nativeEvent.contentOffset;
              scrollOffset.setValue(y);
              if (Platform.OS === "android") {
                setAndroidInsetTop(Math.max(0, MEMO_TOP_INSET - Math.max(0, y)));
              }
            }}
            onTouchStart={(event) => {
              touchStartY.current = event.nativeEvent.pageY;
            }}
            onTouchMove={(event) => {
              const startY = touchStartY.current;
              if (startY !== null && Math.abs(event.nativeEvent.pageY - startY) > 3) {
                showScrollThumb();
              }
            }}
            onTouchEnd={() => {
              touchStartY.current = null;
            }}
            onTouchCancel={() => {
              // iOS 인풋이 스크롤 제스처를 가져가면 JS 터치 이벤트가 여기서 끝난다.
              if (touchStartY.current !== null) showScrollThumb();
              touchStartY.current = null;
            }}
            placeholder="메모를 입력해 주세요."
            placeholderTextColor={colors.gray[400]}
            scrollEnabled
            textAlignVertical="top"
            value={text}
          />
          {Platform.OS === "ios" && (
            <View
              pointerEvents="none"
              className="absolute right-2 top-0 w-2 bg-gray-0"
              style={{ height: inputHeight }}
            />
          )}
          {canShowScrollThumb && (
            <Animated.View
              pointerEvents="none"
              style={{
                position: "absolute",
                top: SCROLL_THUMB_TOP,
                right: 2.5,
                width: 3,
                height: thumbHeight,
                borderRadius: 10,
                backgroundColor: colors.gray[500],
                opacity: scrollThumbOpacity,
                transform: [
                  {
                    translateY: scrollOffset.interpolate({
                      inputRange: [0, scrollRange],
                      outputRange: [0, scrollTrackHeight - thumbHeight],
                      extrapolate: "clamp",
                    }),
                  },
                ],
              }}
            />
          )}
          <View className="mt-2 items-end">
            <TextLimitCounter {...counter} limit={PRODUCT_MEMO_LIMIT} />
          </View>
        </View>
        <View className="flex-row gap-4">
          {savedMemo !== null && (
            <View className="flex-1">
              <Button
                variant="secondary"
                isDisabled={isSaving || isLeaving}
                onPress={requestDelete}
              >
                삭제
              </Button>
            </View>
          )}
          <View className="flex-1">
            <Button
              isDisabled={!hasText || isSaving || isLeaving}
              onPress={() => void submit(normalizeText(text))}
            >
              저장
            </Button>
          </View>
        </View>
      </View>
      <ActionModal
        visible={isDeleteOpen}
        type="2Btn"
        title="메모를 삭제하시겠습니까?"
        description="삭제한 메모는 복구할 수 없습니다."
        contentClassName="w-full max-w-[295px] items-center gap-5"
        scrimOpacity={0.5}
        secondaryAction={{
          label: "삭제하기",
          onPress: () => {
            closeDelete();
            void submit(null);
          },
        }}
        primaryAction={{ label: "취소", onPress: closeDelete }}
        onRequestClose={closeDelete}
      />
      <ActionModal
        visible={isExitOpen}
        type="2Btn"
        title="나가시겠습니까?"
        description={"지금 나가면 작성 중인 내용은\n저장되지 않고 모두 사라집니다."}
        secondaryAction={{
          label: "나가기",
          onPress: () => {
            setExitOpen(false);
            setLeaving(true);
          },
        }}
        primaryAction={{ label: "계속 작성하기", onPress: () => setExitOpen(false) }}
        onRequestClose={() => setExitOpen(false)}
      />
    </KeyboardAvoidingView>
  );
}
