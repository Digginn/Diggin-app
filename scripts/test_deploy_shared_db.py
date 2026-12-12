import shutil
from datetime import datetime, timedelta
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from deploy_shared_db import CSV_RECOVERY, RECOVERY_BASELINE, PROFANITY_BASELINE, PROFANITY_RECOVERY, NOTICE_BASELINE, NOTICE_RECOVERY, deploy, deployment_plan, parse_history, run_cli


ROOT = Path(__file__).resolve().parent.parent


def history(local, remote):
    rows = ["  Local | Remote | Time (UTC)", " -------|--------|----------"]
    for version in sorted(set(local) | set(remote)):
        rows.append(f" {version if version in local else ''} | {version if version in remote else ''} | date")
    return "\n".join(rows)


class DeploymentTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.directory = self.root / "supabase/migrations"
        shutil.copytree(ROOT / "supabase/migrations", self.directory)
        self.local = {path.name.split("_")[0] for path in self.directory.glob("*.sql")}
        self.future_version = (datetime.strptime(max(self.local), "%Y%m%d%H%M%S") + timedelta(seconds=1)).strftime("%Y%m%d%H%M%S")
        self.csv = {name.split("_")[0] for name in CSV_RECOVERY}
        self.remote = self.local - self.csv

    def plan(self, remote=None, *, allow_product_memo_recovery=False):
        return deployment_plan(
            self.directory,
            history(self.local, self.remote if remote is None else remote),
            allow_product_memo_recovery=allow_product_memo_recovery,
        )

    def test_known_csv_gaps_require_include_all(self):
        pending, include_all = self.plan()
        self.assertEqual(set(pending), set(CSV_RECOVERY))
        self.assertTrue(include_all)

    def test_partially_completed_recovery_can_resume(self):
        first, second = sorted(self.csv)
        self.assertEqual(self.plan(self.remote | {first}), ([next(name for name in CSV_RECOVERY if name.startswith(second))], True))

    def test_completed_recovery_is_a_noop(self):
        self.assertEqual(self.plan(self.local), ([], False))

    def test_direct_block_first_recovers_profanity_and_normal_later_migration(self):
        remote = {version for version in self.local if version <= PROFANITY_BASELINE}
        remote -= {name.split("_")[0] for name in PROFANITY_RECOVERY}
        pending, include_all = self.plan(remote)
        later = {path.name for path in self.directory.glob("*.sql") if path.name.split("_")[0] > PROFANITY_BASELINE}
        self.assertEqual(set(pending), set(PROFANITY_RECOVERY) | later)
        self.assertTrue(include_all)

    def test_partial_profanity_recovery_can_resume(self):
        for name in PROFANITY_RECOVERY:
            with self.subTest(name=name):
                self.assertEqual(self.plan(self.local - {name.split("_")[0]}), ([name], True))

    def test_modified_profanity_migration_is_rejected(self):
        for name in PROFANITY_RECOVERY:
            with self.subTest(name=name):
                with (self.directory / name).open("a", encoding="utf-8") as file:
                    file.write("\nselect 1;\n")
                with self.assertRaisesRegex(ValueError, "Unreviewed out-of-order"):
                    self.plan(self.local - {name.split("_")[0]})

    def test_direct_block_baseline_is_required_for_profanity_recovery(self):
        missing = {name.split("_")[0] for name in PROFANITY_RECOVERY} | {PROFANITY_BASELINE}
        with self.assertRaisesRegex(ValueError, "already deployed direct-block"):
            self.plan(self.local - missing)

    def test_unreviewed_gap_alongside_profanity_is_rejected(self):
        missing = {name.split("_")[0] for name in PROFANITY_RECOVERY} | {"20261104112539"}
        with self.assertRaisesRegex(ValueError, "Unreviewed out-of-order"):
            self.plan(self.local - missing)

    def test_normal_future_migration_does_not_use_include_all(self):
        filename = f"{self.future_version}_future.sql"
        (self.directory / filename).write_text("select 1;", encoding="utf-8")
        self.local.add(self.future_version)
        self.assertEqual(self.plan(self.local - {self.future_version}), ([filename], False))

    def test_admin_console_first_recovers_notice_and_later_operator_protection(self):
        remote = {version for version in self.local if version <= NOTICE_BASELINE}
        remote -= {name.split("_")[0] for name in NOTICE_RECOVERY}
        pending, include_all = self.plan(remote)
        later = {path.name for path in self.directory.glob("*.sql") if path.name.split("_")[0] > NOTICE_BASELINE}
        self.assertEqual(set(pending), set(NOTICE_RECOVERY) | later)
        self.assertTrue(include_all)

    def test_notice_recovery_resumes_after_notice_was_applied(self):
        remote = {version for version in self.local if version <= NOTICE_BASELINE}
        later = sorted(path.name for path in self.directory.glob("*.sql") if path.name.split("_")[0] > NOTICE_BASELINE)
        self.assertEqual(self.plan(remote), (later, False))

    def test_modified_notice_migration_is_rejected(self):
        name = next(iter(NOTICE_RECOVERY))
        with (self.directory / name).open("a", encoding="utf-8") as file:
            file.write("\nselect 1;\n")
        with self.assertRaisesRegex(ValueError, "Unreviewed out-of-order"):
            self.plan(self.local - {name.split("_")[0]})

    def test_admin_sanction_baseline_is_required_for_notice_recovery(self):
        missing = {name.split("_")[0] for name in NOTICE_RECOVERY} | {NOTICE_BASELINE}
        with self.assertRaisesRegex(ValueError, "already deployed admin sanction preservation"):
            self.plan(self.local - missing)

    def test_unreviewed_gap_alongside_notice_is_rejected(self):
        missing = {name.split("_")[0] for name in NOTICE_RECOVERY} | {"20261123105234"}
        with self.assertRaisesRegex(ValueError, "Unreviewed out-of-order"):
            self.plan(self.local - missing)

    def test_notice_recovery_uses_same_flags_for_dry_run_and_push(self):
        remote = {version for version in self.local if version <= NOTICE_BASELINE}
        remote -= {name.split("_")[0] for name in NOTICE_RECOVERY}
        initial = history(self.local, remote)
        with patch("deploy_shared_db.run_cli", side_effect=[initial, None, initial, None, history(self.local, self.local)]) as cli:
            deploy(self.root, ["--local"])
        self.assertIn("--include-all", cli.call_args_list[1].args[0])
        self.assertIn("--include-all", cli.call_args_list[3].args[0])

    def test_bulk_folder_move_remove_first_recovers_folder_name_migrations(self):
        pending = [
            "20261201174952_folder_name_length_30.sql",
            "20261202032330_folder_name_validation_and_csv_retry.sql",
        ]
        first, second = (name.split("_")[0] for name in pending)
        self.assertEqual(self.plan(self.local - {first, second}), (pending, True))
        self.assertEqual(self.plan(self.local - {second}), (pending[1:], True))

    def test_modified_folder_name_migration_is_rejected(self):
        path = self.directory / "20261202032330_folder_name_validation_and_csv_retry.sql"
        with path.open("a", encoding="utf-8") as file:
            file.write("\nselect 1;\n")
        with self.assertRaisesRegex(ValueError, "Unreviewed out-of-order"):
            self.plan(self.local - {"20261202032330"})

    def test_bulk_folder_move_remove_baseline_is_required_for_folder_name_recovery(self):
        (self.directory / f"{self.future_version}_future.sql").write_text("select 1;", encoding="utf-8")
        self.local.add(self.future_version)
        remote = self.local - {"20261201174952", "20261202032330", "20261202135859"}
        with self.assertRaisesRegex(ValueError, "already deployed bulk folder move/remove"):
            self.plan(remote)

    def test_bulk_folder_add_first_recovers_analytics_consent(self):
        self.assertEqual(
            self.plan(self.local - {"20261129060137"}),
            (["20261129060137_admin_analytics_consent_member.sql"], True),
        )

    def test_modified_analytics_consent_migration_is_rejected(self):
        path = self.directory / "20261129060137_admin_analytics_consent_member.sql"
        with path.open("a", encoding="utf-8") as file:
            file.write("\nselect 1;\n")
        with self.assertRaisesRegex(ValueError, "Unreviewed out-of-order"):
            self.plan(self.local - {"20261129060137"})

    def test_bulk_folder_add_baseline_is_required_for_analytics_consent_recovery(self):
        (self.directory / f"{self.future_version}_future.sql").write_text("select 1;", encoding="utf-8")
        self.local.add(self.future_version)
        with self.assertRaisesRegex(ValueError, "already deployed bulk folder add"):
            self.plan(self.local - {"20261129060137", "20261130150035"})

    def test_bulk_delete_first_recovers_product_memos_and_preserves_byte_limit_order(self):
        pending = [
            "20261209130557_product_memos.sql",
            "20261210054916_product_memo_byte_limit.sql",
        ]
        remote = {version for version in self.local if version <= "20261210050109"}
        remote.remove("20261209130557")
        expected = pending + sorted(
            path.name for path in self.directory.glob("*.sql")
            if path.name.split("_")[0] > "20261210054916"
        )
        self.assertEqual(self.plan(remote, allow_product_memo_recovery=True), (expected, True))
        self.assertEqual(self.plan(remote | {"20261209130557"}), (expected[1:], False))

    def test_product_memo_recovery_requires_explicit_opt_in(self):
        with self.assertRaisesRegex(ValueError, "Unreviewed out-of-order.*product_memos"):
            self.plan(self.local - {"20261209130557"})

    def test_modified_product_memo_migration_is_rejected(self):
        with (self.directory / "20261209130557_product_memos.sql").open("a", encoding="utf-8") as file:
            file.write("\nselect 1;\n")
        with self.assertRaisesRegex(ValueError, "Unreviewed out-of-order.*product_memos"):
            self.plan(self.local - {"20261209130557"}, allow_product_memo_recovery=True)

    def test_bulk_delete_baseline_is_required_for_product_memo_recovery(self):
        remote = self.local - {"20261209130557", "20261210050109"}
        with self.assertRaisesRegex(ValueError, "already deployed bulk delete limit"):
            self.plan(remote, allow_product_memo_recovery=True)

    def test_product_memo_opt_in_does_not_allow_another_historical_gap(self):
        remote = self.local - {"20261209130557", "20261203113310"}
        with self.assertRaisesRegex(ValueError, "Unreviewed out-of-order.*20261203113310"):
            self.plan(remote, allow_product_memo_recovery=True)

    def test_unknown_historical_gap_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "Unreviewed out-of-order"):
            self.plan(self.remote - {"20261017065239"})

    def test_modified_csv_migration_is_rejected(self):
        with (self.directory / next(iter(CSV_RECOVERY))).open("a", encoding="utf-8") as file:
            file.write("\nselect 1;\n")
        with self.assertRaisesRegex(ValueError, "Unreviewed out-of-order"):
            self.plan()

    def test_line_endings_do_not_change_approved_sql(self):
        for name in CSV_RECOVERY:
            path = self.directory / name
            path.write_bytes(path.read_bytes().replace(b"\r\n", b"\n").replace(b"\n", b"\r\n"))
        self.assertTrue(self.plan()[1])

    def test_unknown_remote_version_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "remote migrations missing"):
            self.plan(self.remote | {self.future_version})

    def test_empty_remote_history_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "Empty remote history"):
            self.plan(set())

    def test_folder_baseline_is_required_for_recovery(self):
        with self.assertRaisesRegex(ValueError, "already deployed folder"):
            self.plan(self.remote - {RECOVERY_BASELINE})

    def test_duplicate_local_version_is_rejected(self):
        (self.directory / "20261016040436_duplicate.sql").write_text("select 1;", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "duplicate migration version"):
            self.plan()

    def test_unrecognized_cli_output_is_rejected(self):
        for output in ("", "connection failed", "Local | Remote | Time\n garbage | | date"):
            with self.subTest(output=output), self.assertRaises(ValueError):
                parse_history(output)

    def test_markdown_table_format_is_supported(self):
        local, remote = parse_history("| Local | Remote | Time (UTC) |\n| --- | --- | --- |\n| `20261018114830` | `20261018114830` | date |")
        self.assertEqual(local, {RECOVERY_BASELINE})
        self.assertEqual(remote, local)

    def test_history_requests_text_output_for_the_table_parser(self):
        output = history(self.local, self.remote)
        with patch("deploy_shared_db.subprocess.run") as command:
            command.return_value.stdout = output
            with patch("builtins.print"):
                self.assertEqual(run_cli(["migration", "list", "--local"], capture=True), output)
        self.assertEqual(command.call_args.args[0][-2:], ["--output-format", "text"])

    def test_changed_history_after_dry_run_prevents_push(self):
        initial = history(self.local, self.remote)
        changed = history(self.local, self.remote | {min(self.csv)})
        with patch("deploy_shared_db.run_cli", side_effect=[initial, None, changed]) as cli:
            with self.assertRaisesRegex(ValueError, "changed during dry-run"):
                deploy(self.root, ["--local"])
        self.assertEqual(cli.call_count, 3)
        self.assertIn("--dry-run", cli.call_args_list[1].args[0])

    def test_recovery_uses_same_flags_for_dry_run_and_push(self):
        initial = history(self.local, self.remote)
        with patch("deploy_shared_db.run_cli", side_effect=[initial, None, initial, None, history(self.local, self.local)]) as cli:
            deploy(self.root, ["--local"])
        dry_run = cli.call_args_list[1].args[0]
        actual_push = cli.call_args_list[3].args[0]
        self.assertIn("--include-all", dry_run)
        self.assertIn("--include-all", actual_push)
        self.assertIn("--skip-vault", actual_push)
        self.assertNotIn("--include-seed", actual_push)

    def test_dry_run_failure_prevents_push(self):
        import subprocess
        with patch("deploy_shared_db.run_cli", side_effect=[history(self.local, self.remote), subprocess.CalledProcessError(1, ["supabase"])]) as cli:
            with self.assertRaises(subprocess.CalledProcessError):
                deploy(self.root, ["--local"])
        self.assertEqual(cli.call_count, 2)


if __name__ == "__main__":
    unittest.main()
