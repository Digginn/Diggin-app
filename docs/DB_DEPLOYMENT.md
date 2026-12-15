# 공유 개발 DB 자동 배포

승인된 PR을 develop에 병합하면 GitHub Actions가 DB 변경을 검증한 뒤 공유 개발 Supabase DB에 적용한다. 앱 코드만 GitHub에 올라가고 DB 적용은 빠지는 상황을 방지하기 위한 설정이다.

운영 배포는 [PRODUCTION_DB_DEPLOYMENT.md](PRODUCTION_DB_DEPLOYMENT.md)의 main·production 승인 경로로 분리한다. DB·함수 검증 단계는 `.github/actions/validate-database`와 `validate-functions`에서 재사용하며 기존 개발 배포의 대상·승인 조건·배포 순서는 유지한다.

## 동작 순서

1. develop 대상 PR의 승인을 받고 병합한다.
2. develop 대상 PR과 develop의 push 이벤트에서 `supabase/**`, 배포 Python 스크립트 또는 배포 워크플로가 변경됐으면 `Deploy shared development database`가 실행된다. PR에서는 공유 DB 접속 정보 없이 임시 DB 검증만 수행하고, 실제 배포는 승인·병합 후 develop의 push에서만 실행한다.
3. 실행 커밋과 연결된 PR이 이 저장소의 develop에 병합됐고, PR의 병합 커밋이 실행 커밋과 일치하며, 검토 상태가 `APPROVED`인지 확인한다. 직접 push는 이 검사에서 차단한다. 현재 develop 보호 규칙은 승인 1개를 요구하며 새 커밋이 올라오면 기존 승인을 취소한다. 관리자 예외로 승인 없이 병합해도 이 워크플로는 중단된다.
4. 해당 push의 정확한 커밋(`github.sha`)을 체크아웃하고 ID를 기록한다. 실행 대기 중 develop에 새 커밋이 추가돼도 검사한 커밋만 검증·배포한다.
5. GitHub의 임시 로컬 DB에서 마이그레이션 전체 재적용, pgTAP, DB lint, Advisors 검사를 실행한다. 별도 임시 DB에서는 CSV 두 파일을 제외하고 폴더 마이그레이션까지 먼저 적용한 뒤, 원본 CSV 파일을 복원해 실제 배포 스크립트로 역순 적용하고 같은 검사를 반복한다. 로컬 검증에는 공유 DB 접속 정보를 사용하지 않는다.
6. 검증한 커밋을 다시 체크아웃해 IPv4 Session pooler로 원격 이력을 조회하고 `db push --dry-run`으로 대기 중 마이그레이션을 확인한다. 두 명령이 성공해야 실제 적용한다. 적용 후 이력을 출력하고 Actions 요약에 커밋 ID를 기록한다.

Supabase CLI는 로컬에서 검증한 `2.120.0`으로 고정하며 외부 Actions도 커밋 SHA로 고정한다. 검증과 배포는 전체 워크플로 단위로 직렬화한다. 실행 중 배포는 취소하지 않으며, GitHub가 대기 중 실행을 최신 요청으로 통합해도 해당 실행 커밋에 포함된 미적용 마이그레이션을 함께 반영한다.

## 처음 한 번 설정할 것

저장소 Settings → Environments → `shared-development`를 사용한다. 배포 허용 브랜치는 develop만 지정하고 별도 Environment 승인자는 두지 않는다. PR 승인을 받은 뒤 다시 승인을 요청하지 않도록 하기 위함이다.

배포 트리거는 develop의 push 이벤트로 유지한다. `pull_request` 이벤트는 Environment 보호 규칙에서 `refs/pull/<번호>/merge`로 평가되므로 develop만 허용하는 설정과 충돌한다. 체크아웃 브랜치를 develop으로 지정하는 것만으로는 이 실행 ref가 바뀌지 않는다.

Environment에 아래 값을 등록한다. 접속 토큰과 비밀번호는 코드·이슈·PR·채팅에 붙여 넣지 않는다.

| 구분     | 이름                      | 값                                                                                      |
| -------- | ------------------------- | --------------------------------------------------------------------------------------- |
| Variable | `SUPABASE_PROJECT_ID`     | **공유 개발 DB** 프로젝트의 Project Ref. Dashboard 프로젝트 URL에서 확인                |
| Variable | `SUPABASE_DB_POOLER_HOST` | 해당 프로젝트 Connect → Session pooler의 호스트 이름만 입력 (포트·사용자·비밀번호 제외) |
| Secret   | `SUPABASE_ACCESS_TOKEN`   | 대상 프로젝트의 Edge Functions Read-write 권한 토큰. 함수 배포에만 사용                 |
| Secret   | `SUPABASE_DB_PASSWORD`    | 해당 프로젝트의 DB 비밀번호. 앱의 publishable/anon 키가 아님                            |

