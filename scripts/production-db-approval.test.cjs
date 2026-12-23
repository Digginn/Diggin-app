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

test("운영 배포는 리뷰 재조회 없이 같은 저장소의 정확한 main 병합 커밋만 허용한다", async () => {
  const merged = {
    merged_at: "2026-12-23",
    merge_commit_sha: "push-sha",
    base: { ref: "main", repo: { full_name: "Digginn/Diggin-app" } },
  };
  const context = { repo: { owner: "Digginn", repo: "Diggin-app" }, sha: "push-sha" };
  for (const [name, prs, allowed] of [
    ["정상 병합", [merged], true],
    ["연결된 여러 PR 중 정확한 병합", [{ ...merged, merged_at: null }, merged], true],
    ["PR 없는 직접 push", [], false],
    ["미병합 PR", [{ ...merged, merged_at: null }], false],
    ["다른 커밋", [{ ...merged, merge_commit_sha: "other-sha" }], false],
    ["다른 브랜치", [{ ...merged, base: { ...merged.base, ref: "develop" } }], false],
    ["다른 저장소", [{ ...merged, base: { ref: "main", repo: { full_name: "other/repo" } } }], false],
  ]) {
    const failures = [];
    const github = {
      rest: { repos: { listPullRequestsAssociatedWithCommit() {} } },
      paginate: async (method, params) => {
        assert.equal(method, github.rest.repos.listPullRequestsAssociatedWithCommit);
        assert.deepEqual(params, { ...context.repo, commit_sha: context.sha, per_page: 100 });
        return prs;
      },
    };
    await guard(github, context, { setFailed: (message) => failures.push(message) });
    assert.equal(failures.length === 0, allowed, name);
  }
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
