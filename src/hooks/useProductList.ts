import { infiniteQueryOptions, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";

import { fetchProductPage, PRODUCT_PAGE_SIZE, productKeys, type ProductSort } from "@/api/products";
import type { WishLevelKey } from "@/types/wish-item";

export function productListOptions(sort: ProductSort, wishLevel: WishLevelKey | null, query = "") {
  return infiniteQueryOptions({
    queryKey: productKeys.list(sort, wishLevel, query),
    queryFn: ({ pageParam }) => fetchProductPage({ sort, wishLevel, query, page: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) =>
      lastPage.length < PRODUCT_PAGE_SIZE ? undefined : pages.length,
  });
}

export function useProductList(
  sort: ProductSort,
  wishLevel: WishLevelKey | null,
  query = "",
  isEnabled = true,
) {
  const queryClient = useQueryClient();
  return useInfiniteQuery({
    ...productListOptions(sort, wishLevel, query),
    enabled: isEnabled,
    // 이전 검색 결과만 두고, 검색어 없는 ALL 목록은 두지 않는다(첫 검색 때 ALL 전체가 깜빡임).
    placeholderData: (previous, previousQuery) => {
      // 로그아웃하면 캐시를 비운다. 캐시에서 사라진 이전 계정의 목록은 남기지 않는다.
      const cached: unknown =
        previousQuery && queryClient.getQueryCache().get(previousQuery.queryHash);
      return query && previousQuery?.queryKey.at(-1) && cached === previousQuery
        ? previous
        : undefined;
    },
  });
}