Session pooler 주소는 해당 프로젝트의 Connect → Session pooler에서 확인한다. 지역 이름으로 주소를 추측하지 않는다. 워크플로가 `postgres.<Project Ref>` 사용자, 5432 포트, TLS(`sslmode=require`)로 DB URL을 구성하고 모든 원격 명령에 `--db-url`로 전달한다. 비밀번호의 특수문자는 URL 인코딩하며 완성된 URL은 로그에서 마스킹한다. DB 배포에는 `supabase link`와 Management API 토큰을 사용하지 않는다. `SUPABASE_ACCESS_TOKEN`은 마이그레이션 이후 관리자·제재 Edge Function 배포에만 사용한다. 운영 프로젝트의 값을 등록하지 않는다.

GitHub Actions의 IPv4 환경에서 IPv6 직접 DB 연결을 시도하면 `IPv6 is not supported on your current network`로 실패할 수 있다. Session pooler는 IPv4를 지원하며, 연결 확인과 dry-run을 거쳐 실제 적용 여부를 검증한다. Transaction pooler(6543)가 아닌 Session pooler(5432)를 사용한다.

등록 화면: https://github.com/Digginn/Diggin-app/settings/environments

이 값이 비어 있으면 워크플로는 누락된 항목 이름을 표시하고 DB 적용 전에 중단한다. 실제 비밀값은 로그에 출력하지 않는다. DB 배포 성공 후 같은 커밋의 `admin-moderation`, `account-restriction`, `account-withdrawal` Edge Function을 배포한다. Deno 검사·테스트도 선행한다. OAuth 로그인 설정·프로젝트 설정·기기별 로컬 DB는 배포 대상이 아니다. 운영자 계정 등록과 OIDC audience 설정은 [MODERATION_API.md](MODERATION_API.md)를 따른다. 함수 배포 실패는 Actions 실패로 표시되며 DB 적용을 자동으로 되돌리지는 않는다.

## 최초 배포 전 확인

이미 사용하는 공유 DB가 있으므로 프로젝트 담당자가 그 DB의 마이그레이션 이력이 Git의 `supabase/migrations/`와 일치하는지 확인한 뒤 접속 정보를 등록한다. 과거에 SQL Editor로 직접 만든 테이블이 있으면 Git 이력과 맞추는 검토가 먼저 필요하다.

워크플로는 현재 PR의 SQL 한 개만 적용하는 것이 아니라 **검증된 커밋에 포함된 미적용 마이그레이션 전체**를 적용한다. 배포 설정 PR 자체가 처음 병합될 때도 적용이 실행될 수 있다.

파일 이름 충돌·이력 불일치를 자동 `migration repair`나 `--include-all`로 넘기지 않는다. 이미 적용된 마이그레이션을 고치거나 지우지 않고 `docs/DB_RULES.md`에 따라 원인을 확인한다. 로컬 CSV 테스트 데이터는 공유 DB로 복사하지 않는다.

### PR #80의 CSV 마이그레이션 누락 복구

폴더 PR #86의 `20261018114830_set_product_folders.sql`이 먼저 배포된 뒤, 날짜가 앞선 CSV 파일 두 개가 PR #80으로 병합되어 일반 `db push`가 dry-run에서 중단됐다. 복구 대상은 아래 원본 두 파일뿐이다.

- `20261016124751_csv_import.sql`
- `20261017082235_csv_import_review_fixes.sql`

두 파일은 Import 테이블·RPC와 CSV 원본 폴더 매핑을 추가하며 기존 `set_owned`·`set_product_folders` 함수를 교체하지 않는다. 전체 재적용과 폴더 우선 적용 후 복구를 모두 CI에서 검증한 커밋만 배포한다.

복구 테스트는 폴더 배포 시점의 이력을 먼저 재현하고 CSV 두 파일만 복구한다. 그다음 최신 후속 마이그레이션을 일반 배포 경로로 적용해 전체 테스트·lint·Advisors를 확인한다. CSV 테이블에 의존하는 후속 변경이 복구보다 먼저 실행되지 않도록 한다.

`scripts/deploy_shared_db.py`는 CLI 이력과 체크아웃의 버전을 대조한다. 과거 순서의 미적용 파일이 위 두 파일이며 검토한 SHA-256과 일치하고 폴더 마이그레이션이 이미 적용된 경우에만 dry-run·실제 push 양쪽에 `--include-all`을 붙인다. 줄바꿈 차이는 체크섬에서 제외한다. 한 파일만 적용된 뒤 실패한 경우 남은 파일로 재시도할 수 있으며, 둘 다 적용된 뒤에는 이 예외가 사용되지 않는다.

