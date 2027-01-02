import { supabase } from "@/lib/supabase";
import type { ItemSaveValues, WishItem, WishLevelCounts, WishLevelKey } from "@/types/wish-item";

export type ProductSort = "latest" | "oldest";

// ISS-011 Feed·대량 목록은 20개 단위로 추가 Load한다.
export const PRODUCT_PAGE_SIZE = 20;

export const productKeys = {
  all: ["products"] as const,
  list: (sort: ProductSort, wishLevel: WishLevelKey | null, query = "") =>
    [...productKeys.all, "list", sort, wishLevel, query] as const,
  counts: (query = "") => [...productKeys.all, "counts", query] as const,
  detail: (id: string) => [...productKeys.all, "detail", id] as const,
  memo: (id: string, viewer: string | null) => [...productKeys.all, "memo", id, viewer] as const,
};

type ProductRow = {
  id: number;
  name: string;
  brand: string | null;
  price: number | null;
  image_url: string | null;
  url: string;
  image_checked_at: string | null;
  product_folders: { folders: { kind: "custom" | "owned" } | null }[];
};

/** ALL-004 상품명·브랜드에서 찾는다. 브랜드가 없는 상품은 브랜드 검색에서 빠진다. */
function searchFilter(query: string) {
  // PostgREST or 필터는 쉼표·괄호를 구분자로 쓰니 검색어에서 뺀다.
  const keyword = query.replace(/[,()]/g, " ").trim();
  return `name.ilike.%${keyword}%,brand.ilike.%${keyword}%`;
}

/** 이미지를 아직 읽어 보지 않은 CSV 상품이다. 링크로 저장한 상품은 저장할 때 이미 읽었다. */
export function needsImage(row: { image_url: string | null; image_checked_at: string | null }) {
  return row.image_url === null && row.image_checked_at === null;
}

function toWishItem(row: ProductRow): WishItem {
  return {
    id: String(row.id),
    name: row.name,
    brand: row.brand,
    price: row.price,
    thumbnailUrl: row.image_url,
    imageSourceUrl: needsImage(row) ? row.url : undefined,
    // 소장 여부는 컬럼이 아니라 나의 소장템 폴더에 담겼는지로 정한다(PDT-008).
    isOwned: row.product_folders.some((relation) => relation.folders?.kind === "owned"),
  };
}

/** ALL-001·002 저장일 순으로 한 페이지를 가져온다. 같은 시각이면 최신 순·오래된 순 모두 id 내림차순. */
export async function fetchProductPage({
  sort,
  wishLevel,
  query = "",
  page,
}: {
  sort: ProductSort;
  wishLevel: WishLevelKey | null;
  query?: string;
  page: number;
}): Promise<WishItem[]> {
  let request = supabase
    .from("products")
    .select(
      "id, name, brand, price, image_url, url, image_checked_at, product_folders(folders(kind))",
    );
  // 소장 상품은 위시레벨이 null이라 레벨 필터에서 자연히 빠진다(ALL-008).
  if (wishLevel) request = request.eq("wish_level", wishLevel);
  if (query) request = request.or(searchFilter(query));
  const from = page * PRODUCT_PAGE_SIZE;
  const { data, error } = await request
    .order("saved_at", { ascending: sort === "oldest" })
    .order("id", { ascending: false })
    .range(from, from + PRODUCT_PAGE_SIZE - 1);
  if (error) throw error;
  return (data as ProductRow[]).map(toWishItem);
}

async function countProducts(query: string, wishLevel?: WishLevelKey) {
  let request = supabase.from("products").select("id", { count: "exact", head: true });
  if (wishLevel) request = request.eq("wish_level", wishLevel);
  if (query) request = request.or(searchFilter(query));
  const { count, error } = await request;
  if (error) throw error;
  return count ?? 0;
}

export async function fetchProductCounts(
  query = "",
): Promise<{ total: number; levels: WishLevelCounts }> {
  const [total, high, medium, low] = await Promise.all([
    countProducts(query),
    countProducts(query, "high"),
    countProducts(query, "medium"),
    countProducts(query, "low"),
  ]);
  return { total, levels: { high, medium, low } };
}

/** 서버는 한 번에 100개(MAX_BULK_ITEMS)까지만 받는다. */
export async function deleteProducts(ids: readonly string[]) {
  const { error, status } = await supabase.rpc("delete_products", {
    target_product_ids: ids.map(Number),
  });
  if (error) {
    if (status === 0) throw new Error("network_offline", { cause: error });
    throw error;
  }
}

export async function fetchExistingProductIds(ids: readonly string[]) {
  const existingIds = new Set<string>();
  // 삭제된 선택 항목을 찾을 때 현재 목록의 필터나 페이지 범위에 의존하지 않는다.
  const batchSize = 100;
  for (let offset = 0; offset < ids.length; offset += batchSize) {
    const { data, error } = await supabase
      .from("products")
      .select("id")
      .in("id", ids.slice(offset, offset + batchSize).map(Number));
    if (error) throw error;
    for (const { id } of data) existingIds.add(String(id));
  }
  return existingIds;
}

/** ISS-146 저장 출처. 출처 컬럼 추가 전 상품과 이전 버전 앱이 저장한 상품은 unknown이다. */
export type ProductSource = "direct" | "share" | "community" | "import";

