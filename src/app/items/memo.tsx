import { MemberOnly } from "@/components/MemberOnly";
import { ItemMemoScreen } from "@/screens/item-detail/ItemMemoScreen";

export default function ItemMemoRoute() {
  return (
    <MemberOnly>
      <ItemMemoScreen />
    </MemberOnly>
  );
}