알 수 없는 과거 누락·중복 버전·원격에만 있는 버전·빈 원격 이력·복구 SQL 변경·dry-run 중 이력 변경은 배포 전에 중단한다. 일반적인 후속 마이그레이션은 기존 방식으로 적용한다. 원격 reset·repair·seed·Vault 변경은 수행하지 않는다.

복구 PR 승인·병합으로 새 push 실행을 생성하고, 완료 후 원격 이력에서 두 CSV 버전이 적용됐는지 확인한다. 예전 실패 실행을 재실행하면 수정 전 워크플로가 사용되므로 복구되지 않는다.

### PR #185의 비속어 마이그레이션 누락 복구

PR #187의 `20261104140135_community_direct_block.sql`이 먼저 적용되어 PR #185의 다음 원본 두 파일이 과거 순서로 남았다.

- `20261104134530_community_profanity_words.sql`
- `20261104134619_community_profanity_bypass.sql`

두 파일은 비속어 사전과 `contains_community_profanity`·`nickname_error`를 변경한다. 이미 적용된 차단 파일은 `block_community_author`만 교체하므로 서로의 정의를 덮어쓰지 않는다. 배포 스크립트는 위 파일의 정규화된 SHA-256과 차단 마이그레이션의 적용 여부가 일치할 때만 역순 복구를 허용한다. 알 수 없는 누락이나 SQL 변경은 계속 거부한다.

CI의 `validate_csv_migration_recovery.py --profanity`는 차단 우선 이력을 임시 DB에 재현하고 비속어 두 파일을 실제 배포 스크립트로 복구한다. 이후 `20261104154331_underage_deletion_30_days.sql`을 일반 경로로 적용한 뒤 전체 pgTAP·lint·Advisors를 검증한다. 정상 시간순 전체 재적용 및 기존 CSV 복구도 유지한다.

사용자 요청으로 복구 PR #190 (`fix/189-shared-db-migration-recovery`)에 한해서 팀원 승인 없이 병합·Actions 배포한다. 저장소·브랜치·PR 번호·정확한 병합 커밋 검사와 모든 검증 단계는 유지한다. 기존 SQL·원격 이력은 수정하지 않으며 reset·repair·seed는 실행하지 않는다. 완료 후 비속어 두 버전 및 30일 보류 버전의 원격 적용 이력을 확인한다.

### PR #239의 공지 마이그레이션 누락 복구

PR #238의 `20261123111811_keep_sanctions_on_new_sanction.sql`까지 먼저 적용되어 PR #239의 `20261122143516_notice_management.sql`이 과거 순서로 남았다. 배포 스크립트는 이 공지 원본 파일의 정규화된 SHA-256과 위 선행 버전의 적용 이력이 일치할 때만 `--include-all`로 복구한다. 공지 파일은 PR #238의 `admin_console` 정의를 교체하지 않는다. 후속 `20261123144353_protect_operator_content.sql`은 공지 복구 후 시간순으로 적용한다.

CI의 `validate_csv_migration_recovery.py --notices`는 공지 파일을 제외하고 PR #238까지 적용한 이력을 독립 임시 DB에 재현한다. 공지 파일을 원본 그대로 복원해 실제 배포 스크립트로 복구하고, 이후 관리자 콘텐츠 보호 파일을 일반 경로로 적용한 뒤 전체 pgTAP·lint·Advisors를 검증한다. 기존 CSV·비속어 복구 검증도 유지한다.

복구 PR을 승인·병합해 새 develop 배포를 실행한다. 완료 후 공지·관리자 콘텐츠 보호 두 버전의 적용 이력과 Auth·Edge Functions 후속 배포 성공을 확인한다. 기존 실패 실행을 재실행해도 수정 전 스크립트를 사용하므로 복구되지 않는다. 기존 SQL 파일이나 원격 이력을 수정하지 않는다.

### PR #260의 분석 동의 회원 조회 마이그레이션 누락 복구

PR #262의 `20261130150035_add_products_to_folders.sql`이 먼저 적용되어 PR #260의 `20261129060137_admin_analytics_consent_member.sql`이 과거 순서로 남았다. 배포 스크립트는 분석 동의 원본 파일의 정규화된 SHA-256과 일괄 폴더 추가 버전의 적용 이력이 일치할 때만 `--include-all`로 복구한다. 분석 동의 파일은 관리자 조회 기록 제약과 회원 조회·철회 RPC를 변경한다. 일괄 폴더 추가 RPC와 변경 대상이 겹치지 않는다.

CI에서 `python3 scripts/validate_csv_migration_recovery.py --analytics-consent`로 누락 이력을 임시 DB에 재현하고 실제 배포 스크립트로 복구한 뒤 전체 pgTAP·lint·Advisors를 검증한다.