/** needsImage는 이미지를 아직 읽지 않은 CSV 상품이다. 상세 화면을 열면 이미지를 읽는다. */
export type ProductDetail = {
  values: ItemSaveValues;
  isOwned: boolean;
  needsImage: boolean;
  source: ProductSource | "unknown";
};

export async function fetchProductMemo(id: string): Promise<string | null> {
  const { data, error } = await supabase.rpc("get_product_memo", {
    target_product_id: Number(id),
  });
  if (error) throw error;
  return data;
}

export async function saveProductMemo(id: string, body: string): Promise<string> {
  const { data, error } = await supabase.rpc("set_product_memo", {
    target_product_id: Number(id),
    memo_body: body,
  });
  if (error) throw error;
  return data;
}

export async function deleteProductMemo(id: string) {
  const { error } = await supabase.rpc("delete_product_memo", { target_product_id: Number(id) });
  if (error) throw error;
  return null;
}

export async function fetchProduct(id: string): Promise<ProductDetail> {
  const { data, error, status } = await supabase
    .from("products")
    .select(
      "name, brand, price, url, image_url, image_checked_at, wish_level, restriction_labels, source, product_folders(folders(kind))",
    )
    .eq("id", Number(id))
    .single();
  if (error) {
    // 상세는 오프라인일 때만 보이던 화면을 유지한다. 삭제·권한 오류는 오류 화면으로 바꾼다.
    if (status === 0) throw new Error("network_offline", { cause: error });
    throw error;
  }
  const row = data as Omit<ProductRow, "id"> & {
    wish_level: WishLevelKey | null;
    restriction_labels: string[];
    source: ProductSource | null;
  };
  return {
    source: row.source ?? "unknown",
    isOwned: row.product_folders.some((relation) => relation.folders?.kind === "owned"),
    needsImage: needsImage(row),
    values: {
      ...(row.restriction_labels?.length ? { restrictionLabels: row.restriction_labels } : {}),
      name: row.name,
      brand: row.brand ?? "",
      price: row.price === null ? "" : String(row.price),
      sourceUrl: row.url,
      thumbnailUrl: row.image_url,
      wishLevel: row.wish_level,
    },
  };
}

// 빈 가격은 null(가격 정보 없음), 직접 입력한 0은 0으로 저장한다(SAVE-005).
function toPrice(price: string) {
  const digits = price.replace(/\D/g, "");
  return digits === "" ? null : Number(digits);
}

/** SAVE-012·013 같은 링크가 이미 있으면 저장하지 않고 기존 상품 id를 돌려받는다. */
export async function saveProduct(
  values: ItemSaveValues,
  folderIds: readonly string[] = [],
  source?: ProductSource,
) {
  const price = toPrice(values.price);
  const { data, error, status } = await supabase.rpc("save_product", {
    product_url: values.sourceUrl,
    product_name: values.name,
    product_brand: values.brand,
    ...(price !== null && { product_price: price }),
    ...(values.thumbnailUrl && { product_image_url: values.thumbnailUrl }),
    ...(values.wishLevel && { product_wish_level: values.wishLevel }),
    folder_ids: folderIds.map(Number),
    ...(values.restrictionLabels?.length && {
      product_restriction_labels: values.restrictionLabels,
    }),
    ...(source && { product_source: source }),
  });
  if (error) {
    // SDK는 응답을 못 받은 fetch 실패를 status 0으로 반환한다. 기기별 오류 문구에 의존하지 않는다.
    if (status === 0) throw new Error("network_offline", { cause: error });
    throw error;
  }
  return { productId: String(data[0].product_id), isDuplicate: data[0].is_duplicate };
}

/** SAVE-012 폴더를 고르기 전에 같은 링크가 이미 있는지 본다. 저장할 때 save_product가 한 번 더 막는다. */
export async function findProductIdByUrl(url: string) {
  const { data, error } = await supabase.from("products").select("id").eq("url", url).maybeSingle();
  if (error) throw error;
  return data ? String(data.id) : null;
}

export type ProductPatch = Partial<Pick<ItemSaveValues, "name" | "brand" | "price" | "wishLevel">>;

/** PDT-005·006 링크와 대표 이미지는 고칠 수 없어 넘기지 않는다. 넘긴 값만 바꾼다. */
export async function updateProduct(id: string, patch: ProductPatch) {
  const { error } = await supabase
    .from("products")
    .update({
      ...(patch.name !== undefined && { name: patch.name }),
      // 빈 브랜드는 null로 저장한다(브랜드 줄을 숨긴다).
      ...(patch.brand !== undefined && { brand: patch.brand.trim() || null }),
      ...(patch.price !== undefined && {
        price: toPrice(patch.price),
      }),
      ...(patch.wishLevel !== undefined && { wish_level: patch.wishLevel }),
    })
    .eq("id", Number(id));
  if (error) throw error;
}

/** CSV 상품 이미지를 한 번만 채운다. 못 읽었으면 null을 넘겨 다시 열지 않게 한다. 저장된 주소를 돌려받는다. */
export async function fillProductImage(id: string, imageUrl: string | null) {
  const { data, error } = await supabase.rpc("fill_product_image", {
    target_product_id: Number(id),
    ...(imageUrl && { product_image_url: imageUrl }),
  });
  if (error) throw error;
  return data as string | null;
}
