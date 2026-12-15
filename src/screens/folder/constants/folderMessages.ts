export const FOLDER_MESSAGES = {
  createSuccess: "폴더가 생성되었습니다.",
  renameSuccess: "폴더 이름이 변경되었습니다.",
  deleteSuccess: "폴더가 삭제되었습니다.",
  createError: "폴더를 생성하지 못했습니다. 다시 시도해 주세요.",
  createLimit: "폴더는 최대 50개까지 만들 수 있습니다.",
  // MSG-FOLDER-009
  duplicateName: "이미 사용 중인 폴더 이름입니다.",
  renameError: "폴더 이름을 변경하지 못했습니다. 다시 시도해 주세요.",
  deleteError: "폴더를 삭제하지 못했습니다. 다시 시도해 주세요.",
} as const;

// FLD-014 MSG-FOLDER-013·014
export const removeItemsSuccessMessage = (count: number) =>
  `${count}개 아이템을 이 폴더에서 삭제했습니다.`;
export const DELETE_ITEMS_EVERYWHERE_SUCCESS = "아이템을 모든 폴더와 ALL 탭에서 삭제했습니다.";
