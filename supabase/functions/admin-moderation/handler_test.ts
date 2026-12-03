import { createAdminHandler } from "./handler.ts";

Deno.test("공지 작성은 큰 한글 본문과 노출 설정을 보존하고 운영자는 인증에서만 가져온다", async () => {
  let called = false;
  const content = "가".repeat(8000);
  const handler = createAdminHandler({
    authenticate: () => Promise.resolve(actor),
    updateAuth: () => Promise.resolve(),
    rpc: (name, args) => {
      assert(name === "admin_notice");
      assert(args.actor === actor.userId && args.actor_session === actor.sessionId);
      assert(args.operation === "create" && args.request_id === requestId);
      const payload = args.payload as Record<string, unknown>;
      assert(
        payload.body === content && payload.inbox_only === true &&
          payload.comments_closed === false,
      );
      called = true;
      return Promise.resolve({ id: "42" });
    },
  });
  const payload = {
    title: "공지",
    body: content,
    inbox_body: "",
    inbox_only: true,
    comments_closed: false,
  };
  assert(
    (await handler(
      request({ action: "notice", operation: "create", request_id: requestId, payload }),
    )).status === 200,
  );
  assert(called);
  called = false;
  assert(
    (await handler(
      request({
        action: "notice",
        operation: "create",
        request_id: requestId,
        payload,
        actor: userId,
      }),
    )).status === 400,
  );
  assert(!called);
});

Deno.test("공지 조회는 쓰기 UUID 없이 조회하고 수정 충돌은 409를 유지한다", async () => {
  const handler = createAdminHandler({
    authenticate: () => Promise.resolve(actor),
    updateAuth: () => Promise.resolve(),
    rpc: (_name, args) => {
      if (args.operation === "list") {
        assert(args.request_id === null);
        return Promise.resolve({ rows: [], total: 0 });
      }
      return Promise.reject(new Error("notice_revision_conflict"));
    },
  });
  assert(
    (await handler(request({ action: "notice", operation: "list", payload: { page: 1 } })))
      .status === 200,
  );
  assert(
    (await handler(
      request({
        action: "notice",
        operation: "update",
        notice_id: "42",
        request_id: requestId,
        payload: {},
      }),
    )).status === 409,
  );
});

function assert(value: unknown) {
  if (!value) throw new Error("assertion_failed");
}
const actor = {
  userId: "11400000-0000-0000-0000-000000000001",
  sessionId: "11400000-0000-0000-0001-000000000001",
};
const requestId = "11400000-0000-0000-0002-000000000001";
const userId = "11400000-0000-0000-0000-000000000002";

Deno.test("관리자 웹 조회·그룹 상태 변경은 검증한 actor/session과 필터를 전달", async () => {
  const calls: string[] = [];
  const handler = createAdminHandler({
    authenticate: () => Promise.resolve(actor),
    updateAuth: () => Promise.resolve(),
    rpc: (name, args) => {
      assert(args.actor === actor.userId && args.actor_session === actor.sessionId);
      calls.push(name);
      if (name === "admin_console") {
        assert(
          args.page_number === 2 && args.search_query === "검색" && args.type_filter === "comment",
        );
      }
      return Promise.resolve({});
    },
  });
  assert(
    (await handler(
      request({ action: "console", resource: "reports", page: 2, query: "검색", type: "comment" }),
    )).status === 200,
  );
  assert(
    (await handler(
      request({
        action: "report_group_status",
        report_id: "9223372036854775807",
        request_id: requestId,
        status: "reviewing",
        reason_category: "other",
        reason: "확인",
      }),
    )).status === 200,
  );
  for (const page of [0, -1, 1.5, "2", 100001]) {
    assert(
      (await handler(request({ action: "console", resource: "members", page }))).status === 400,
    );
  }
  assert(calls.join(",") === "admin_console,admin_report_group_status");
});
const body = {
  action: "sanction",
  request_id: requestId,
  user_id: userId,
  sanction: "suspended",
  reason_category: "abuse",
  reason: "운영정책 위반 확인",
};
function request(payload: unknown, token = "valid") {
  return new Request("http://localhost/admin-moderation", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(payload),
  });
}

