import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState, type RefObject } from "react";
import {
  findNodeHandle,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, Mask, Rect } from "react-native-svg";

import LinkIcon from "@/assets/images/first-visit/icon-link.svg";
import ShareIcon from "@/assets/images/first-visit/icon-share.svg";
import type { FirstVisitGuideKind } from "@/hooks/useFirstVisitGuide";
import { useNativeModalVisible } from "@/hooks/useNativeModalVisible";
import { colors } from "@/theme";

import { DigginTutorialWindow } from "../../modules/diggin-tutorial-window";

type Target = "owned" | "fab" | "wish" | "vote" | "card" | "basket" | "basketHelp";

// ISS-161 닫기(X) 없이 안내가 1.5초 보인 뒤 화면 아무 곳이나 누르면 닫는다(안내 4종 공통).
const CLOSE_AFTER_MS = 1500;
type Bounds = { x: number; y: number; width: number; height: number };
type GuideTargets = Partial<Record<Target, RefObject<View | null>>>;

function CoachPointer({
  left,
  top,
  length,
  direction = "down",
}: {
  left: number;
  top: number;
  length: number;
  direction?: "down" | "left" | "right";
}) {
  const isHorizontal = direction !== "down";
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        left,
        top,
        width: isHorizontal ? length : 12,
        height: isHorizontal ? 12 : length,
      }}
    >
      <View
        style={{
          width: 12,
          height: length,
          left: isHorizontal ? (length - 12) / 2 : 0,
          top: isHorizontal ? (12 - length) / 2 : 0,
          transform: [
            { rotate: direction === "left" ? "90deg" : direction === "right" ? "-90deg" : "0deg" },
          ],
        }}
      >
        <View
          style={{
            position: "absolute",
            left: 5.25,
            top: 0,
            width: 1.5,
            height: length - 6,
            experimental_backgroundImage:
              "linear-gradient(to bottom, rgba(255,255,255,0), rgba(255,255,255,1))",
          }}
        />
        {/* SVG 필터 그림자는 앱에서 그려지지 않아 View 그림자로 둔다(Figma Dot #FFFFFF 60%, Blur 10, Spread 3). */}
        <View
          style={{
            position: "absolute",
            left: 2,
            top: length - 8,
            width: 8,
            height: 8,
            borderRadius: 4,
            backgroundColor: colors.gray[0],
            boxShadow: "0px 0px 10px 3px rgba(255, 255, 255, 0.6)",
          }}
        />
      </View>
    </View>
  );
}

function CoachMark({
  title,
  description,
  isCentered = false,
  isRightAligned = false,
}: {
  title: string;
  description: string;
  isCentered?: boolean;
  isRightAligned?: boolean;
}) {
  return (
    <View
      className={
        isCentered ? "items-center gap-1" : isRightAligned ? "items-end gap-1" : "items-start gap-1"
      }
    >
      <Text className="text-gray-0 font-label-16-bold">{title}</Text>
      <Text
        className={`text-gray-300 font-b4 ${isCentered ? "text-center" : isRightAligned ? "text-right" : ""}`}
      >
        {description}
      </Text>
    </View>
  );
}

