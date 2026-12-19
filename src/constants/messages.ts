import type { PostTab } from "@/types/post";

// 키는 시안 MSG 프레임 이름을 그대로 씀
export const TOAST_MESSAGES = {
  LINK_HTTPS_REQUIRED: "https로 시작하는 아이템 링크를 입력해 주세요.",
  SAVE_003: "공유한 내용에서 아이템 링크를 찾지 못했습니다.",
  SAVE_004: "아이템 링크를 확인하고 다시 시도해 주세요.",
  SAVE_005: "다른 아이템 링크를 입력해 주세요.",
  SAVE_006: "아이템명을 입력해 주세요.",
  SAVE_011: "아이템을 저장했습니다.",
  SAVE_012: "아이템을 저장하지 못했습니다. 다시 시도해 주세요.",
  SAVE_013: "네트워크 연결을 확인하고 다시 시도해 주세요.",
  ALL_004: "아이템 정보를 수정했습니다.",
  ALL_005: "아이템 정보를 수정하지 못했습니다. 다시 시도해 주세요.",
  ALL_007: "아이템이 삭제되었습니다.",
  ALL_008: "아이템을 삭제하지 못했습니다. 다시 시도해 주세요.",
  PDT_012: "메모를 저장했습니다.",
  PDT_013: "메모를 저장하지 못했습니다. 다시 시도해 주세요.",
  PDT_014: "메모를 삭제했습니다.",
  PDT_015: "메모를 삭제하지 못했습니다. 다시 시도해 주세요.",
  PDT_017: "아이템을 나의 소장템에 추가했습니다.",
  PDT_018: "아이템을 나의 소장템에서 제외했습니다.",
  EXT_001: "외부 페이지를 열지 못했습니다.",
  SYS_001: "연결 상태를 확인한 후 다시 시도해 주세요.",
  SYS_002: "요청을 처리하지 못했습니다. 다시 시도해 주세요.",
  NOTI_004: "삭제되었거나 더 이상 볼 수 없는 콘텐츠입니다.",
  VOTE_007: "삭제되었거나 더 이상 볼 수 없는 투표입니다.",
  MY_014: "(선택) 서비스 이용 기록 분석에 동의했습니다.",
  MY_015: "(선택) 이용 기록의 국외 이전에 동의했습니다.",
  // 번호가 아직 없어 내용으로 이름 붙임
  SHARE_UNSUPPORTED: "이 앱에서는 공유할 수 없습니다.",
  // MSG-ALL-004·005. 번호가 기존 키와 겹쳐 내용으로 이름 붙임
  SELECT_DELETED: "삭제되었습니다.",
  SELECT_DELETE_FAILED: "삭제에 실패했습니다. 다시 시도해 주세요.",
  SELECT_ITEMS_UNAVAILABLE: "선택한 아이템 중 삭제되었거나 볼 수 없는 아이템이 있습니다.",
  // ISS-153 선택 상한(ALL·폴더 상세 공통). MSG ID 미정, 문구는 Figma "최대 N개까지 선택할 수 있습니다." 형식
  SELECT_LIMIT: "최대 100개까지 선택할 수 있습니다.",
  FILE_INVALID:
    "파일 형식이 올바르지 않아 아이템 정보를 불러오지 못했습니다. 파일을 확인한 뒤 다시 시도해 주세요.",
} as const;

export const DIGGLE_TOAST_MESSAGES = {
  VOTE_009: "투표를 등록했어요. 24시간 뒤 결과를 알려드려요.",
  VOTE_002: "내가 만든 투표에는 참여할 수 없습니다.",
  LIKE_002: "내 글에는 좋아요를 누를 수 없습니다.",
  DIGGLE_009: "게시글이 삭제되었습니다.",
  COMMENT_004: "댓글을 수정하지 못했습니다. 다시 시도해 주세요.",
  REPORT_004: "사용자를 차단했습니다.",
} as const;

export type ToastMessageKey = keyof typeof TOAST_MESSAGES;

// 폴더를 하나만 고르면 추가했다고, 여러 개면 설정이 끝났다고 알린다.
export const selectFolderSavedMessage = (count: number) =>
  count <= 1 ? "아이템을 폴더에 추가했습니다." : "폴더 설정이 완료되었습니다.";

// MSG-ALL-009 선택 모드에서 폴더에 담기 실패.
export const selectFolderFailedMessage = (count: number) =>
  `${count}개 아이템을 담지 못했습니다. 다시 시도해 주세요.`;

export const STATE_MESSAGES = {
  allEmpty: "아직 저장된 아이템이 없습니다.\n첫 위시 아이템의 링크를 복사해 보세요.",
  searchEmpty: "검색 결과가 없습니다.\n다른 검색어로 다시 찾아보세요.",
  loadFailed: "아이템을 불러오지 못했습니다.\n잠시 후 다시 시도해 주세요.",
  // MSG-ALL-007 Figma ALL-01_최초 조회 실패 문구(ISS-130, REQ-029)
  allLoadFailed: "아이템을 불러오지 못했습니다.\n잠시 후 다시 시도해 주세요.",
} as const;

export const DIGGLE_EMPTY_MESSAGES: Record<PostTab, string> = {
  all: "아직 게시글이 없습니다.\n첫 게시글을 올려 의견을 나눠 보세요.",
  vote: "아직 게시된 투표가 없습니다.\n첫 투표를 올려 의견을 받아 보세요.",
};
