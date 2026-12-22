import { clsx } from "clsx";
import { forwardRef, useState } from "react";
import { Platform, Pressable, Text, TextInput, View } from "react-native";

import SendSvg from "@/assets/images/icon-send.svg";
import { useScrollIndicator } from "@/components/Field";
import { TextLimitCounter } from "@/components/TextLimitCounter";
import { COMMENT_MAX_LENGTH } from "@/constants/comments";
import { useTextLimit } from "@/hooks/useTextLimit";
import { colors, typography } from "@/theme";
import { normalizeText, textLength } from "@/utils/text";

const SEND_ICON_SIZE = 26.667;
// 3줄(22.4×3)까지 늘고 그 뒤로는 입력창 안에서 스크롤함. 위아래 여백 13은 바깥에 둔다.
const MAX_TEXT_HEIGHT = 68;
const TEXT_PADDING_Y = 13;
// iOS는 입력창이 기본 스크롤바를 그리고, Android는 그리지 않아 아이템명 칸처럼 직접 그린다(BUG-185).
const hasScrollIndicator = Platform.OS === "android";
export { COMMENT_MAX_LENGTH };

type CommentInputProps = {
  value: string;
  onChangeText: (value: string) => void;
  onSend: () => void;
  placeholder?: string;
  errorMessage?: string;
  isDisabled?: boolean;
  bottomInset?: number;
  isEditing?: boolean;
};

export const CommentInput = forwardRef<TextInput, CommentInputProps>(function CommentInput(
  {
    value,
    onChangeText,
    onSend,
    placeholder = `댓글을 입력해 주세요. (최대 ${COMMENT_MAX_LENGTH}자)`,
    errorMessage,
    isDisabled = false,
    bottomInset = 40,
    isEditing = false,
  },
  ref,
) {
  const [isFocused, setIsFocused] = useState(false);
  const scroll = useScrollIndicator();
  const { bar } = scroll.bar;
  const { limitInput, onSelectionChange, ...counter } = useTextLimit(
    value,
    COMMENT_MAX_LENGTH,
    textLength,
  );
  const validationError =
    counter.count > COMMENT_MAX_LENGTH
      ? `댓글은 ${COMMENT_MAX_LENGTH}자 이하로 입력해 주세요.`
      : errorMessage;
  const canSend = value.trim().length > 0 && !validationError && !isDisabled;

  return (
    <View
      className={clsx(
        "w-full overflow-hidden border-t border-gray-200 bg-gray-0 px-margin pt-3",
        validationError ? "items-start gap-2" : "items-start justify-center",
      )}
      style={{ paddingBottom: bottomInset }}
    >
      {validationError ? (
        <Text accessibilityLiveRegion="polite" className="w-full text-semantic-error font-note">
          {validationError}
        </Text>
      ) : null}

      <View
        className={clsx(
          "min-h-12 w-full flex-row items-center justify-between rounded border-field bg-gray-0 pl-4 pr-1",
          validationError
            ? "border-semantic-error"
            : isFocused || value
              ? "border-gray-600"
              : "border-gray-300",
        )}
      >
        {/* 여백을 입력창 안에 두면 iOS가 스크롤한 줄을 여백 위에 잘린 채 그린다(BUG-184). */}
        <View className="min-w-0 flex-1 justify-center self-stretch py-[13px]">
          <TextInput
            ref={ref}
            accessibilityLabel="댓글 입력"
            editable={!isDisabled}
            multiline
            scrollEnabled
            className="p-0 text-gray-900 font-label-16-medium-input"
            placeholder={placeholder}
            placeholderTextColor={colors.gray[400]}
            style={{
              maxHeight: MAX_TEXT_HEIGHT,
              lineHeight: typography["label-16-medium"].size * 1.4,
            }}
            value={value}
            onFocus={() => setIsFocused(true)}
            onBlur={() => setIsFocused(false)}
            onChangeText={(text) => onChangeText(limitInput(normalizeText(text)))}
            onSelectionChange={onSelectionChange}
            onLayout={hasScrollIndicator ? scroll.handleLayout : undefined}
            onContentSizeChange={hasScrollIndicator ? scroll.handleContentSizeChange : undefined}
            onScroll={hasScrollIndicator ? scroll.handleScroll : undefined}
          />
          {/* Figma CMT-01 ScrollBar: 글 영역 오른쪽 끝, 폭 3, #B9B9B9. */}
          {hasScrollIndicator && bar ? (
            <View
              pointerEvents="none"
              className="absolute right-0 w-[3px] rounded-[1.5px] bg-gray-400"
              style={{ top: TEXT_PADDING_Y + bar.offset, height: bar.length }}
            />
          ) : null}
        </View>
        <Pressable
          accessibilityLabel={isEditing ? "댓글 수정 저장" : "댓글 등록"}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canSend }}
          className="size-12 items-center justify-center active:opacity-75"
          disabled={!canSend}
          onPress={onSend}
        >
          <SendSvg
            width={SEND_ICON_SIZE}
            height={SEND_ICON_SIZE}
            color={canSend ? colors.gray[900] : colors.gray[400]}
          />
        </Pressable>
      </View>
      <View className="mt-1 self-end">
        <TextLimitCounter {...counter} limit={COMMENT_MAX_LENGTH} />
      </View>
    </View>
  );
});
