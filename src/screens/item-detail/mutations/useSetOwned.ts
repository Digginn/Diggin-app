import { useMutation, useQueryClient } from "@tanstack/react-query";

import { folderKeys, setOwned } from "@/api/folders";
import { productKeys, type ProductDetail } from "@/api/products";

export function useSetOwned(productId: string) {
  const queryClient = useQueryClient();
  const detailKey = productKeys.detail(productId);
  return useMutation({
    // 해제는 되살아난 위시레벨과 같이 바꿔야 미선택 상태가 잠깐 보이지 않아(BUG-205) 상세를 바로 다시 불러온다.
    // 다시 불러왔는지 돌려줘 뒤의 무효화에서 상세를 또 부르지 않는다.
    mutationFn: async (isOwned: boolean) => {
      await setOwned(productId, isOwned);
      if (isOwned) return false;
      return queryClient
        .refetchQueries({ queryKey: detailKey, exact: true }, { throwOnError: true })
        .then(
          () => true,
          () => false,
        );
    },
    // 다시 불러오기가 실패해도 바구니가 옛 상태로 남아 같은 요청을 또 보내지 않게 결과를 먼저 반영한다.
    // 소장하면 위시레벨이 비워지고, 해제할 때 되살아나는 값은 다시 불러와야 알 수 있다.
    onSuccess: (isDetailRefetched, isOwned) => {
      if (isDetailRefetched) return;
      queryClient.setQueryData<ProductDetail>(detailKey, (previous) =>
        previous
          ? {
              ...previous,
              isOwned,
              values: isOwned ? { ...previous.values, wishLevel: null } : previous.values,
            }
          : previous,
      );
    },
    // 소장 여부·위시레벨이 바뀌고 나의 소장템 폴더 미리보기·개수도 바뀐다.
    onSettled: (isDetailRefetched) =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: productKeys.all,
          predicate: (query) =>
            !isDetailRefetched || JSON.stringify(query.queryKey) !== JSON.stringify(detailKey),
        }),
        queryClient.invalidateQueries({ queryKey: folderKeys.all }),
      ]),
  });
}
