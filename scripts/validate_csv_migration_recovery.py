"""Reproduce the shared DB's reviewed migration gaps on a disposable local DB."""

import argparse
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from deploy_shared_db import (
    ANALYTICS_CONSENT_BASELINE,
    ANALYTICS_CONSENT_RECOVERY,
    CSV_RECOVERY,
    FOLDER_NAME_BASELINE,
    FOLDER_NAME_RECOVERY,
    NOTICE_BASELINE,
    NOTICE_RECOVERY,
    PROFANITY_BASELINE,
    PROFANITY_RECOVERY,
    PRODUCT_MEMO_BASELINE,
    PRODUCT_MEMO_RECOVERY,
    RECOVERY_BASELINE,
    deployment_plan,
    migration_files,
)


def validate(profanity=False, notices=False, analytics_consent=False, folder_name=False, product_memos=False):
    root = Path(__file__).resolve().parent.parent
    baseline = PROFANITY_BASELINE if profanity else RECOVERY_BASELINE
    recovery = PROFANITY_RECOVERY if profanity else CSV_RECOVERY
    if notices:
        baseline, recovery = NOTICE_BASELINE, NOTICE_RECOVERY
    if analytics_consent:
        baseline, recovery = ANALYTICS_CONSENT_BASELINE, ANALYTICS_CONSENT_RECOVERY
    if folder_name:
        baseline, recovery = FOLDER_NAME_BASELINE, FOLDER_NAME_RECOVERY
    if product_memos:
        baseline, recovery = PRODUCT_MEMO_BASELINE, PRODUCT_MEMO_RECOVERY
    deploy_command = [sys.executable, str(root / "scripts/deploy_shared_db.py"), "--local"]
    if product_memos:
        deploy_command.append("--allow-product-memo-recovery")
    with tempfile.TemporaryDirectory(prefix="diggin-csv-recovery-") as temporary:
        workdir = Path(temporary)
        project = workdir / "supabase"
        project.mkdir()
        config = (root / "supabase/config.toml").read_text(encoding="utf-8")
        config = config.replace('project_id = "Diggin-app"', 'project_id = "Diggin-app-csv-recovery"')
        (project / "config.toml").write_text(config, encoding="utf-8")
        migrations = migration_files(root / "supabase/migrations")
        (project / "migrations").mkdir()
        # Reproduce the exact baseline before restoring the missing original files.
        for version, path in migrations.items():
            if version <= baseline and path.name not in recovery:
                shutil.copy2(path, project / "migrations" / path.name)
        shutil.copytree(root / "supabase/tests", project / "tests")

        def cli(*args):
            subprocess.run(["supabase", *args], cwd=workdir, check=True)

        try:
            cli("db", "start")
            cli("db", "reset", "--local", "--no-seed")
            for name in recovery:
                shutil.copy2(root / "supabase/migrations" / name, project / "migrations" / name)
            history = subprocess.run(
                ["supabase", "migration", "list", "--local", "--output-format", "text"],
                cwd=workdir, text=True, capture_output=True, check=True,
            ).stdout
            pending, include_all = deployment_plan(
                project / "migrations", history, allow_product_memo_recovery=product_memos
            )
            if set(pending) != set(recovery) or not include_all:
                raise ValueError("Disposable DB did not reproduce the expected recovery state")
            subprocess.run(
                deploy_command,
                cwd=workdir, check=True,
            )
            # Only after recovery, apply later migrations through the normal path.
            later = [path for version, path in migrations.items() if version > baseline]
            for path in later:
                shutil.copy2(path, project / "migrations" / path.name)
            history = subprocess.run(
                ["supabase", "migration", "list", "--local", "--output-format", "text"],
                cwd=workdir, text=True, capture_output=True, check=True,
            ).stdout
            pending, include_all = deployment_plan(project / "migrations", history)
            if set(pending) != {path.name for path in later} or include_all:
                raise ValueError("Post-recovery migrations must use the normal deployment path")
            subprocess.run(
                deploy_command,
                cwd=workdir, check=True,
            )
            cli("test", "db", "--local")
            cli("db", "lint", "--local", "--schema", "public,private", "--fail-on", "error")
            cli("db", "advisors", "--local", "--level", "warn", "--fail-on", "error")
        finally:
            cli("stop", "--no-backup")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--profanity", action="store_true", help="Reproduce the direct-block-first history")
    mode.add_argument("--notices", action="store_true", help="Reproduce the admin-console-first history")
    mode.add_argument("--analytics-consent", action="store_true", help="Reproduce the bulk-folder-add-first history")
    mode.add_argument("--folder-name", action="store_true", help="Reproduce the bulk-folder-move/remove-first history")
    mode.add_argument("--product-memos", action="store_true", help="Reproduce the bulk-delete-first history")
    args = parser.parse_args()
    validate(args.profanity, args.notices, args.analytics_consent, args.folder_name, args.product_memos)
