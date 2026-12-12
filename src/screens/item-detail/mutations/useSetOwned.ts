import { useMutation, useQueryClient } from "@tanstack/react-query";

import { folderKeys, setOwned } from "@/api/folders";
import { productKeys } from "@/api/products";

export function useSetOwned(productId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (isOwned: boolean) => setOwned(productId, isOwned),
    // 소장 여부·위시레벨이 바뀌고 나의 소장템 폴더 미리보기·개수도 바뀐다.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: productKeys.all }),
        queryClient.invalidateQueries({ queryKey: folderKeys.all }),
      ]),
  });
}
