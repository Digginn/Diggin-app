import { TextInput, View } from "react-native";

import { TextLimitCounter } from "@/components/TextLimitCounter";
import { useTextLimit } from "@/hooks/useTextLimit";
import { colors } from "@/theme";
import { normalizeText } from "@/utils/text";

import { limitBlankLines, POST_BODY_LIMIT, postBodyLength } from "../domain/postBody";

export function CommunityBodyField({
  value,
  onChangeText,
  isVote,
  hasError = false,
}: {
  value: string;
  onChangeText: (text: string) => void;
  isVote: boolean;
  hasError?: boolean;
}) {
  const { limitInput, onSelectionChange, ...counter } = useTextLimit(
    value,
    POST_BODY_LIMIT,
    postBodyLength,
  );
  const isAtLimit = counter.count === POST_BODY_LIMIT;
  const borderColor = hasError
    ? "border-semantic-error"
    : isAtLimit
      ? "border-gray-600"
      : "border-gray-300";
  return (
    <View className={`h-[120px] w-full rounded-field border-field bg-gray-0 p-4 ${borderColor}`}>
      <TextInput
        accessibilityLabel={isVote ? "투표글 본문" : "게시글 본문"}
        className="flex-1 p-0 text-gray-900 font-b1"
        multiline
        textAlignVertical="top"
        placeholder={
          isVote
            ? "구매가 고민되는 아이템은 투표를 올려 의견을 받아보세요."
            : "저장한 아이템에 대해 다른 사람들과 의견을 나누어 보세요."
        }
        placeholderTextColor={colors.gray[400]}
        value={value}
        onChangeText={(next) => onChangeText(limitInput(normalizeText(limitBlankLines(next))))}
        onSelectionChange={onSelectionChange}
      />
      {!hasError && (
        <View className="self-end">
          <TextLimitCounter {...counter} limit={POST_BODY_LIMIT} />
        </View>
      )}
    </View>
  );
}
