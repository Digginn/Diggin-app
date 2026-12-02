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

// FLD-013·014 문구는 Figma 초안 기준이며 MSG ID는 아직 없다.
export const moveItemsSuccessMessage = (count: number, folderName: string) =>
  `${count}개 아이템을 ${folderName}${directionParticle(folderName)} 옮겼습니다.`;
export const moveItemsErrorMessage = (count: number) =>
  `${count}개 아이템을 옮기지 못했습니다. 다시 시도해 주세요.`;
export const removeItemsSuccessMessage = (count: number) =>
  `${count}개 아이템을 폴더에서 삭제했습니다.`;

/** 받침이 없거나 ㄹ 받침이면 '로', 그 밖의 받침은 '으로'. 한글로 끝나지 않으면 '(으)로'. */
function directionParticle(word: string) {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (code < 0 || code > 11171) return "(으)로";
  const final = code % 28;
  return final === 0 || final === 8 ? "로" : "으로";
}