export function FirstVisitGuide({
  kind,
  targets,
  onClose,
}: {
  kind: FirstVisitGuideKind;
  targets?: GuideTargets;
  onClose: () => void;
}) {
  const modalRef = useRef<Modal>(null);
  function configureNavigationBar() {
    const tag = findNodeHandle(modalRef.current);
    if (tag == null) return;
    void DigginTutorialWindow?.applyNavigationBar(tag).catch((error) => {
      if (__DEV__ && modalRef.current) console.warn("튜토리얼 내비게이션 바 설정 실패", error);
    });
  }

  // 로딩 창이 사라지는 렌더에서 바로 띄우면 그 창이 아직 닫히는 중으로 잡히지 않아 iOS가 무시한다.
  // 한 프레임 뒤에 띄워 닫힘을 먼저 기다리게 한다.
  const [isReady, setReady] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const isNativeVisible = useNativeModalVisible(isReady);
  const [canClose, setCanClose] = useState(false);
  useEffect(() => {
    if (!isNativeVisible) return;
    const timer = setTimeout(() => setCanClose(true), CLOSE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [isNativeVisible]);
  const { width, height } = useWindowDimensions();
  const [modalSize, setModalSize] = useState<{ width: number; height: number } | null>(null);
  const dimWidth = modalSize?.width ?? "100%";
  const dimHeight = modalSize?.height ?? "100%";
  const insets = useSafeAreaInsets();
  const [bounds, setBounds] = useState<Partial<Record<Target, Bounds>>>({});

  useEffect(() => {
    let isActive = true;
    // 첫 레이아웃/폴더 스크롤이 끝난 위치를 사용합니다. 고정 좌표로 강조하지 않습니다.
    const timer = setTimeout(() => {
      for (const [target, ref] of Object.entries(targets ?? {})) {
        ref.current?.measureInWindow((x, y, targetWidth, targetHeight) => {
          if (isActive && targetWidth > 0 && targetHeight > 0) {
            setBounds((previous) => ({
              ...previous,
              [target]: {
                x,
                // edge-to-edge 화면의 측정 좌표에는 상태바 영역이 이미 포함된다.
                y,
                width: targetWidth,
                height: targetHeight,
              },
            }));
          }
        });
      }
    }, 150);
    return () => {
      isActive = false;
      clearTimeout(timer);
    };
  }, [targets, width, height, insets.top]);

  const owned = bounds.owned;
  const fab = bounds.fab;
  const wish = bounds.wish;
  const vote = bounds.vote;
  const card = bounds.card;
  const basket = bounds.basket;
  // Figma TUT-03 9447:94579: 점은 ? 아이콘 정중앙, ?가 없으면 구멍 오른쪽 8에 둔다.
  const basketDot = basket && {
    x: bounds.basketHelp
      ? bounds.basketHelp.x + bounds.basketHelp.width / 2
      : basket.x + 16 + 20 + 8,
    y: basket.y + basket.height / 2,
  };
  // ? 위치는 포인터 점만 잡고 비추지 않는다.
  const holes = Object.entries(bounds).flatMap(([target, rect]) => {
    if (target === "basketHelp") return [];
    if (target === "vote") return { ...rect, radius: 0 };
    if (target === "card") {
      return {
        ...rect,
        x: rect.x - 4,
        y: rect.y - 4,
        width: rect.width + 8,
        height: rect.height + 12,
        radius: 12,
      };
    }
    if (target === "basket") {
      // Figma 지름 40 원을 칩 왼쪽에서 16 지점에 맞춘다. 칩 바깥 4가 드러나 테처럼 보인다.
      return {
        x: rect.x + 16 - 20,
        y: rect.y + rect.height / 2 - 20,
        width: 40,
        height: 40,
        radius: 20,
      };
    }
    if (target === "wish") {
      // Figma TUT-03 칩(32)보다 위아래 4 큰 40, 모서리 Full(REQ-094).
      return {
        ...rect,
        x: rect.x - 4,
        y: rect.y + 4,
        width: rect.width + 8,
        height: 40,
        radius: 20,
      };
    }
    return {
      ...rect,
      x: rect.x - 4,
      y: rect.y - 4,
      width: rect.width + 8,
      height: rect.height + (target === "owned" ? 22 : 8),
      radius: target === "fab" ? 31 : 16,
    };
  });

  return (
    <>
      {/* Figma처럼 상태표시줄도 Dim 아래에 있게 어두운 아이콘으로 둔다(BUG-211).
          Android 안내 창은 뜨는 순간 화면의 설정을 복사하므로 한 프레임 뒤에 뜨는 창보다 먼저 바꾼다. */}
      <StatusBar style="dark" />
      <Modal
        ref={modalRef}
        onShow={Platform.OS === "android" ? configureNavigationBar : undefined}
        visible={isNativeVisible}
        transparent
        statusBarTranslucent
        navigationBarTranslucent
        animationType="none"
        onRequestClose={() => {
          if (canClose) onClose();
        }}
      >
        <View
          className="flex-1"
          accessibilityViewIsModal
          onLayout={
            Platform.OS === "android"
              ? ({ nativeEvent: { layout } }) => {
                  if (layout.width > 0 && layout.height > 0) {
                    // Svg는 숫자 크기를 정수 dp로 자르므로 마지막 물리 픽셀까지 덮는다.
                    setModalSize({
                      width: Math.ceil(layout.width),
                      height: Math.ceil(layout.height),
                    });
                  }
                }
              : undefined
          }
        >
          {/* Android SVG의 백분율은 부분 갱신 때 캔버스의 잘린 영역을 기준으로 계산될 수 있다. */}
          <Svg width={dimWidth} height={dimHeight} style={StyleSheet.absoluteFill}>
            <Defs>
              <Mask
                id="first-visit-spotlight"
                maskUnits="userSpaceOnUse"
                x={0}
                y={0}
                width={dimWidth}
                height={dimHeight}
              >
                <Rect width={dimWidth} height={dimHeight} fill="white" />
                {holes.map((rect, index) => (
                  <Rect key={index} {...rect} rx={rect.radius} fill="black" />
                ))}
              </Mask>
            </Defs>
            <Rect
              width={dimWidth}
              height={dimHeight}
              fill={colors.gray[1000]}
              opacity={0.72}
              mask="url(#first-visit-spotlight)"
            />
          </Svg>

          {kind === "all" && (
            <View className="absolute inset-x-margin" style={{ top: insets.top + 103 }}>
              <Text className="text-gray-0 font-h2">위시 아이템을 추가하는 방법</Text>
              <Text className="mt-2.5 text-gray-0 font-b1">
                {"아래 두 가지 방법으로\n텅 빈 공간을 가득 채워보세요."}
              </Text>
              <View className="mt-[58px] gap-[30px]">
                <View className="gap-10">
                  <View className="flex-row items-start gap-3">
                    <View className="size-10 items-center justify-center rounded-full bg-gray-0">
                      <View className="-rotate-45">
                        <LinkIcon />
                      </View>
                    </View>
                    <View className="flex-1">
                      <CoachMark
                        title="링크 복사"
                        description={
                          "타 쇼핑 앱에서 아이템의 링크를 복사한\n후 Diggin을 열면 자동으로 불러옵니다."
                        }
                      />
                    </View>
                  </View>
                  <View className="flex-row items-start gap-3">
                    <View className="size-10 items-center justify-center rounded-full bg-gray-0">
                      <ShareIcon />
                    </View>
                    <View className="flex-1">
                      <CoachMark
                        title="공유하기"
                        description={
                          "타 쇼핑 앱의 아이템 공유하기를 누르고\n공유 목록에서 Diggin을 선택하세요."
                        }
                      />
                    </View>
                  </View>
                </View>
                <View className="h-px bg-gray-0/20" />
                <View className="flex-row items-start gap-[14px] rounded-xl bg-gray-900 px-4 py-[14px]">
                  <Text className="text-gray-0 font-label-16-bold">Tip</Text>
                  <Text className="flex-1 text-gray-300 font-b4">
                    {
                      "갤러리의 '모든 사진'과 '앨범'과 같습니다.\nALL 탭은 아이템의 개별 나열,\nFOLDER 탭은 아이템들의 묶음입니다."
                    }
                  </Text>
                </View>
              </View>
            </View>
          )}

          {kind === "folder" && owned && (
            <>
              <View
                className="absolute"
                style={{
                  left: owned.x + owned.width + 46,
                  top: owned.y + owned.height / 2 - 3,
                }}
              >
                <CoachMark
                  isCentered
                  title="나의 소장템"
                  description={"구매한 아이템을\n저장할 수 있습니다."}
                />
              </View>
              <CoachPointer
                length={37}
                direction="left"
                left={owned.x + owned.width + 14}
                top={owned.y + owned.height / 2 + 1}
              />
            </>
          )}
          {kind === "folder" && fab && (
            <>
              <View
                className="absolute"
                style={{ left: fab.x + fab.width / 2 - 124, top: fab.y - 124, width: 124 }}
              >
                <CoachMark
                  title="새 폴더 만들기"
                  isRightAligned
                  description={"해당 버튼을 눌러\n새로운 폴더를 만듭니다."}
                />
              </View>
              <CoachPointer length={37} left={fab.x + fab.width / 2 - 6} top={fab.y - 60} />
            </>
          )}
          {kind === "folder-detail" && card && (
            <>
              <View
                className="absolute w-[150px]"
                style={{ left: card.x + card.width + 73, top: card.y + 56 }}
              >
                <CoachMark
                  title="길게 눌러 선택"
                  description={"아이템을 눌러 선택한 뒤\n한 번에 삭제할 수 있습니다."}
                />
              </View>
              <CoachPointer
                length={49}
                direction="left"
                left={card.x + card.width + 16}
                top={card.y + 66}
              />
            </>
          )}
          {kind === "item-detail" && wish && (
            <>
              {/* TUT-03 수정안: 위시레벨 설명은 칩 위에 세로 포인터로 둔다(텍스트↔포인터 8). */}
              <View className="absolute" style={{ left: wish.x + 7, top: wish.y - 190 }}>
                <CoachMark
                  title="위시레벨"
                  description={"구매 우선순위를 높음·중간·낮음으로\n나눠 기록할 수 있습니다."}
                />
              </View>
              <CoachPointer length={113} left={wish.x + 35} top={wish.y - 119} />
            </>
          )}
          {kind === "item-detail" && basketDot && (
            <>
              {/* PDT-012 나의 소장템 설명은 ? 오른쪽에 가로 포인터로 둔다(점 반지름 4, 포인터 50, 간격 7). */}
              <View className="absolute" style={{ left: basketDot.x + 53, top: basketDot.y - 73 }}>
                <CoachMark
                  title="나의 소장템"
                  description={"이미 구매한 아이템은\n나의 소장템에 따로 모아\n둘 수 있습니다."}
                />
              </View>
              <CoachPointer
                length={50}
                direction="left"
                left={basketDot.x - 4}
                top={basketDot.y - 6}
              />
            </>
          )}
          {kind === "item-detail" && vote && (
            <>
              <View className="absolute inset-x-margin" style={{ top: vote.y - 104 }}>
                <CoachMark
                  isCentered
                  title="BUY / NOT 투표"
                  description="구매가 고민될 땐 다른 사용자에게 의견을 구할 수 있습니다."
                />
              </View>
              <CoachPointer length={41} left={width / 2 - 6} top={vote.y - 53} />
            </>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="첫 진입 안내 닫기"
            accessibilityState={{ disabled: !canClose }}
            className="absolute inset-0"
            onPress={() => {
              if (canClose) onClose();
            }}
          />
        </View>
      </Modal>
    </>
  );
}
