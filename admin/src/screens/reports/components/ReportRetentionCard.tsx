import { useState } from "react";

import { AdminBtn } from "../../../components/AdminBtn";
import { HoldConfirmDialog } from "../../../components/HoldConfirmDialog";

export function ReportRetentionCard({
  isHeld,
  disabled = false,
  pending = false,
  onChange,
}: {
  isHeld: boolean | undefined;
  disabled?: boolean;
  pending?: boolean;
  onChange: (held: boolean) => void;
}) {
  const [target, setTarget] = useState<{ is_held: boolean } | null>(null);
  const available = typeof isHeld === "boolean";
  return (
    <section className="detail-card detail-retention" aria-label="기록 보관">
      <div>
        <h2>기록 보관</h2>
        <p>이의제기·분쟁 중인 기록은 보관 기간이 만료되어도 삭제되지 않도록 유지합니다.</p>
      </div>
      <div className="detail-retention__state">
        현재 상태
        <span className={`operations-chip operations-chip--${isHeld ? "held" : "neutral"}`}>
          {available ? (isHeld ? "보관 유지" : "삭제 예정") : "확인 불가"}
        </span>
      </div>
      <AdminBtn
        variant={pending ? "disabled" : "outline"}
        disabled={!available || disabled || pending}
        aria-busy={pending}
        onClick={() => available && setTarget({ is_held: isHeld })}
      >
        {pending ? "처리 중" : isHeld ? "유지 해제하기" : "보관 유지하기"}
      </AdminBtn>
      <HoldConfirmDialog
        recordType="신고"
        target={target}
        onCancel={() => setTarget(null)}
        onConfirm={(row) => {
          setTarget(null);
          if (!disabled && !pending && row.is_held === isHeld) onChange(!row.is_held);
        }}
      />
    </section>
  );
}