Deno.test("인증 없음·위조된 인증은 RPC 호출 없이 거부", async () => {
  let calls = 0;
  const handler = createAdminHandler({
    authenticate: () => Promise.reject(new Error("bad_token")),
    rpc: () => {
      calls++;
      return Promise.resolve(null);
    },
    updateAuth: () => Promise.resolve(),
  });
  assert((await handler(request(body, ""))).status === 401);
  assert((await handler(request(body))).status === 401);
  assert(calls === 0);
});
Deno.test("일반 사용자와 비활성 관리자는 DB 권한 검사를 통과할 수 없음", async () => {
  const handler = createAdminHandler({
    authenticate: () => Promise.resolve(actor),
    rpc: () => Promise.reject(new Error("admin_required")),
    updateAuth: () => Promise.reject(new Error("should_not_run")),
  });
  assert((await handler(request({ action: "list_reports" }))).status === 403);
});
Deno.test("본문의 관리자 사칭과 부정확한 bigint ID는 거부", async () => {
  let calls = 0;
  const handler = createAdminHandler({
    authenticate: () => Promise.resolve(actor),
    rpc: () => {
      calls++;
      return Promise.resolve(null);
    },
    updateAuth: () => Promise.resolve(),
  });
  assert((await handler(request({ ...body, actor: userId }))).status === 400);
  assert(
    (await handler(request({ action: "report_detail", report_id: 9007199254740992 }))).status ===
      400,
  );
  assert(calls === 0);
});
Deno.test("서비스 요청의 actor/session은 인증에서 가져오고 큰 ID는 문자열 보존", async () => {
  const handler = createAdminHandler({
    authenticate: () => Promise.resolve(actor),
    rpc: (_name, args) => {
      assert(args.actor === actor.userId && args.actor_session === actor.sessionId);
      assert(args.report === "9223372036854775807");
      return Promise.resolve({});
    },
    updateAuth: () => Promise.resolve(),
  });
  assert(
    (await handler(request({ action: "report_detail", report_id: "9223372036854775807" })))
      .status === 200,
  );
});
Deno.test("Auth 실패 시 미적용 요청만 종료하고 성공을 가장하지 않음", async () => {
  const calls: string[] = [];
  const handler = createAdminHandler({
    authenticate: () => Promise.resolve(actor),
    rpc: (name, args) => {
      calls.push(name);
      if (name === "admin_prepare_sanction") {
        return Promise.resolve({ state: "pending", user_id: userId, action: "suspended" });
      }
      assert(args.mark_failed === true);
      return Promise.resolve({ state: "failed" });
    },
    updateAuth: () => Promise.reject(new Error("auth_unavailable")),
  });
  const response = await handler(request(body));
  assert(
    response.status === 503 && calls.join(",") === "admin_prepare_sanction,admin_sanction_request",
  );
});
Deno.test("Auth 응답이 유실돼도 DB가 확정한 결과는 성공으로 복구", async () => {
  const handler = createAdminHandler({
    authenticate: () => Promise.resolve(actor),
    rpc: (name) =>
      Promise.resolve(
        name === "admin_prepare_sanction"
          ? { state: "pending", user_id: userId, action: "suspended" }
          : { state: "applied", action_id: "71" },
      ),
    updateAuth: () => Promise.reject(new Error("response_lost")),
  });
  const response = await handler(request(body));
  assert(response.status === 200 && (await response.json()).action_id === "71");
});
Deno.test("이미 완료한 요청을 재시도하면 Auth ban과 감사 이력을 중복 실행하지 않음", async () => {
  let authCalls = 0;
  const handler = createAdminHandler({
    authenticate: () => Promise.resolve(actor),
    rpc: () => Promise.resolve({ state: "applied", action_id: "71" }),
    updateAuth: () => {
      authCalls++;
      return Promise.resolve();
    },
  });
  assert((await handler(request(body))).status === 200 && authCalls === 0);
});
Deno.test("제재 종류별 Auth 인자와 서버 확정 결과를 확인", async () => {
  for (const sanction of ["warning", "community_restricted", "suspended", "release"]) {
    const handler = createAdminHandler({
      authenticate: () => Promise.resolve(actor),
      rpc: (name) =>
        Promise.resolve(
          name === "admin_prepare_sanction"
            ? { state: "pending", user_id: userId, action: sanction }
            : { state: "applied" },
        ),
      updateAuth: (user, attributes) => {
        assert(user === userId);
        assert(
          (attributes.app_metadata as Record<string, unknown>).moderation_request_id === requestId,
        );
        assert(
          attributes.ban_duration ===
            (sanction === "suspended" ? "876000h" : sanction === "release" ? "none" : undefined),
        );
        return Promise.resolve();
      },
    });
    assert((await handler(request({ ...body, sanction }))).status === 200);
  }
});

Deno.test("Content-Length가 없는 16KiB 초과 요청은 RPC 없이 거부", async () => {
  let calls = 0;
  const handler = createAdminHandler({
    authenticate: () => Promise.resolve(actor),
    rpc: () => {
      calls++;
      return Promise.resolve(null);
    },
    updateAuth: () => Promise.resolve(),
  });
  assert((await handler(request({ ...body, reason: "a".repeat(16384) }))).status === 413);
  assert(calls === 0);
});

