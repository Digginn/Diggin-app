import { useEffect, useId, useRef, useState } from "react";

import { AdminBtn } from "./AdminBtn";
import { AdminIcon } from "./AdminIcon";

export function HoldConfirmDialog<T extends { is_held: boolean }>({
  target,
  recordType,
  onCancel,
  onConfirm,
}: {
  recordType: "제재" | "신고";
  target: T | null;
  onCancel: () => void;
  onConfirm: (row: T) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  // 닫히는 동안에도 문구가 바뀌지 않게 마지막 대상을 유지한다.
  const [shown, setShown] = useState(target);
  if (target && target !== shown) setShown(target);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (target && dialog && !dialog.open) dialog.showModal();
    if (!target && dialog?.open) dialog.close();
  }, [target]);

  const isRelease = Boolean(shown?.is_held);
  return (
    <dialog
      ref={dialogRef}
      className="logout-dialog"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <div className="logout-dialog__head">
        <span className="logout-dialog__icon">
          <AdminIcon asset="dialog-shield" size={22} />
        </span>
        <h2 id={titleId}>
          {isRelease
            ? "보관 유지를 해제하시겠습니까?"
            : `이 ${recordType} 기록을 보관 유지하시겠습니까?`}
        </h2>
        <p id={descriptionId}>
          {isRelease
            ? "보관 기간이 만료되면 기록이 자동으로 삭제됩니다."
            : "보관 기간이 만료되어도 기록이 자동으로 삭제되지 않습니다."}
          {isRelease && recordType === "신고" && " 개별로 보관한 신고는 계속 보관됩니다."}
        </p>
      </div>
      <div className="logout-dialog__actions">
        <AdminBtn variant="secondary" autoFocus onClick={onCancel}>
          취소할게요
        </AdminBtn>
        <AdminBtn
          variant={isRelease ? "danger" : "primary"}
          onClick={() => target && onConfirm(target)}
        >
          {isRelease ? "해제할게요" : "보관을 유지할게요"}
        </AdminBtn>
      </div>
    </dialog>
  );
}
