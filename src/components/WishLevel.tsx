import AsyncStorage from "@react-native-async-storage/async-storage";
import { clsx } from "clsx";
import { LinearGradient } from "expo-linear-gradient";
import { cssInterop } from "nativewind";
import { useRef, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";

import TooltipSvg from "@/assets/images/icon-tooltip.svg";
import { Chip } from "@/components/Chip";
import { Tooltip } from "@/components/Tooltip";
import { useNativeModalVisible } from "@/hooks/useNativeModalVisible";
import { colors } from "@/theme";
import { WISH_LEVEL_DOT_CLASSNAMES, WISH_LEVEL_LABELS, type WishLevelKey } from "@/types/wish-item";

const HINT_BUTTON_SIZE = 48;
// LevelList py-2.5
const LIST_PADDING_Y = 10;

const SCRIM_COLORS = ["rgba(255, 255, 255, 0.88)", "rgba(255, 255, 255, 0)"] as const;

const HintIcon = cssInterop(TooltipSvg, {
  className: { target: "style", nativeStyleToProp: { width: true, height: true } },
});

type Levels = { high: number; medium: number; low: number };

type ChipLayout = { x: number; y: number; width: number; height: number };

type OpenDirection = "auto" | "up" | "down";

type WishLevelProps = {
  levels: Levels;
  label?: string;
  openDirection?: OpenDirection;
  hint?: string;
  /** 열람 기록 키. 문구 줄바꿈만 바꿔도 이미 본 툴팁이 다시 뜨지 않게 기존 키를 이어 쓴다. */
  hintSeenKey?: string;
  hasScrim?: boolean;
  selected?: WishLevelKey | null;
  onSelect?: (level: WishLevelKey) => void;
  /** 상품 상세 Figma WishLevel은 칩 높이가 32다. ALL·폴더·검색(wishscore)은 기본 28. */
  chipClassName?: string;
};

const LEVEL_KEYS: WishLevelKey[] = ["high", "medium", "low"];

function LevelItem({
  label,
  dotClassName,
  count,
  isSelected,
  onPress,
}: {
  label: string;
  dotClassName: string;
  count: number;
  isSelected: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole={onPress ? "menuitem" : undefined}
      accessibilityState={onPress ? { selected: isSelected } : undefined}
      disabled={!onPress}
      onPress={onPress}
      className={clsx(
        "flex-row items-center gap-2 rounded-full bg-gray-0 px-3 py-2 active:opacity-75",
        isSelected ? "border-[1.5px] border-gray-400" : "border border-gray-200",
      )}
      style={{
        shadowColor: colors.gray[1000],
        shadowOffset: { width: 0, height: 4 },
        shadowRadius: 10,
        shadowOpacity: 0.1,
        elevation: 4,
      }}
    >
      <View className={`size-2 rounded-full ${dotClassName}`} />
      <View className="flex-row items-center gap-1">
        <Text className="text-gray-1000 font-b3">{label}</Text>
        <Text className="text-gray-900 font-label-14">{count >= 999 ? "999+" : String(count)}</Text>
      </View>
    </Pressable>
  );
}

function LevelList({
  levels,
  selected,
  onSelect,
  onLayout,
}: {
  levels: Levels;
  selected: WishLevelKey | null;
  onSelect?: (level: WishLevelKey) => void;
  onLayout: (height: number) => void;
}) {
  return (
    <View
      className="items-start gap-2 py-2.5"
      onLayout={(event) => onLayout(event.nativeEvent.layout.height)}
    >
      {LEVEL_KEYS.map((key) => (
        <LevelItem
          key={key}
          label={WISH_LEVEL_LABELS[key]}
          dotClassName={WISH_LEVEL_DOT_CLASSNAMES[key]}
          count={levels[key]}
          isSelected={key === selected}
          onPress={onSelect && (() => onSelect(key))}
        />
      ))}
    </View>
  );
}

// ALL-009·PDT-002 처음 펼칠 때 툴팁을 한 번 띄운다. 화면마다 문구가 달라 문구별로 기록한다.
const HINT_SEEN_KEY = "wish-level-tooltip-seen:";
const seenHints = new Set<string>();

function showHintOnce(hint: string, show: () => void) {
  if (seenHints.has(hint)) return;
  seenHints.add(hint);
  AsyncStorage.getItem(HINT_SEEN_KEY + hint)
    .then((value) => {
      if (value) return;
      show();
      return AsyncStorage.setItem(HINT_SEEN_KEY + hint, "1");
    })
    .catch(() => {});
}

export function WishLevel({
  levels,
  label = "위시 레벨",
  openDirection = "auto",
  hint,
  hintSeenKey = hint,
  hasScrim = false,
  selected = null,
  onSelect,
  chipClassName,
}: WishLevelProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isUp, setIsUp] = useState(false);
  const [chipLayout, setChipLayout] = useState<ChipLayout>({ x: 0, y: 0, width: 0, height: 0 });
  // 선택 상태에서는 펼치면서 칩 문구가 "높음" → "위시 레벨"로 바뀌어 너비가 달라진다.
  const [chipWidth, setChipWidth] = useState(0);
  const [listHeight, setListHeight] = useState(140);
  const [isHintOpen, setHintOpen] = useState(false);
  const chipRef = useRef<View>(null);
  const { height: screenHeight } = useWindowDimensions();
  const isNativeVisible = useNativeModalVisible(isOpen);

  function handleClose() {
    setIsOpen(false);
    setHintOpen(false);
  }

  function handlePress() {
    if (isOpen) {
      handleClose();
      return;
    }
    chipRef.current?.measureInWindow((x, y, width, height) => {
      const spaceBelow = screenHeight - y - height;
      setChipLayout({ x, y, width, height });
      setIsUp(openDirection === "auto" ? spaceBelow < listHeight : openDirection === "up");
      setIsOpen(true);
      if (hint && hintSeenKey) showHintOnce(hintSeenKey, () => setHintOpen(true));
    });
  }

  // Figma PDT-02: 상세에서 위로 펼친 목록은 보이는 칩과 8 떨어진다. 목록 위아래 여백 10을 빼 2 내린다.
  const listBottom = screenHeight - chipLayout.y - (openDirection === "up" ? 2 : 0);
  const listPosition = isUp
    ? { bottom: listBottom, left: chipLayout.x }
    : { top: chipLayout.y + chipLayout.height, left: chipLayout.x };
  // Figma PDT-03: ?(48)는 첫 레벨 칩 바로 위에 붙고, 말풍선은 ? 터치 영역과 10 떨어진다.
  const hintTop = screenHeight - listBottom - listHeight + LIST_PADDING_Y - HINT_BUTTON_SIZE;

  return (
    <View
      ref={chipRef}
      className="self-start"
      onLayout={(event) => setChipWidth(event.nativeEvent.layout.width)}
    >
      <Chip
        // 시안(4207:62041): 닫혀 있으면 고른 레벨 이름을, 펼치면 "위시 레벨"을 보여 준다.
        label={!isOpen && selected ? WISH_LEVEL_LABELS[selected] : label}
        color="black"
        isOpen={isOpen}
        onPress={handlePress}
        accessibilityLabel="위시 레벨 필터"
        className={chipClassName}
      />

      <Modal
        visible={isNativeVisible}
        transparent
        animationType="none"
        onRequestClose={handleClose}
      >
        <Pressable className="absolute inset-0" onPress={handleClose}>
          {hasScrim ? (
            <LinearGradient colors={SCRIM_COLORS} style={StyleSheet.absoluteFill} />
          ) : null}
        </Pressable>

        {hasScrim ? (
          <View className="absolute" style={{ top: chipLayout.y, left: chipLayout.x }}>
            <Chip
              label={label}
              color="black"
              isOpen
              onPress={handleClose}
              accessibilityLabel="위시 레벨 필터"
              className={chipClassName}
            />
          </View>
        ) : null}

        <View className="absolute" style={listPosition}>
          <LevelList
            levels={levels}
            selected={selected}
            onSelect={
              onSelect &&
              ((level) => {
                onSelect(level);
                handleClose();
              })
            }
            onLayout={setListHeight}
          />
        </View>

        {hint && openDirection === "up" ? (
          // 상세처럼 위로 열도록 정한 화면만. ALL·검색이 공간이 없어 위로 열려도 기존 위치를 쓴다.
          // Figma MSG-PDT-011: 위로 펼치면 ?는 목록 바로 위, 말풍선은 그 위에 아래쪽 꼬리로 둔다.
          <>
            <Pressable
              accessibilityLabel="위시 레벨 설명"
              accessibilityRole="button"
              className="absolute size-12 items-center justify-center active:opacity-75"
              style={{ top: hintTop, left: chipLayout.x - 5 }}
              onPress={() => setHintOpen((prev) => !prev)}
            >
              <HintIcon className="size-6" />
            </Pressable>
            {isHintOpen ? (
              <View
                className="absolute"
                style={{
                  bottom: screenHeight - hintTop + 10,
                  left: chipLayout.x,
                }}
              >
                <Tooltip
                  arrowPosition="bottom"
                  maxWidthClassName="max-w-[340px]"
                  message={hint}
                  onClose={() => setHintOpen(false)}
                />
              </View>
            ) : null}
          </>
        ) : hint ? (
          <View
            className="absolute flex-row items-start"
            style={{
              top: chipLayout.y + chipLayout.height / 2 - HINT_BUTTON_SIZE / 2,
              left: chipLayout.x + chipWidth,
            }}
          >
            <Pressable
              accessibilityLabel="위시 레벨 설명"
              accessibilityRole="button"
              className="size-12 items-center justify-center active:opacity-75"
              onPress={() => setHintOpen((prev) => !prev)}
            >
              <HintIcon className="size-6" />
            </Pressable>
            {isHintOpen ? (
              <View className="pl-2.5 pt-1">
                <Tooltip arrowPosition="left" message={hint} onClose={() => setHintOpen(false)} />
              </View>
            ) : null}
          </View>
        ) : null}
      </Modal>
    </View>
  );
}