Deno.test("보관 유지 표시는 대상과 true/false만 받아 인증한 운영자로 저장", async () => {
  const calls: [string, Record<string, unknown>][] = [];
  const handler = createAdminHandler({
    authenticate: () => Promise.resolve(actor),
    rpc: (name, args) => {
      calls.push([name, args]);
      return Promise.resolve(true);
    },
    updateAuth: () => Promise.resolve(),
  });
  const ok = await handler(
    request({ action: "retention_hold", target_type: "sanction", target_id: "7", held: true }),
  );
  assert(ok.status === 200 && (await ok.json()).held === true);
  assert(calls[0][0] === "admin_set_retention_hold");
  assert(calls[0][1].hold_id === "7" && calls[0][1].is_held === true);
  assert(calls[0][1].actor === actor.userId && calls[0][1].actor_session === actor.sessionId);
  const bad = await handler(
    request({ action: "retention_hold", target_type: "sanction", target_id: "7", held: "yes" }),
  );
  assert(bad.status === 400 && calls.length === 1);
});

Deno.test("이용 기록 분석 동의 철회는 검증한 운영자와 이메일만 넘기고 중복 이메일은 409", async () => {
  const calls: [string, Record<string, unknown>][] = [];
  const handler = createAdminHandler({
    authenticate: () => Promise.resolve(actor),
    rpc: (name, args) => {
      calls.push([name, args]);
      return args.target_email === "same@test.invalid"
        ? Promise.reject(new Error("user_email_conflict"))
        : Promise.resolve({ user_id: userId, usage_analysis: false, overseas_transfer: false });
    },
    updateAuth: () => Promise.reject(new Error("should_not_run")),
  });
  const ok = await handler(
    request({ action: "withdraw_analytics_consent", email: " user@test.invalid " }),
  );
  assert(ok.status === 200);
  assert(
    JSON.stringify(calls[0]) === JSON.stringify([
      "admin_withdraw_analytics_consent",
      { target_email: "user@test.invalid", actor: actor.userId, actor_session: actor.sessionId },
    ]),
  );
  const conflict = await handler(
    request({ action: "withdraw_analytics_consent", email: "same@test.invalid" }),
  );
  assert(conflict.status === 409);
  assert((await handler(request({ action: "withdraw_analytics_consent" }))).status === 400);
  const selected = await handler(
    request({
      action: "withdraw_analytics_consent",
      email: "user@test.invalid",
      usage_analysis: false,
      overseas_transfer: true,
    }),
  );
  assert(selected.status === 200);
  assert(
    JSON.stringify(calls.at(-1)) === JSON.stringify([
      "admin_withdraw_analytics_consent",
      {
        target_email: "user@test.invalid",
        withdraw_usage_analysis: false,
        withdraw_overseas_transfer: true,
        actor: actor.userId,
        actor_session: actor.sessionId,
      },
    ]),
  );
  const partial = await handler(
    request({
      action: "withdraw_analytics_consent",
      email: "user@test.invalid",
      usage_analysis: true,
    }),
  );
  assert(partial.status === 400);
});

Deno.test("분석 동의 철회 화면은 검색어로 회원을 찾고 회원 ID와 고른 항목으로 철회한다", async () => {
  const calls: [string, Record<string, unknown>][] = [];
  const handler = createAdminHandler({
    authenticate: () => Promise.resolve(actor),
    rpc: (name, args) => {
      calls.push([name, args]);
      return Promise.resolve(null);
    },
    updateAuth: () => Promise.reject(new Error("should_not_run")),
  });
  const found = await handler(
    request({ action: "find_analytics_consent_member", query: " 새침한디기37 " }),
  );
  assert(found.status === 200 && (await found.json()) === null);
  assert(
    JSON.stringify(calls[0]) === JSON.stringify([
      "admin_find_analytics_consent_member",
      { search_query: "새침한디기37", actor: actor.userId, actor_session: actor.sessionId },
    ]),
  );
  for (const query of [undefined, "  ", "a".repeat(321)]) {
    const bad = await handler(request({ action: "find_analytics_consent_member", query }));
    assert(bad.status === 400);
  }
  const withdrawn = await handler(
    request({
      action: "withdraw_analytics_consent",
      user_id: userId,
      usage_analysis: true,
      overseas_transfer: false,
    }),
  );
  assert(withdrawn.status === 200);
  assert(
    JSON.stringify(calls.at(-1)) === JSON.stringify([
      "admin_withdraw_analytics_consent_member",
      {
        target_user: userId,
        withdraw_usage_analysis: true,
        withdraw_overseas_transfer: false,
        actor: actor.userId,
        actor_session: actor.sessionId,
      },
    ]),
  );
  const count = calls.length;
  for (
    const body of [
      { user_id: userId },
      { user_id: "not-a-uuid", usage_analysis: true, overseas_transfer: false },
    ]
  ) {
    const bad = await handler(request({ action: "withdraw_analytics_consent", ...body }));
    assert(bad.status === 400);
  }
  assert(calls.length === count);
});
