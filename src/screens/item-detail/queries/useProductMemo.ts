import { useQuery } from "@tanstack/react-query";

import { fetchProductMemo, productKeys } from "@/api/products";
import { useAuth } from "@/contexts/AuthContext";

export function useProductMemo(id: string, enabled = true) {
  const { session } = useAuth();
  const viewer = session?.user.id ?? null;
  return useQuery({
    queryKey: productKeys.memo(id, viewer),
    queryFn: () => fetchProductMemo(id),
    enabled: enabled && viewer !== null && /^[1-9]\d*$/.test(id),
  });
}