사용자 지시에 따라 복구 PR #267에 팀원 승인 예외를 적용한다. CI 통과 후 develop에 병합해 새 배포를 실행하고, 분석 동의 버전의 원격 적용 이력과 Auth·Edge Functions 후속 배포 성공을 확인한다. 기존 실패 실행은 수정 전 스크립트를 사용한다.

### PR #266의 폴더명 마이그레이션 누락 복구

PR #265의 `20261202135859_folder_detail_bulk_move_remove.sql`이 먼저 배포되어 PR #266의 원본 두 파일이 미적용 상태로 남았다.

- `20261201174952_folder_name_length_30.sql`
- `20261202032330_folder_name_validation_and_csv_retry.sql`

두 파일은 폴더명 제약·트리거와 CSV 가져오기 RPC를 변경한다. PR #265의 상품 이동·제외 RPC와 변경 대상이 겹치지 않는다. 배포 스크립트는 정규화한 SHA-256과 PR #265 선행 버전의 적용 이력이 모두 일치할 때만 두 파일의 역순 적용을 허용한다.

CI의 `python3 scripts/validate_csv_migration_recovery.py --folder-name`은 두 원본 파일을 제외한 PR #265 이력을 임시 DB에 재현한다. 그 상태에서 원본 SQL을 실제 배포 스크립트로 복구하고 전체 pgTAP·lint·Advisors를 검증한다. CI 통과 후 사용자 지시에 따라 복구 PR #268을 팀원 승인 없이 병합한다. 새 develop 배포에서 두 버전의 적용을 확인한다.

### PR #277의 메모 마이그레이션 누락 복구

PR #274의 `20261210050109_bulk_delete_limit.sql`이 먼저 적용되어 `20261209130557_product_memos.sql`이 과거 순서의 미적용 파일로 남았다. 공유 개발 배포에서만 `--allow-product-memo-recovery`를 사용한다. 배포 스크립트는 선행 버전이 적용됐고 메모 원본의 정규화된 SHA-256이 일치하는 경우에 한해 누락된 버전을 적용한다.

CI의 `python3 scripts/validate_csv_migration_recovery.py --product-memos`는 실패 당시 순서를 임시 DB에서 재현한다. 메모 원본을 복구하고 `20261210054916_product_memo_byte_limit.sql`을 정상 순서로 적용한 뒤 전체 pgTAP·lint·Advisors를 검증한다. 새 develop 배포가 끝나면 두 버전의 원격 이력을 확인한다.

사용자 지시에 따라 복구 PR #284의 팀원 승인 예외는 해당 PR과 브랜치의 develop 병합 커밋에 한해 적용한다. CI가 통과한 병합의 새 배포 실행으로 복구한다.

## 실패했을 때

1. 저장소 Actions → 해당 실행 → 실패한 단계를 확인한다. 설정 값이 없으면 Environment에 등록한다.
2. 검증 실패는 코드를 수정해 새 PR을 승인·병합한다. 접속 정보 문제는 설정을 고친 뒤 해당 실행을 다시 실행한다.
3. 마이그레이션 적용 중 실패했다면 원격 이력과 오류를 확인한다. 성공한 이전 마이그레이션은 적용돼 있을 수 있으며, 전체 배포가 한 트랜잭션으로 롤백된다고 가정하지 않는다.
4. GitHub Actions의 `Re-run all jobs`로 다시 실행하면 해당 실행의 커밋을 다시 검증하고, 원격에 아직 적용되지 않은 마이그레이션만 처리한다. 이미 적용된 변경을 되돌리지는 않는다. 이전 커밋의 실행을 최신 배포 후 다시 실행하면 마이그레이션 이력 불일치로 중단될 수 있으므로 최신 실행을 사용한다.
5. 이전 `pull_request` 방식으로 실패한 실행은 재실행해도 변경된 트리거가 적용되지 않는다. 수정된 워크플로를 승인된 PR로 develop에 병합해 새 push 실행을 생성한다.
6. IPv6 오류로 실패한 기존 실행도 이전 연결 방식을 사용한다. `SUPABASE_DB_POOLER_HOST`를 먼저 등록한 뒤 이 수정 PR을 승인·병합해 새 실행을 확인한다. 실제 접속·dry-run 통과 전에는 배포 성공으로 간주하지 않는다.

수동 원격 배포가 필요한 예외는 담당자와 협의한다. 공유 DB를 초기화하는 `db reset --linked` 또는 원격 URL 대상 reset은 사용하지 않는다.

## 참고

- [Supabase: Managing Environments](https://supabase.com/docs/guides/deployment/managing-environments)
- [Supabase: Session pooler](https://supabase.com/docs/guides/database/connecting-to-postgres#shared-pooler-session-mode)
- [GitHub: push 이벤트](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#push)
- [GitHub: PR 이벤트의 Environment 보호 규칙 변경](https://github.blog/changelog/2025-11-07-actions-pull_request_target-and-environment-branch-protections-changes/)
