import { Animated, Text } from "react-native";

type TextLimitCounterProps = {
  count: number;
  limit: number;
  counterOffset: Animated.Value;
  isExceeding: boolean;
  unit?: string;
};

export function TextLimitCounter({
  count,
  limit,
  counterOffset,
  isExceeding,
  unit = "자",
}: TextLimitCounterProps) {
  return (
    <Animated.View style={{ transform: [{ translateX: counterOffset }] }}>
      <Text className={`font-note ${isExceeding ? "text-semantic-error" : "text-gray-600"}`}>
        {count}/{limit}
        {unit}
      </Text>
    </Animated.View>
  );
}
