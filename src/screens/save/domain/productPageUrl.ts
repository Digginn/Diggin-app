/**
 * SAVE-007·ISS-138 앱에서 정보를 읽을 수 없는 링크. 페이지를 열지 않고 바로 직접 입력으로 보낸다.
 * 네이버 가격비교는 비로그인 접속을 로그인 페이지로 보내거나 막는다. 다른 쇼핑몰은 실패 사례가 확인되면 더한다.
 */
export const isUnreadableProductUrl = (url: string) =>
  /^https:\/\/search\.shopping\.naver\.com\/catalog\//i.test(url);

/** PC 주소 진입 시 오류가 나는 상품도 모바일 상세에서는 읽을 수 있다. 상품 경로만 바꾼다. */
export const toMobileSmartStoreUrl = (url: string) =>
  url.replace(
    /^https:\/\/smartstore\.naver\.com(?=\/[^/?#]+\/products\/\d+(?:[/?#]|$))/i,
    "https://m.smartstore.naver.com",
  );
