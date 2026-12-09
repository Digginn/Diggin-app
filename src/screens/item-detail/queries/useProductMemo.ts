import { useQuery } from "@tanstack/react-query";

import { fetchProductMemo, productKeys } from "@/api/products";

export function useProductMemo(id: string, enabled = true) {
  return useQuery({
    queryKey: productKeys.memo(id),
    queryFn: () => fetchProductMemo(id),
    enabled: enabled && /^[1-9]\d*$/.test(id),
  });
}
