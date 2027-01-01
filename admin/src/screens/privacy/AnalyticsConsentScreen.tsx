import { useCallback, useEffect, useId, useRef, useState } from "react";

import {
  findAnalyticsConsentMember,
  shortId,
  withdrawAnalyticsConsent,
  type AnalyticsConsentItems,
  type AnalyticsConsentMember,
  type AnalyticsConsentStatus,
} from "../../api/moderation";
import appleLogo from "../../assets/provider-apple.svg";
import googleLogo from "../../assets/provider-google.svg";
import kakaoLogo from "../../assets/provider-kakao.png";
import { AdminBtn } from "../../components/AdminBtn";
import { AdminIcon } from "../../components/AdminIcon";
import { AdminSidebar } from "../../components/AdminSidebar";
import { AdminToast } from "../../components/AdminToast";
import { CheckOption } from "../../components/CheckOption";
import { AdminApiError, errorMessage } from "../../lib/supabase";

import "./analytics-consent.css";

const NO_ITEMS: AnalyticsConsentItems = { usage_analysis: false, overseas_transfer: false };
const TEMPORARY_ERROR = "일시적인 오류로 처리하지 못했습니다. 다시 시도해 주세요.";
const CONSENT_ITEMS = [
  {
    key: "usage_analysis",
    title: "서비스 이용 기록 분석 동의",
    description: "앱 이용 기록 분석을 중단합니다.",
  },
  {
    key: "overseas_transfer",
    title: "이용 기록의 국외 이전 동의",
    description: "이용 기록의 국외 이전(미국 Amplitude)을 중단합니다.",
  },
] as const;
const STATUS_LABELS: Record<AnalyticsConsentStatus, string> = {
  agreed: "동의 중",
  none: "미동의",
  withdrawn: "철회 완료",
};
const PROVIDERS: Record<string, { label: string; logo: string }> = {
  kakao: { label: "Kakao", logo: kakaoLogo },
  google: { label: "Google", logo: googleLogo },
  apple: { label: "Apple", logo: appleLogo },
};

