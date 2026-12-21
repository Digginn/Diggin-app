import { useState } from "react";

import { AdminBtn } from "../../../components/AdminBtn";
import { HoldConfirmDialog } from "../../../components/HoldConfirmDialog";

export function ReportRetentionCard({
  heldCount,
  groupHeldCount,
  reportCount,
  disabled = false,
  pending = false,
  onChange,
}: {
  heldCount?: number;
  groupHeldCount?: number;
  reportCount: number;
  disabled?: boolean;
  pending?: boolean;
  onChange: (held: boolean) => void;
}) {
  const [target, setTarget] = useState<{ is_held: boolean } | null>(null);
  const available = typeof heldCount === "number" && typeof groupHeldCount === "number";
  const canHold = available && groupHeldCount < reportCount;
  const canRelease = available && groupHeldCount > 0;
  const status = !available
    ? "확인 불가"
    : heldCount === 0
      ? "삭제 예정"
      : heldCount === reportCount
        ? "보관 유지"
        : "일부 보관 중";
  return (
    <section className="detail-card detail-retention" aria-label="기록 보관">
      <div>
        <h2>기록 보관</h2>
        <p>이의제기·분쟁 중인 기록은 보관 기간이 만료되어도 삭제되지 않도록 유지합니다.</p>
      </div>
      <div className="detail-retention__state">
        현재 상태
        <span className={`operations-chip operations-chip--${heldCount ? "held" : "neutral"}`}>
          {status}
        </span>
      </div>
      {(canHold || !available) && (
        <AdminBtn
          variant={pending ? "disabled" : "outline"}
          disabled={!canHold || disabled || pending}
          aria-busy={pending}
          onClick={() => setTarget({ is_held: false })}
        >
          {pending ? "처리 중" : "보관 유지하기"}
        </AdminBtn>
      )}
      {canRelease && (
        <AdminBtn
          variant={pending ? "disabled" : "outline"}
          disabled={disabled || pending}
          aria-busy={pending}
          onClick={() => setTarget({ is_held: true })}
        >
          {pending ? "처리 중" : "유지 해제하기"}
        </AdminBtn>
      )}
      <HoldConfirmDialog
        recordType="신고"
        target={target}
        onCancel={() => setTarget(null)}
        onConfirm={(row) => {
          setTarget(null);
          if (!disabled && !pending && (row.is_held ? canRelease : canHold)) onChange(!row.is_held);
        }}
      />
    </section>
  );
}
