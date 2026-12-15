/* global __dirname */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const workflow = readFileSync(path.join(__dirname, "../.github/workflows/deploy-shared-db.yml"), "utf8");
const script = workflow.match(/          script: \|\r?\n([\s\S]*?)(?=\r?\n      - uses: actions\/checkout)/)[1]
  .replace(/^ {12}/gm, "");
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const guard = new AsyncFunction("github", "context", "core", script);
const analyticsRecoveryBranch = "fix/257-analytics-consent-migration-recovery";
const folderNameRecoveryBranch = "fix/263-folder-name-migration-recovery";
const productMemoRecoveryBranch = "fix/276-product-memo-migration-recovery";

test("지정된 사용자 승인 예외만 허용하고 다른 PR·직접 push의 승인 검사를 유지한다", async () => {
  for (const scenario of [
    { number: 122, allowed: true },
    { number: 123, allowed: false },
    { number: 123, decision: "APPROVED", allowed: true },
    { number: 122, head: "other-branch", allowed: false },
    { number: 122, owner: "other-owner", allowed: false },
    { number: 122, merged: false, allowed: false },
    { number: 122, sha: "other-commit", allowed: false },
    { number: 122, base: "main", allowed: false },
    { number: 177, head: "chore/175-register-retool-test-operator", allowed: true },
    { number: 177, head: "other-branch", allowed: false },
    { number: 177, head: "chore/175-register-retool-test-operator", owner: "other-owner", allowed: false },
    { number: 177, head: "chore/175-register-retool-test-operator", merged: false, allowed: false },
    { number: 177, head: "chore/175-register-retool-test-operator", sha: "other-commit", allowed: false },
    { number: 177, head: "chore/175-register-retool-test-operator", base: "main", allowed: false },
    { number: 178, head: "chore/175-register-retool-test-operator", allowed: false },
    { number: 190, head: "fix/189-shared-db-migration-recovery", allowed: true },
    { number: 190, head: "other-branch", allowed: false },
    { number: 190, head: "fix/189-shared-db-migration-recovery", owner: "other-owner", allowed: false },
    { number: 190, head: "fix/189-shared-db-migration-recovery", merged: false, allowed: false },
    { number: 190, head: "fix/189-shared-db-migration-recovery", sha: "other-commit", allowed: false },
    { number: 190, head: "fix/189-shared-db-migration-recovery", base: "main", allowed: false },
    { number: 191, head: "fix/189-shared-db-migration-recovery", allowed: false },
    { number: 267, head: analyticsRecoveryBranch, allowed: true },
    { number: 267, head: "other-branch", allowed: false },
    { number: 267, head: analyticsRecoveryBranch, owner: "other-owner", allowed: false },
    { number: 267, head: analyticsRecoveryBranch, merged: false, allowed: false },
    { number: 267, head: analyticsRecoveryBranch, sha: "other-commit", allowed: false },
    { number: 267, head: analyticsRecoveryBranch, base: "main", allowed: false },
    { number: 268, head: analyticsRecoveryBranch, allowed: false },
    { number: 268, head: folderNameRecoveryBranch, allowed: true },
    { number: 268, head: folderNameRecoveryBranch, owner: "other-owner", allowed: false },
    { number: 268, head: folderNameRecoveryBranch, merged: false, allowed: false },
    { number: 268, head: folderNameRecoveryBranch, sha: "other-commit", allowed: false },
    { number: 268, head: folderNameRecoveryBranch, base: "main", allowed: false },
    { number: 269, head: folderNameRecoveryBranch, allowed: false },
    { number: 284, head: productMemoRecoveryBranch, allowed: true },
    { number: 284, head: "other-branch", allowed: false },
    { number: 284, head: productMemoRecoveryBranch, owner: "other-owner", allowed: false },
    { number: 284, head: productMemoRecoveryBranch, headRepo: "other-owner/Diggin-app", allowed: false },
    { number: 284, head: productMemoRecoveryBranch, merged: false, allowed: false },
    { number: 284, head: productMemoRecoveryBranch, sha: "other-commit", allowed: false },
    { number: 284, head: productMemoRecoveryBranch, base: "main", allowed: false },
    { number: 285, head: productMemoRecoveryBranch, allowed: false },
  ]) {
    const owner = scenario.owner ?? "Digginn";
    const failures = [];
    const github = {
      rest: { repos: { listPullRequestsAssociatedWithCommit() {} } },
      paginate: async () => [{
        number: scenario.number,
        merged_at: scenario.merged === false ? null : "2026-10-22",
        merge_commit_sha: scenario.sha ?? "merge-commit",
        base: { ref: scenario.base ?? "develop", repo: { full_name: `${owner}/Diggin-app` } },
        head: {
          ref: scenario.head ?? "chore/115-retool-registration-deploy",
          repo: { full_name: scenario.headRepo ?? `${owner}/Diggin-app` },
        },
      }],
      graphql: async () => ({ repository: { pullRequest: { reviewDecision: scenario.decision ?? "REVIEW_REQUIRED" } } }),
    };
    await guard(github, { repo: { owner, repo: "Diggin-app" }, sha: "merge-commit" }, {
      setFailed: (message) => failures.push(message),
      info() {},
    });
    assert.equal(failures.length === 0, scenario.allowed, JSON.stringify(scenario));
  }
});
