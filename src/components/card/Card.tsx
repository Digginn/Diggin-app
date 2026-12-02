import { clsx } from "clsx";
import { Image, type ImageSource } from "expo-image";
import { cssInterop } from "nativewind";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import OwnedBadgeIcon from "@/assets/images/icon-basket-check-white.svg";
import SelectCheckOnSvg from "@/assets/images/icon-select-check-on.svg";
import { FallbackImg } from "@/components/FallbackImg";

const StyledImage = cssInterop(Image, { className: "style" });

export const CARD_IMAGE_FRAME = "aspect-square w-full rounded-lg bg-gray-100";

/** none: 일반 목록, unselected/selected: 선택 모드 */
export type CardSelectState = "none" | "unselected" | "selected";

const CHECK_ICON_SIZE = 20;

type CardProps = {
  name: string;
  price: number | string | null;
  thumbnailUrl?: string | null;
  thumbnailSource?: ImageSource | number;
  brand?: string | null;
  isOwned?: boolean;
  /** FLD-004 나의 소장템 폴더 안에서는 배지만 붙이고 흰색 Dim은 끈다. */
  hasOwnedDim?: boolean;
  onPress?: () => void;
  /** 길게 누르는 도중 선택 모드로 바뀌어도 유지해야 손을 뗄 때 onPress가 실행되지 않는다. */
  onLongPress?: () => void;
  select?: CardSelectState;
  className?: string;
};

export function Card({
  name,
  price,
  thumbnailUrl,
  thumbnailSource,
  brand,
  isOwned = false,
  hasOwnedDim = true,
  onPress,
  onLongPress,
  select = "none",
  className,
}: CardProps) {
  const [failedSource, setFailedSource] = useState<ImageSource | number | string | null>();
  // null, undefined, 빈 문자열을 모두 "이미지 없음"으로 보도록 처리
  const suppliedSource = thumbnailSource ?? thumbnailUrl;
  const thumbnail = suppliedSource && suppliedSource !== failedSource ? suppliedSource : undefined;
  const isSelectMode = select !== "none";
  const isSelected = select === "selected";
  const isInteractive = Boolean(onPress || onLongPress);

  return (
    <Pressable
      accessibilityRole={isSelectMode ? "checkbox" : isInteractive ? "button" : undefined}
      accessibilityState={isSelectMode ? { checked: isSelected } : undefined}
      accessibilityLabel={isOwned ? `${name}, 나의 소장템` : isInteractive ? name : undefined}
      className={clsx("gap-2", isInteractive && "active:opacity-75", className)}
      disabled={!isInteractive}
      onPress={onPress}
      onLongPress={onLongPress}
    >
      {thumbnail ? (
        <StyledImage
          className={CARD_IMAGE_FRAME}
          contentFit="cover"
          autoplay={false}
          onError={() => setFailedSource(thumbnail)}
          source={thumbnail}
        />
      ) : (
        <FallbackImg className={CARD_IMAGE_FRAME} />
      )}
      {isOwned && (
        <View
          pointerEvents="none"
          className={clsx(
            "absolute inset-x-0 top-0 aspect-square rounded-lg",
            hasOwnedDim && "bg-gray-0/40",
          )}
        >
          <View className="absolute left-1.5 top-1.5 size-6 items-center justify-center rounded-full bg-gray-900 shadow-sm">
            <View className="size-4 items-center justify-center">
              <OwnedBadgeIcon width={12} height={12} />
            </View>
          </View>
        </View>
      )}
      <View className="w-full gap-1.5">
        <View className="w-full gap-1.5">
          <Text
            className="w-full text-gray-900 font-label-12-regular"
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            {name}
          </Text>
          <View className="flex-row">
            <Text
              className="min-w-0 max-w-[94px] shrink text-gray-1000 font-price-s"
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {price === null
                ? "가격 정보 없음"
                : typeof price === "number"
                  ? price.toLocaleString("ko-KR")
                  : price}
            </Text>
            {price !== null && (
              <Text className="shrink-0 text-gray-900 font-label-12-regular">원</Text>
            )}
          </View>
        </View>
        <View className="h-3 w-full flex-row items-center">
          {brand ? (
            <Text
              className="min-w-0 flex-1 text-gray-500 font-brand-s"
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {brand}
            </Text>
          ) : null}
        </View>
      </View>

      {isSelected ? (
        <>
          <View className="absolute inset-x-0 top-0 aspect-square rounded-lg bg-gray-1000/15" />
          <View className="absolute right-1.5 top-1.5 size-6 items-center justify-center">
            <SelectCheckOnSvg width={CHECK_ICON_SIZE} height={CHECK_ICON_SIZE} />
          </View>
        </>
      ) : null}
    </Pressable>
  );
}
