/* global __dirname */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const workflow = readFileSync(
  path.join(__dirname, "../.github/workflows/deploy-production-db.yml"),
  "utf8",
);
const script = workflow
  .match(/          script: \|\r?\n([\s\S]*?)(?=\r?\n      - uses: actions\/checkout)/)[1]
  .replace(/^ {12}/gm, "");
const guard = new (Object.getPrototypeOf(async function () {}).constructor)(
  "github",
  "context",
  "core",
  script,
);

test("운영 배포는 승인된 main 병합 커밋만 허용하며 개발 배포의 승인 예외를 사용하지 않는다", async () => {
  for (const scenario of [
    { allowed: true },
    { decision: "REVIEW_REQUIRED", allowed: false },
    { decision: null, allowed: false },
    { base: "develop", allowed: false },
    { merged: false, allowed: false },
    { sha: "other-commit", allowed: false },
    { baseRepo: "other/repo", allowed: false },
    { direct: true, allowed: false },
    ...[122, 177, 190, 267, 268].map((number) => ({ number, decision: "REVIEW_REQUIRED", allowed: false })),
  ]) {
    const failures = [];
    const pr = {
      number: scenario.number ?? 200,
      merged_at: scenario.merged === false ? null : "2026-11-07",
      merge_commit_sha: scenario.sha ?? "merge-commit",
      base: {
        ref: scenario.base ?? "main",
        repo: { full_name: scenario.baseRepo ?? "Digginn/Diggin-app" },
      },
    };
    const github = {
      rest: { repos: { listPullRequestsAssociatedWithCommit() {} } },
      paginate: async () => (scenario.direct ? [] : [pr]),
      graphql: async () => ({
        repository: {
          pullRequest: { reviewDecision: "decision" in scenario ? scenario.decision : "APPROVED" },
        },
      }),
    };
    await guard(
      github,
      { repo: { owner: "Digginn", repo: "Diggin-app" }, sha: "merge-commit" },
      {
        setFailed: (message) => failures.push(message),
      },
    );
    assert.equal(failures.length === 0, scenario.allowed, JSON.stringify(scenario));
  }
});

test("PR 230 배포 복구 예외는 지정 PR·기준 커밋·브랜치·실행자·임시 head에만 허용한다", async () => {
  const originalHead = process.env.PR230_AUTHORIZED_HEAD;
  const head = "a".repeat(40);
  try {
    for (const scenario of [
      { allowed: true },
      { number: 232 },
      { baseSha: "other-base" },
      { branch: "other-branch" },
      { headRepo: "other/repo" },
      { head: "b".repeat(40) },
      { variable: "" },
      { variable: "not-a-commit" },
      { actor: "other-user" },
      { ref: "refs/heads/develop" },
      { sha: "other-merge" },
      { merged: false },
      { base: "develop" },
    ]) {
      process.env.PR230_AUTHORIZED_HEAD = scenario.variable ?? head;
      const failures = [];
      const pr = {
        number: scenario.number ?? 231,
        merged_at: scenario.merged === false ? null : "2026-11-22",
        merge_commit_sha: scenario.sha ?? "merge-commit",
        base: {
          ref: scenario.base ?? "main",
          sha: scenario.baseSha ?? "5b5324f988ff4fb38fbb3020f600dee070908b99",
          repo: { full_name: "Digginn/Diggin-app" },
        },
        head: {
          ref: scenario.branch ?? "fix/224-pr230-production-deploy",
          sha: scenario.head ?? head,
          repo: { full_name: scenario.headRepo ?? "Digginn/Diggin-app" },
        },
      };
      await guard(
        {
          rest: { repos: { listPullRequestsAssociatedWithCommit() {} } },
          paginate: async () => [pr],
          graphql: async () => ({
            repository: { pullRequest: { reviewDecision: "REVIEW_REQUIRED" } },
          }),
        },
        {
          repo: { owner: "Digginn", repo: "Diggin-app" },
          sha: "merge-commit",
          ref: scenario.ref ?? "refs/heads/main",
          actor: scenario.actor ?? "Sonseongoh",
        },
        { setFailed: (message) => failures.push(message), info() {} },
      );
      assert.equal(failures.length === 0, scenario.allowed === true, JSON.stringify(scenario));
    }
  } finally {
    if (originalHead === undefined) delete process.env.PR230_AUTHORIZED_HEAD;
    else process.env.PR230_AUTHORIZED_HEAD = originalHead;
  }
});

