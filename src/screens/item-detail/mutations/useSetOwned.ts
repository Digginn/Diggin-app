import { useMutation, useQueryClient } from "@tanstack/react-query";

import { folderKeys, setOwned } from "@/api/folders";
import { productKeys, type ProductDetail } from "@/api/products";

export function useSetOwned(productId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (isOwned: boolean) => setOwned(productId, isOwned),
    // 다시 불러오기가 실패해도 바구니가 옛 상태로 남아 같은 요청을 또 보내지 않게 결과를 먼저 반영한다.
    // 소장하면 위시레벨이 비워지고, 해제할 때 되살아나는 값은 다시 불러와야 알 수 있다.
    onSuccess: (_, isOwned) =>
      queryClient.setQueryData<ProductDetail>(productKeys.detail(productId), (previous) =>
        previous
          ? {
              ...previous,
              isOwned,
              values: isOwned ? { ...previous.values, wishLevel: null } : previous.values,
            }
          : previous,
      ),
    // 소장 여부·위시레벨이 바뀌고 나의 소장템 폴더 미리보기·개수도 바뀐다.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: productKeys.all }),
        queryClient.invalidateQueries({ queryKey: folderKeys.all }),
      ]),
  });
}