export function AnalyticsConsentScreen({
  email: adminEmail,
  onLogout,
}: {
  email: string;
  onLogout: () => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [member, setMember] = useState<AnalyticsConsentMember | null>(null);
  const [items, setItems] = useState(NO_ITEMS);
  const [isSearching, setIsSearching] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState({
    id: 0,
    message: "",
    variant: "success" as "success" | "error",
    isVisible: false,
  });
  const dismissToast = useCallback(
    () => setToast((current) => ({ ...current, isVisible: false })),
    [],
  );
  const selected = CONSENT_ITEMS.filter((item) => items[item.key]);
  const canSubmit = member !== null && selected.length > 0;
  const provider = member?.provider ? PROVIDERS[member.provider] : undefined;

  function showToast(message: string, variant: "success" | "error") {
    setToast((current) => ({ id: current.id + 1, message, variant, isVisible: true }));
  }

  async function search() {
    setIsSearching(true);
    setError("");
    try {
      const found = await findAnalyticsConsentMember(query.trim());
      setMember(found);
      setItems(NO_ITEMS);
      if (!found) setError("일치하는 회원이 없습니다.");
    } catch (failure) {
      setMember(null);
      setItems(NO_ITEMS);
      setError(errorMessage(failure));
    } finally {
      setIsSearching(false);
    }
  }

  async function withdraw() {
    if (!member) return;
    setIsConfirmOpen(false);
    setIsSubmitting(true);
    setError("");
    try {
      setMember(await withdrawAnalyticsConsent(member.user_id, items));
      setItems(NO_ITEMS);
      showToast("동의 철회 완료 · 분석 데이터 삭제 요청 접수", "success");
    } catch (failure) {
      // 입력값 문제·없는 회원은 사유를, 그 밖의 실패는 시안의 일시 오류 안내를 보여 준다.
      setError(
        failure instanceof AdminApiError && failure.status >= 400 && failure.status < 500
          ? errorMessage(failure)
          : TEMPORARY_ERROR,
      );
      showToast("분석 동의 철회를 처리하지 못했습니다.", "error");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="report-screen analytics-consent-screen">
      <AdminSidebar
        email={adminEmail}
        activePage="analytics-consent"
        reportsHref="#/reports"
        onLogout={onLogout}
      />
      <div className="analytics-consent-page">
        <main className="report-main">
          <header className="report-page-header analytics-consent-header">
            <div>
              <h1>분석 동의 철회</h1>
              <p className="report-page-description">
                개인정보 처리방침에 따라 회원이 요청한 동의 항목의 철회를 처리합니다.
              </p>
            </div>
          </header>
          <div className="analytics-consent-columns">
            <form
              className="analytics-consent-card analytics-consent-search"
              noValidate
              role="search"
              onSubmit={(event) => {
                event.preventDefault();
                if (query.trim() && !isSearching && !isSubmitting) void search();
              }}
            >
              <label className="analytics-consent-title" htmlFor="analytics-consent-query">
                회원 검색
              </label>
              <div>
                <div className="analytics-consent-search-row">
                  <input
                    id="analytics-consent-query"
                    className={`analytics-consent-input ${error ? "analytics-consent-input--error" : ""}`}
                    type="search"
                    autoComplete="off"
                    maxLength={320}
                    placeholder="닉네임 또는 이메일로 검색해 주세요."
                    value={query}
                    disabled={isSubmitting}
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? "analytics-consent-error" : undefined}
                    onChange={(event) => {
                      setQuery(event.target.value);
                      setError("");
                    }}
                  />
                  <AdminBtn
                    type="submit"
                    variant={query.trim() && !isSubmitting ? "outline" : "disabled"}
                    aria-busy={isSearching}
                  >
                    검색
                  </AdminBtn>
                </div>
                {error && (
                  <p id="analytics-consent-error" className="analytics-consent-error" role="alert">
                    {error}
                  </p>
                )}
              </div>
            </form>
            <section className="analytics-consent-card analytics-consent-detail">
              {member && (
                <>
                  <div className="analytics-consent-section">
                    <h2 className="analytics-consent-title">회원 정보</h2>
                    <dl className="analytics-consent-member">
                      <div>
                        <dt>닉네임</dt>
                        <dd className="analytics-consent-nickname">
                          <strong>{member.nickname}</strong>
                          {provider && (
                            <>
                              <span
                                className={`analytics-consent-provider analytics-consent-provider--${member.provider}`}
                              >
                                <img src={provider.logo} alt="" />
                              </span>
                              <span className="analytics-consent-provider-label">
                                {provider.label}
                              </span>
                            </>
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt>회원 ID</dt>
                        <dd title={member.user_id}>{shortId(member.user_id)}</dd>
                      </div>
                      <div>
                        <dt>이메일</dt>
                        <dd className={member.email ? undefined : "analytics-consent-muted"}>
                          {/* Apple은 이메일을 가리고, 카카오는 이메일을 받지 않는다(BUG-203). */}
                          {member.email ??
                            `${member.provider === "kakao" ? "카카오" : "Apple"} 계정은 확인 불가`}
                        </dd>
                      </div>
                    </dl>
                  </div>
                  <hr className="analytics-consent-divider" />
                </>
              )}
              <fieldset className="analytics-consent-section analytics-consent-items">
                <legend className="analytics-consent-title">철회할 동의</legend>
                {CONSENT_ITEMS.map((item) => {
                  const status = member?.[item.key];
                  return (
                    <div key={item.key} className="analytics-consent-item">
                      <CheckOption
                        title={item.title}
                        description={item.description}
                        checked={items[item.key]}
                        disabled={status !== "agreed" || isSubmitting}
                        onChange={(event) =>
                          setItems({ ...items, [item.key]: event.target.checked })
                        }
                      />
                      {status && (
                        <span
                          className={`analytics-consent-badge ${status === "agreed" ? "analytics-consent-badge--agreed" : ""}`}
                        >
                          {STATUS_LABELS[status]}
                        </span>
                      )}
                    </div>
                  );
                })}
              </fieldset>
            </section>
          </div>
        </main>
        <footer className="analytics-consent-bar">
          <div className="analytics-consent-summary">
            <strong>변경 사항 {selected.length}건</strong>
            <span>
              {selected.length
                ? `분석 동의 ${selected.length}건 철회`
                : "철회할 항목을 선택해 주세요."}
            </span>
          </div>
          {isSubmitting ? (
            <AdminBtn variant="disabled" aria-busy="true">
              <span className="analytics-consent-loading">
                <AdminIcon asset="button-loading" size={20} />
              </span>
              처리 중
            </AdminBtn>
          ) : (
            <AdminBtn
              variant={canSubmit ? "primary" : "disabled"}
              onClick={() => setIsConfirmOpen(true)}
            >
              처리하기
            </AdminBtn>
          )}
        </footer>
      </div>
      <WithdrawConfirmDialog
        isOpen={isConfirmOpen}
        onCancel={() => setIsConfirmOpen(false)}
        onConfirm={() => void withdraw()}
      />
      <div className="admin-toast-position">
        <AdminToast
          key={toast.id}
          message={toast.message}
          variant={toast.variant}
          isVisible={toast.isVisible}
          onDismiss={dismissToast}
        />
      </div>
    </div>
  );
}

function WithdrawConfirmDialog({
  isOpen,
  onCancel,
  onConfirm,
}: {
  isOpen: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (isOpen && dialog && !dialog.open) dialog.showModal();
    if (!isOpen && dialog?.open) dialog.close();
  }, [isOpen]);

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
        <span className="logout-dialog__icon analytics-consent-danger">
          <AdminIcon asset="dialog-unlock" size={22} />
        </span>
        <h2 id={titleId}>선택한 동의를 철회하시겠습니까?</h2>
        <p id={descriptionId}>분석 데이터 삭제가 요청되며 되돌릴 수 없습니다.</p>
      </div>
      <div className="logout-dialog__actions">
        <AdminBtn variant="secondary" autoFocus onClick={onCancel}>
          취소할게요
        </AdminBtn>
        <AdminBtn variant="danger" onClick={onConfirm}>
          철회할게요
        </AdminBtn>
      </div>
    </dialog>
  );
}