async function checkRecoveryGuard(variable, base, branch, otherBranch) {
  const original = process.env[variable];
  const head = "a".repeat(40);
  const authorization = `1000:${head}`;
  try {
    for (const scenario of [
      { allowed: true },
      { variable: "" },
      { variable: head },
      { number: 1001 },
      { head: "b".repeat(40) },
      { baseSha: "other-base" },
      { branch: "other-branch" },
      { branch: otherBranch },
      { headRepo: "other/repo" },
      { actor: "other-user" },
      { ref: "refs/heads/develop" },
      { mergeSha: "other-merge" },
    ]) {
      process.env[variable] = scenario.variable ?? authorization;
      const failures = [];
      const pr = {
        number: scenario.number ?? 1000,
        merged_at: "2026-12-04",
        merge_commit_sha: scenario.mergeSha ?? "merge-commit",
        base: {
          ref: "main",
          sha: scenario.baseSha ?? base,
          repo: { full_name: "Digginn/Diggin-app" },
        },
        head: {
          ref: scenario.branch ?? branch,
          sha: scenario.head ?? head,
          repo: { full_name: scenario.headRepo ?? "Digginn/Diggin-app" },
        },
      };
      await guard(
        {
          rest: { repos: { listPullRequestsAssociatedWithCommit() {} } },
          paginate: async () => [pr],
          graphql: async () => ({
            repository: { pullRequest: { reviewDecision: "REVIEW_REQUIRED" } },
          }),
        },
        {
          repo: { owner: "Digginn", repo: "Diggin-app" },
          sha: "merge-commit",
          ref: scenario.ref ?? "refs/heads/main",
          actor: scenario.actor ?? "Sonseongoh",
        },
        { setFailed: (message) => failures.push(message), info() {} },
      );
      assert.equal(failures.length === 0, scenario.allowed === true, JSON.stringify(scenario));
    }
  } finally {
    if (original === undefined) delete process.env[variable];
    else process.env[variable] = original;
  }
}

test("PR 272 운영 복구 예외는 등록된 PR·head와 병합 기준이 모두 일치할 때만 허용한다", async () => {
  await checkRecoveryGuard("PR272_AUTHORIZED_RECOVERY", "39401a214eadab934e8bad8f7a0fff4777846c88",
    "fix/270-pr272-production-deploy", "fix/316-production-deploy");
});

test("PR 316 운영 복구는 지정한 커밋·실행자와 일치하고 임시 값이 있을 때만 허용한다", async () => {
  await checkRecoveryGuard("PR316_AUTHORIZED_RECOVERY", "adfa7e7284b2adbf5ed12ff8fddad5b4712def4c",
    "fix/316-production-deploy", "fix/270-pr272-production-deploy");
});

test("운영 접속 정보는 Diggin-pro만 허용하고 비밀번호를 URL 인코딩한다", () => {
  const python = workflow
    .match(/DB_URL="\$\(python3 - <<'PY'\r?\n([\s\S]*?)\r?\n          PY/)[1]
    .replace(/^ {10}/gm, "");
  for (const project of ["hymfhaowjyzuennxphfz", "rrlxfzddufutsmwcymci"]) {
    const result = spawnSync(process.platform === "win32" ? "python" : "python3", ["-c", python], {
      encoding: "utf8",
      env: {
        ...process.env,
        SUPABASE_PROJECT_ID: project,
        SUPABASE_DB_POOLER_HOST: "example.pooler.supabase.com",
        SUPABASE_DB_PASSWORD: "test+ @/%",
      },
    });
    if (project === "hymfhaowjyzuennxphfz") {
      assert.equal(result.status, 0, result.stderr);
      const url = new URL(result.stdout.trim());
      assert.equal(decodeURIComponent(url.password), "test+ @/%");
      assert.equal(url.port, "5432");
      assert.equal(url.searchParams.get("sslmode"), "require");
    } else {
      assert.notEqual(result.status, 0);
      assert.equal(result.stdout, "");
    }
  }
});

test("운영 배포는 두 검증 작업 후 production 환경에서만 실행한다", () => {
  assert.equal((workflow.match(/branches: \[main\]/g) ?? []).length, 2);
  assert.match(
    workflow,
    /deploy:\r?\n    if: github.event_name == 'push' && github.ref == 'refs\/heads\/main'/,
  );
  assert.match(workflow, /needs: \[validate, validate_functions\]/);
  assert.match(workflow, /environment: production/);
  assert.match(workflow, /ref: \$\{\{ needs.validate.outputs.commit \}\}/);
  assert.match(workflow, /cancel-in-progress: false/);
  assert.doesNotMatch(workflow, /--include-seed|migration repair|db reset/);
});
