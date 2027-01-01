# DIGGIN DB 스키마 설계 기준

이 문서는 DIGGIN DB의 최종 설계와 구현 방식을 정리한다. DB 작업 절차는 `docs/DB_RULES.md`를 따르고, 무엇을 어떤 모양으로 만들지는 이 문서를 따른다.

- 설계 원본: FigJam '스키마 최종 · 2026.10.14' 영역 (25개 테이블, 관계선, enum, 핵심 규칙)
- 기준 명세: 기능명세서 2026.10.14 변경이력 및 RPT-005~006 2026.10.18 기준
- 구현 위치: `supabase/schemas/` (선언형 스키마, 실제 기준은 이 SQL 파일)
- 이 문서와 SQL이 다르면 SQL이 맞다. 설계를 바꾸면 SQL과 이 문서를 같은 PR에서 같이 고친다.

## 1. 진행 상황

| 영역           | 테이블                                                                                                                         | 상태                                                                        |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| 계정·MY        | profiles, nickname_banned_words, nickname_allowed_words, withdrawal_surveys, withdrawal_survey_monthly_counts, withdrawal_survey_stats_settings, withdrawal_survey_finalized_months, legal_policies, user_policy_consents, push_tokens | 구현 (#71)                                                                  |
| 폴더           | folders                                                                                                                        | 구현 (#71). 가입 시 나의 소장템을 만들어야 해서 먼저 넣었다                 |
| 아이템·CSV     | products, product_folders, import_jobs, import_failures                                                                        | products, product_folders 구현 (#78). import_*와 CSV 저장 구현 (#69)        |
| 커뮤니티       | posts, post_products, vote_responses, post_likes, comments, comment_likes, post_anon_numbers                                   | DB·조회 (#94), 작성·삭제 (#95), 투표 (#96), 댓글·좋아요 (#97)               |
| 신고·알림·운영 | reports, user_blocks, notifications, like_notification_log, post_like_notifications, admin_users, admin_actions, user_sanctions, moderation_requests    | 신고·차단 (#112), 운영·제재 (#114), 알림 생성·목록 (#104), Push 발송 (#131) |

## 2. 스키마를 public과 private으로 나눈 이유

```
public   앱이 테이블을 직접 읽는 곳. 본인 데이터만 RLS로 보인다.
private  API에 노출하지 않는 곳. 앱은 RPC로만 접근한다.
```

커뮤니티는 회원의 현재 프로필 닉네임을 작성자명으로 표시한다(#195). RLS는 행만 가리고 컬럼은 못 가리므로 작성자가 들어 있는 커뮤니티·신고·차단·운영 테이블은 계속 private에 둔다. 회원용 RPC는 `author_nickname`과 `is_mine` 등을 반환하지만 작성자의 UUID·이메일·프로필 사진은 공개하지 않는다. public.profiles의 본인 행만 조회하는 정책도 유지한다.

`config.toml`의 `[api].schemas`는 public, graphql_public만 노출한다. private은 노출 목록에 넣지 않는다.

## 3. 구현 패턴 (새 테이블·RPC를 만들 때 그대로 따른다)

이미 구현한 파일이 예시다. `supabase/schemas/profiles.sql`, `folders.sql`, `legal_policies.sql`, `push_tokens.sql`을 먼저 읽는다.

### 3-1. 테이블과 권한

- PK는 `bigint generated always as identity`. 사용자 id는 `auth.users`의 uuid를 그대로 쓴다.
- 모든 테이블에 RLS를 켠다. private 테이블도 켠다(이중 방어).
- 기본 권한을 믿지 않는다. 테이블마다 `revoke all on table ... from anon, authenticated;` 후 필요한 것만 grant한다. 컬럼 단위로 줄 수 있으면 컬럼 단위로 준다(예: folders는 `insert (name), update (name)`).
- private 테이블은 grant를 주지 않는다.
- 정책은 `to authenticated`와 소유자 조건을 함께 쓴다. `auth.uid()`는 `(select auth.uid())`로 감싼다.
- update 정책은 `using`과 `with check`를 둘 다 쓴다.
- 정책·FK에 쓰는 user_id 컬럼에는 인덱스를 둔다. 복합 unique가 앞 컬럼으로 user_id를 가지면 그걸로 충분하다.
- `updated_at`은 `private.set_updated_at()` 트리거로 갱신한다.

### 3-2. RPC

- 앱이 부르는 함수는 public에 얇은 래퍼를 두고(`security invoker`, `language sql`), 실제 로직은 private의 `security definer` 함수에 둔다.
- definer 함수는 전부 `set search_path = ''`, 함수 안에서 테이블 스키마를 명시하고, 첫 줄에서 `(select auth.uid())`가 null이면 `raise exception 'not_authenticated' using errcode = '42501'`.
- 관리자 RPC는 서비스 전용으로 검증한 actor/session을 받아 재검사한다(#114). 일반 앱 쓰기에는 `assert_account_access()`를, 직접 테이블·Storage 접근에는 `account_is_active()` 제한 정책을 적용해 정지 계정과 폐기된 세션을 차단한다. 본인 제재 안내 RPC만 미만료 JWT의 제한된 조회를 허용한다.
- 함수를 만들면 `revoke execute ... from public, anon` 후 필요한 역할에만 grant한다. 트리거 함수와 내부 함수는 authenticated에게도 주지 않는다.
- private 스키마는 authenticated에게 usage만 준다(래퍼와 check 제약이 private 함수를 부르기 때문).
- 오류 처리
  - 입력값 검증 결과처럼 화면에 문구를 띄울 실패는 오류 코드 문자열을 돌려준다. 예: `update_nickname`은 `length | whitespace | invalid_characters | profanity | impersonation | duplicate` 중 하나 또는 성공 시 null.
  - 잘못된 호출은 예외로 던진다. 인증 없음 `42501`, 잘못된 값 `22023`, 업무 규칙 위반 `P0001`(예: `folder_limit_reached`).

### 3-3. 글자 수와 문자열

- 폴더명은 앱에 고정된 `unicode-segmenter`와 같은 확장 자소 경계 규칙을 쓰는 `private.folder_name_within_limit(text, integer)`로 검사한다. 앱의 `trim()`과 같은 앞뒤 공백을 제거한 뒤 NFC로 정규화한다. 기존에 저장된 이름은 보존하고, 새 폴더와 이름 변경부터 적용한다. 라이브러리 버전 변경 시 `node scripts/generate-folder-grapheme-data.mjs`로 DB 속성 데이터를 갱신한다.
- 게시글·투표 질문·댓글은 `private.char_count(text)`로 센다. 👍🏻, 가족 이모지, 국기, 1️⃣ 같은 키캡을 1자로 센다.
- 상품명·브랜드명은 명세가 "NFC 정규화 후 문자 수"라서 `char_length`로 센다.
- 사용자 입력 문자열은 before insert/update 트리거에서 `normalize(btrim(...), NFC)`로 정리한다. 폴더의 `private.normalize_folder_name()`은 같은 트리거에서 글자 수도 검사한다.

### 3-4. 마이그레이션과 데이터

- 스키마 파일을 고치고 `npx supabase db schema declarative sync -f <이름> --no-apply`로 마이그레이션을 만든다. 마이그레이션을 손으로 쓰지 않는다.
- 데이터(버킷, 초기 행, 사전 데이터)는 선언형으로 표현되지 않는다. `npx supabase migration new <이름>`으로 파일을 만들어 직접 쓴다(예: `create_avatars_bucket`).
- pg_cron 작업은 스키마 파일에 `select cron.schedule('<고유 이름>', ...)`로 선언한다.

### 3-5. 테스트와 타입

- pgTAP 테스트는 `supabase/tests/*.test.sql`. 정상 접근과 함께 권한 없는 접근 차단을 반드시 넣는다.
- 테스트 사용자는 `insert into auth.users (id, email)`로 만들고, `set local role authenticated; set local request.jwt.claims = '{"sub": "<uuid>", "role": "authenticated"}';`로 그 사용자가 된다. 예시는 `supabase/tests/auth_my.test.sql`.
- 타입은 `npx supabase gen types --lang typescript --local > src/types/database.types.ts` 후 prettier로 정리해 커밋한다.

## 4. Enum

```
wish_level          high | medium | low                               (구현)
folder_kind         custom | owned                                    (구현)
post_type           post | vote
vote_choice         buy | not
report_target       post | comment
report_reason       abuse | spam | inappropriate | other | underage
report_status       received | reviewing | resolved | rejected
account_status      active | warning | community_restricted | suspended   (구현)
notification_type   vote_ended | post_commented | post_liked | comment_liked
import_status       processing | completed | failed                     (구현)
import_fail_reason  EMPTY_PRODUCT_NAME | EMPTY_PRODUCT_URL | INVALID_PRODUCT_URL | CSV_ROW_PARSE_ERROR | INVALID_PRODUCT_DATA | RESTRICTED_PRODUCT | FOLDER_LIMIT_EXCEEDED | FOLDER_SAVE_FAILED (구현)
withdrawal_reason   rarely_used | missing_feature | other_service | hard_to_use | frequent_error   (구현)
admin_role          operator | super_admin
```

report_reason의 앞 4개는 `src/components/modal/ReportModal.tsx`의 사유 순서와 같다. underage(만 14세 미만, AUTH-002~004)는 운영자가 영구 이용 중단·해제에만 쓰고 사용자 신고와 콘텐츠 조치에는 쓰지 않는다(#164). withdrawal_reason은 MY-006 선택지 5개 순서와 같다.

## 5. 구현된 영역 요약 (#71)

자세한 정의는 `supabase/schemas/`를 본다.

- 가입 트리거 `private.handle_new_user()`: auth.users insert 시 profiles(랜덤 닉네임)와 나의 소장템 폴더를 만든다.
- ONB-004(#249): `profiles.signup_completed_at`과 `claim_signup_completion()`으로 가입 완료 안내를 계정별 한 번만 선점한다. 인증·현재 세션·계정 상태를 확인한 뒤 본인 프로필의 null 값만 현재 시각으로 바꾸고 최초 호출만 true를 반환한다. 재로그인·재설치·다른 기기에서는 false이며 앱의 직접 변경은 금지한다. 전환 마이그레이션은 기존 회원을 처리 완료로 보정해 재노출을 막는다. 앱은 서버 미배포·통신 실패를 신규 가입으로 간주하지 않는다. 이 시각은 안내 선점 시각이며 필수 약관 동의 증빙이나 실제 화면 열람 완료 기록은 아니다. `is_new_user` 사전 조회도 함께 확인해, 구버전 앱에서 가입해 선점 기록이 없는 기존 계정도 신규로 안내하지 않는다.
- 랜덤 닉네임 `private.generate_nickname()`: 형용사 + 디기 + 숫자(예: 느긋한디기12). 형용사 40개(2~4자), 숫자 1~9999라 2~10자 안에 들어간다. 직접 변경과 같은 검사를 통과한 후보만 쓴다(AUTH-005).
- 닉네임 검사 `private.nickname_error()`: 글자 수 → 공백 → 특수문자·이모지 → 금칙어 → 사칭 → 중복(AUTH-008). 사칭 규칙은 명세 문구대로 함수에 있고, 금칙어는 `private.nickname_banned_words`, 오탐 보정은 `nickname_allowed_words`다. 둘 다 korcen(MIT) 목록 중 닉네임에 쓸 수 있는 형태(한글 완성형·영문 소문자·숫자)만 마이그레이션으로 넣었다(#120). 금칙어 단계는 커뮤니티 본문과 같은 `private.contains_community_profanity()`를 쓴다(#182). 사칭·중복 검사는 그대로 닉네임 전용이다.
- profiles: 앱은 본인 행 select만. 닉네임은 `update_nickname`, 이미지는 `set_avatar`, 제재 상태는 운영 API만 바꾼다.
- folders: 일반 폴더 이름은 NFC 정규화와 앞뒤 공백 제거 뒤 `private.folder_name_within_limit` 기준 1~30자(#263). 사용자별 이름 중복 금지, 일반 폴더 최대 50개(프로필 행을 잠근 뒤 센다), 나의 소장템은 만들기·고치기·지우기 불가. `last_added_at`은 상품을 담을 때 트리거로 갱신한다(#78).
- legal_policies(public, 비회원도 조회) / user_policy_consents(private): `get_pending_policies()`, `accept_policy(policy_id)`.
- 로그인 약관(#249): `account-restriction`의 `operation: login-consent`는 소셜 ID token 서명·issuer·audience·만료 검증 후 서비스 전용 `lookup_login_policy_status(provider, subject)`로 현재 시행 약관과 동의 필요 여부만 반환한다. 클라이언트가 준 UUID·이메일로 조회하지 않는다. 소셜 계정 선택 → 동의 필요 시에만 시트 → 필수 3개 확인 → Supabase 가입·인증 → 본인 전용 `complete_login_consent(terms_policy_id, privacy_policy_id, age_confirmed)` 순서다. 이 RPC는 현재 버전 ID를 재검사하고 프로필 행 잠금 안에서 필수 두 약관 이력과 `profiles.age_confirmed_at`을 저장한다. 기존 동의자는 이력을 덧쓰지 않고 확인만 한다. 재동의가 필요한 버전 변경·만 14세 이상 확인 누락·저장 실패를 건너뛰지 않는다. 동의 중 버전이 바뀌거나 저장이 실패하면 중간 세션을 로그아웃한다. 기존 계정의 동의를 추정하여 보정하지 않으므로 기록이 없던 회원은 한 번 동의해야 한다. 앱 전문과 일치하는 v1.1(2026.11.25) 정책을 등록하며 `document_url`은 해당 원문이 있는 불변 Git 커밋을 가리킨다. 재동의가 불필요한 새 버전은 과거 같은 종류의 동의를 인정하고, 재동의 대상인데 앱에 해당 전문이 없으면 업데이트를 안내한다.
- push_tokens: 등록은 `register_push_token(token, platform)`만(같은 토큰은 마지막 로그인 계정으로 옮김), 앱은 본인 토큰 select·delete.
- withdrawal_surveys(private, user_id 없음): 탈퇴 Edge Function이 service_role 전용 `record_withdrawal_survey(reasons, custom_text)`로만 쓴다. 직접 작성은 앱 화면처럼 조합 이모지를 1자로 세(`private.char_count`, Edge는 grapheme) 100자까지 받는다.
- withdrawal_survey_monthly_counts(private, #305, MY-007·ISS-144): 탈퇴 설문 월간 집계. `(month, item, count)` 행으로 쌓는다. month는 KST 달력 월의 1일, item은 `responses`(응답 수)·`selections`(선택 수)·`custom_text`(직접 작성 수)·withdrawal_reason 값(사유별 선택 수)이다. `record_withdrawal_survey`가 원본을 저장하면서 해당 월 건수를 바로 더해, 30일 원본 삭제와 순서를 맞출 필요가 없다. 직접 작성 내용과 일·주 단위 건수는 남기지 않는다. 기준값은 `withdrawal_survey_stats_settings.min_monthly_responses`(처음 3, 분기마다 재검토)이고, 진행 중인 달은 건수를 모두 쌓았다가 달이 끝난 뒤 응답 수가 기준보다 적으면 응답 수만 남긴다. 판정을 마친 달은 `withdrawal_survey_finalized_months`에 기록하고, 매일 작업은 끝났지만 기록이 없는 달만 판정한다. 기준값을 나중에 올려도 확정한 달은 지우지 않고, 작업이 빠진 달은 다음 실행에서 처리한다. 확정은 `finalize_withdrawal_survey_months()`가 한다. 배포 시점에 남아 있던 원본은 마이그레이션에서 원본 저장을 잠근 채 최초 1회 집계하고, 끝난 달도 그때 바로 확정했다. 조회는 Supabase SQL Editor에서 직접 한다.
- Storage avatars 버킷: 비공개, WebP, 512KB 이하, 경로 `{user_id}/파일명`, 본인 폴더만 select·insert·update·delete.
- 카카오 프로필 이미지(AUTH-006)는 URL로 두지 않고 신규 가입 때 앱이 받아 avatars에 512 WebP로 복사한다(`set_avatar`). 카카오에서 사진을 바꾸거나 지워도 앱 사진이 깨지지 않는다.

## 5-1. 구현된 영역 요약 (#78 아이템)

- products: 앱은 본인 상품 select·delete, update는 name·brand·price·wish_level만. 링크·대표 이미지는 고칠 수 없다(PDT-006). 만들기는 `save_product`로만. CSV 상품의 비어 있는 이미지만 `fill_product_image`로 한 번 채운다.
- 제한 상품(#157): `restriction_labels text[]`에 확인 가능한 카테고리·연령 표시를 저장하고 앱에는 해당 열의 수정 권한을 주지 않는다. `save_product`의 마지막 선택 인자 `product_restriction_labels`는 기본값 `{}`라 이전 앱 호출과 호환된다. `private.is_restricted_product`가 상품명·표시를 NFKC/소문자/공백 제거 후 출시용 키워드의 부분 문자열로 검사한다. 저장 RPC와 INSERT/UPDATE 트리거가 `restricted_product`로 거부하고 CSV는 `RESTRICTED_PRODUCT` 실패 행만 제외한다. 기존 상품은 소급 삭제하지 않는다. 카테고리·연령 표시는 원문 전체를 먼저 검사한 뒤 최대 10개·각 100자(NFC 코드포인트)만 저장한다. 앱은 상한 밖에서 발견한 금지어도 짧은 키워드로 보존해 이름 수정으로 검사를 우회하지 못하게 하고, DB 트리거는 직접 RPC·CSV 호출에도 같은 저장 상한을 적용한다. PM 확인으로 단독 `19`·`술`은 제외해 `1954`·`2019`·`미술`을 허용하되 `19금`·`19세`·`19+`·`18+`·`주류`·`소주` 등의 구체적 키워드는 유지한다. 표시에 없거나 수집되지 않은 성인 상품을 완전히 판별하지는 못한다.
- 입력 검사 `private.product_input_error(url, name, brand, price)`: `invalid_url | name_required | name_too_long | brand_too_long | invalid_price` 중 하나 또는 null. 저장과 CSV 가져오기가 같은 함수로 검사한다. 상한을 넘는 자동 추출·CSV 값은 호출하는 쪽이 잘라서 넘긴다.
- 정규화 트리거: 링크는 앞뒤 공백 제거, 상품명·브랜드는 NFC + 앞뒤 공백 제거, 빈 브랜드는 null.
- `save_product(url, name, brand?, price?, image_url?, wish_level?, folder_ids?)` → `(product_id, is_duplicate)`. 같은 링크면 저장하지 않고 기존 상품 id와 `is_duplicate = true`를 돌려준다(SAVE-012). 입력 오류는 `22023` 예외(메시지가 위 오류 코드). 나의 소장템을 같이 고르면 위시레벨을 비운다.
- `fill_product_image(target_product_id, product_image_url?)` → 저장된 image_url (#200): CSV 상품 이미지를 앱이 기기에서 읽어 한 번만 채운다. 본인 상품이고 `image_url`과 `image_checked_at`이 모두 null일 때만 바꾸며, 주소는 https·2048자 이하만 받는다(`invalid_image_url`). 이미지를 못 찾았으면 인자 없이 불러 시도 시각만 남긴다. 이미 채웠거나 시도한 상품은 바꾸지 않고 현재 값을 돌려주며, 남의 상품은 `product_not_found`(42501), 이용 중단 계정은 `assert_account_access`로 막는다.
- `set_owned(product_id, is_owned, keep_other_folders = true, new_wish_level?)`: 소장 추가 시 위시레벨을 비우고 나의 소장템에 담는다. `keep_other_folders = false`면 다른 폴더에서 뺀다(MSG-PDT-009). 해제할 때 `new_wish_level`을 안 넘기면 위시레벨 미선택(null)으로 둔다(10/17 결정, PDT-008 필수 여부는 PM 확인 중).
- `set_product_folders(product_id, folder_ids)`: 폴더 관리 시트의 최종 선택을 한 트랜잭션으로 반영한다. 상품 행을 잠그고, 내 폴더가 아니면 `folder_not_found`로 아무것도 바꾸지 않는다. 나의 소장템이 바뀌면 `set_owned` 규칙을 따른다.
- `add_products_to_folders(target_product_ids, folder_ids)`: ALL에서 선택한 아이템을 선택한 폴더에 한 번에 추가한다(#261). 기존 소속을 유지하고 이미 담긴 관계는 건너뛴다. 요청 전체를 검증해 내 상품이나 내 폴더가 아닌 항목이 하나라도 섞이면 전부 거부한다. 나의 소장템을 선택하면 위시레벨을 비운다.
- `move_products_to_folder(target_product_ids, source_folder_id, target_folder_id, keep_other_folders?)`: 폴더 상세에서 선택한 아이템을 다른 폴더 1개로 옮긴다(#264, FLD-013). 원래 폴더에 남아 있는 상품만 옮기고(다른 기기에서 이미 빠진 상품은 건드리지 않음), 원래 폴더 관계만 지우고 다른 소속은 유지하며, 대상 폴더에 이미 있던 관계는 담은 시각을 유지한다. 같은 폴더로는 옮길 수 없고(`invalid_folder_selection`), 내 상품·폴더가 아니면 전부 거부한다. 나의 소장템으로 옮길 때 다른 일반 폴더에도 든 상품이 있는데 `keep_other_folders`가 없으면 `keep_other_folders_required`(P0001)로 되묻고, false면 일반 폴더에서도 뺀다. 위시레벨은 비우고(소장 직전 값은 owned_previous_wish_level에 남김), 나의 소장템에서 옮기면 소장 해제되며 위시레벨을 되돌린다. 실제로 옮긴 개수를 돌려준다.
- `remove_products_from_folder(target_product_ids, folder_id)`: 폴더 상세에서 선택한 아이템을 그 폴더에서만 뺀다(#264, FLD-014). 상품과 다른 폴더 소속은 유지하고, 나의 소장템이면 소장 해제되며 위시레벨을 소장 직전 값으로 되돌린다(FLD-014 2026.12.09). 실제로 뺀 개수를 돌려준다. 한 번에 100개를 넘으면 `bulk_limit_exceeded`(22023)로 전체를 거절한다(#270, ISS-153).
- `delete_products(target_product_ids)`: ALL·상품 상세·폴더 상세(ALL 탭 및 모든 폴더에서 삭제)에서 고른 본인 상품을 지운다(#270). `security invoker`라 기존 본인 상품 삭제 RLS를 그대로 쓴다. 이미 지워졌거나 다른 회원의 상품이 하나라도 섞이면 `product_not_found`(22023)로 전체를 되돌린다(ISS-152 전부 성공 또는 전부 미반영). 빈 선택·빈 ID는 `invalid_product_selection`, 100개 초과는 `bulk_limit_exceeded`(22023)로 거절하고 지운 개수를 돌려준다. 이전 앱 버전 호환을 위해 products 직접 delete 권한은 아직 남겨 두었다.
- product_folders: 앱은 일반 폴더만 직접 담기(insert)·빼기(delete). 나의 소장템은 서버 RPC에서 처리한다. 담으면 `folders.last_added_at`을 담은 시각으로 바꾸고, 빼도 되돌리지 않는다.
- 메모(PDT-010·011): `private.product_memos`는 상품당 한 행이다. 앱은 인증·계정 상태·상품 소유권을 확인하는 `get_product_memo`, `set_product_memo`, `delete_product_memo`를 호출한다. 저장 시 줄바꿈을 LF로 통일하고 NFC로 정규화한다. 줄바꿈을 제외하고 사용자 인식 문자 500자까지 허용하며 공백만 있는 내용은 거부한다. 원본과 정규화된 본문은 각각 최대 32 KiB(32,768바이트)다. 저장 RPC는 정규화와 상품 잠금 전에 원본 크기를 검사하고, 초과하면 `invalid_product_memo`(`22023`)를 반환한다. 테이블 제약도 저장 본문에 같은 바이트 상한을 적용한다. 상품 또는 계정이 삭제되면 메모도 함께 삭제된다.
- 소장템 상품에 위시레벨을 넣거나, 위시레벨 있는 상품을 소장템에 담으면 `owned_product_wish_level`(P0001)로 막는다.

## 5-2. 구현된 영역 요약 (#69 CSV 저장)

- `import_csv(request_id uuid, import_plan jsonb)`는 본인 상품·폴더·관계를 저장하고 실제 성공 수·제외 상품·폴더 연결 경고를 반환한다. CSV 파싱은 앱에서 하고 상품 입력·URL 중복·계정·폴더 한도는 서버에서 다시 검사한다.
- `csv-import` Edge Function은 검증한 JWT의 사용자·세션 ID를 유지한 authenticated 역할로 기존 RPC를 단일 트랜잭션에서 실행한다. `diggin.csv_progress=on`인 전용 연결에만 내부 `private.report_csv_import_progress`가 실제 처리 건수를 NOTICE로 보낸다(약 1% 간격, 완료 미포함). 함수는 앱 역할에 직접 실행 권한을 주지 않는다. Edge는 NOTICE를 NDJSON 진행 이벤트로 전달하고 COMMIT 후에만 결과를 전송한다. 서버 저장·기록·재시도 원자성은 유지하며 진행률용 테이블이나 쓰기 권한은 추가하지 않는다.
- CSV로 생성한 폴더는 `folders.csv_source_name`에 원본 버킷명을 보존하고 다음 Import에서 우선 재사용한다. 표시 이름을 바꿔도 원본 매핑은 유지하고 삭제하면 함께 사라진다. 보존된 원본이 없으면 기존 일반 폴더명과 정확히 일치할 때 재사용한다. CSV 신규 폴더명은 번호를 포함해 최대 30자다. 조회 이후의 충돌은 서버가 `40001`로 취소해 최신 목록으로 다시 계산하게 한다. 프로필·기존 상품·폴더를 잠가 동시 생성과 소장 처리를 보호한다.
- 상품은 저장하면서 `saved_at`에 CSV 등록일을 넣는다. 서버는 미래 날짜·유한하지 않은 날짜를 `INVALID_PRODUCT_DATA`로 제외한다. 중복 URL은 기존 정보를 유지하고 폴더·소장 관계만 추가한다. 선택 가격이 DB 정수 범위를 넘으면 가격만 null로 저장한다. 원화 판별 규칙은 미완료라 실사용 경로의 가격은 모두 null이다.
- 새 일반 폴더가 50개 한도를 넘으면 관계 실패로 기록하고 상품은 ALL에 남긴다. 이미 있는 폴더에는 한도와 관계없이 연결한다. 소장 Y는 `private.set_owned`를 재사용한다.
- 한 요청의 저장과 완료 결과는 같은 트랜잭션이다. 같은 계정·`request_id` 재시도는 최초 완료 결과를 반환하므로 응답 유실로 폴더를 다시 만들지 않는다. 앱은 `import_jobs`, `import_failures`에서 본인 기록 select만 가능하다.
- 파싱 실패·상품 검증 실패와 폴더 관계 경고를 `import_failures`로 구분해 기록한다. 폴더 경고는 작업의 상품 실패 수에 더하지 않는다. 큰 CSV 처리를 위해 public RPC에만 `statement_timeout = '60s'`를 둔다.

## 6. 도메인별 테이블 설계

컬럼 옆 설명은 제약과 근거 명세다. FigJam 최종본과 같다.

### 6-1. 아이템·CSV (public)

```
products
  id          bigint identity PK
  user_id     uuid not null, FK profiles on delete cascade
  url         text not null, check ~* '^https://'      SAVE-017, 10/14 HTTPS만
  name        text not null, NFC·trim 후 1~100자       SAVE-005·010
  brand       text null, NFC·trim 후 0~30자, 빈 값은 null
  price       integer null, >= 0                      null = 정보 없음, 0 = 직접 입력한 0원
  image_url   text null                               null = Placeholder, 저장 후 변경 불가(CSV 상품은 fill_product_image로 한 번 채움)
  image_checked_at timestamptz null                   이미지를 읽어 본 시각. 링크 저장은 저장 시각, null = 아직 시도하지 않은 CSV 상품. 컬럼 추가 전 상품은 saved_at = created_at(링크·직접 입력)이면 created_at으로 채움
  wish_level  wish_level null                         나의 소장템 상품은 null
  owned_previous_wish_level wish_level null          소장 직전 위시레벨. 해제하면 wish_level로 되돌리고 비움(PDT-008·FLD-014, #279)
  saved_at    timestamptz not null default now()      CSV는 등록일
  source      text null, direct·share·community·import  저장 출처(ISS-146, #278). 컬럼 추가 전 상품·이전 버전 앱 저장은 null(분석에서 unknown)
  created_at, updated_at
  unique (user_id, url), unique (id, user_id), index (user_id, saved_at desc, id desc)

folders (CSV 추가 컬럼)
  csv_source_name text null, unique (user_id, csv_source_name)
  null = 직접 생성 또는 원본을 보존하지 않은 기존 폴더
  값이 있으면 custom만 허용, NFC·trim된 비어 있지 않은 원본 버킷명
  앱은 본인 폴더에서 select만 가능하며 이 컬럼의 insert/update는 RPC만 수행

product_folders
  product_id, folder_id  PK
  user_id     uuid not null
  created_at  timestamptz not null default now()
  FK (product_id, user_id) → products(id, user_id) on delete cascade
  FK (folder_id, user_id)  → folders(id, user_id) on delete cascade
  index (folder_id, created_at desc)

import_jobs
  id bigint identity PK, user_id FK profiles on delete cascade,
  request_id uuid not null, unique (user_id, request_id), unique (id, user_id),
  status import_status default 'processing', result jsonb null,
  total_count, success_count, failed_count, duplicate_count (integer default 0),
  started_at timestamptz default now(), finished_at timestamptz null
  완료 시 total_count = success_count + failed_count + duplicate_count

import_failures
  id bigint identity PK, job_id, user_id FK profiles on delete cascade, row_number integer >= 2,
  FK (job_id, user_id) → import_jobs(id, user_id) on delete cascade,
  product_name text null, source_folder_name text null, reason import_fail_reason,
  index (job_id), index (user_id)
```

- products 앱 grant: select, delete, update(name, brand, price, wish_level). insert는 RPC `save_product`로만(상품과 폴더 관계를 한 트랜잭션에, 중복 URL이면 기존 id 반환). `save_product`의 마지막 선택 인자 `product_source`로 저장 출처를 받고(앱 저장 direct·share, 게시글 아이템 저장 community), CSV 가져오기는 import로 넣는다. 기본값 null이라 이전 앱 호출과 호환되며, 중복 저장은 처음 출처를 바꾸지 않는다. 앱은 출처를 고칠 수 없다.
- 상품명·브랜드 초과: 직접 입력·수정은 거부, 자동 추출·CSV는 상한까지 자른다(이모지 중간에서 자르지 않음).
- 소장할 때(`set_owned`, 폴더 관리, ALL 일괄 담기) 소장 직전 wish_level을 owned_previous_wish_level에 남기고 비운다. 나의 소장템 관계가 지워지면 경로와 무관하게 `product_folders_restore_wish_level` 트리거가 그 값으로 되돌린다(#279). `set_owned`로 해제하며 새 위시레벨을 넘기면 그 값이 우선한다. 앱은 owned_previous_wish_level을 고칠 수 없다.
- 나의 소장템에 든 상품에 wish_level을 넣으면 트리거로 막는다. 단건 소장 추가·해제는 `set_owned`, ALL의 일괄 소장 추가는 `add_products_to_folders`로 처리한다(PDT-008, #261).
- product_folders insert 시 folders.last_added_at을 now()로 갱신하고, 빼거나 지워도 되돌리지 않는다(FLD-001 "상품 삭제는 순서를 바꾸지 않는다"). 많이 담은 순은 관계 개수로 센다.
- 복합 FK라 남의 폴더에 내 상품을 넣는 행은 DB가 거부한다.
- 보존된 CSV 원본 버킷명이 있으면 현재 표시 이름으로 재사용하고, 없으면 원본 버킷명이 기존 일반 폴더명과 정확히 같을 때 재사용한다. 반복되는 같은 원본 버킷명은 하나의 폴더에 담는다. 신규 이름의 최초 후보는 공백을 포함한 앞 30자다. 후보가 기존 폴더나 다른 버킷에 배정된 이름과 겹치면 2부터 가장 작은 사용 가능 번호를 붙이고, 번호까지 포함해 30자 이내로 맞춘다(IMP-008). CSV로 새로 만든 폴더의 원본명은 `csv_source_name`에 저장한다. 과거에 원본을 보존하지 않은 긴 버킷명은 추측해 연결하지 않는다. 직접 만든 일반 폴더와 CSV가 만든 일반 폴더를 합해 계정당 50개이며 나의 소장템은 제외한다. 기존 폴더 재사용은 한도와 무관하게 허용하고, 새로 만들 수 없는 버킷의 상품은 ALL에만 저장한다.

### 6-2. 커뮤니티 (전부 private, 앱 grant 없음)

#### #94 구현된 읽기 기반

`supabase/schemas/community.sql`에 posts, post_products, vote_responses, post_likes, comments, post_anon_numbers와 조회 제외에 필요한 user_blocks, reports를 구현했다. 전부 RLS를 활성화하고 앱 역할의 테이블·시퀀스 직접 접근을 회수한다. 작성·정책 동의·삭제는 아래 #95 구현을 따른다. 투표는 아래 #96, 댓글·좋아요는 #97 구현을 따른다. 운영·제재는 #114, 알림은 후속 작업이다. hidden_at/deleted_at과 운영자 hidden_by FK를 구현했다.

- `get_community_feed(feed_type = 'all', after_created_at?, after_id?)`: 일반글·투표글 통합 또는 투표글만 최신순 20개를 반환한다. `(created_at, id)` 커서로 같은 시각의 글·앞쪽 신규 삽입에도 중복 페이지를 방지한다. 비회원은 첫 줄 본문과 Snapshot 이미지만 받으며 상품명·브랜드·가격·원본 링크·집계·본인 여부는 받지 않는다. 페이지 경계용 id/type/created_at은 포함한다.
- `get_community_post(target_post_id)`: 회원만 상세 Snapshot과 개수를 조회한다. 삭제·숨김·없는 글·차단한 작성자의 글 또는 내가 신고한 해당 글은 null이다. 회원 피드·상세·내 활동은 공통 `community_post_json`에서 작성자 UUID 대신 `author_nickname`과 `is_mine`을 반환한다. 비회원 미리보기에는 닉네임을 반환하지 않는다.
- `get_community_comments(target_post_id, after_created_at?, after_id?)`: 동일한 게시글 접근 조건을 확인한 뒤 오래된 순 20개를 반환한다. 댓글도 삭제·숨김·작성자 차단과 해당 댓글 신고를 제외한다. UUID 없이 `author_nickname`과 글쓴이/본인/탈퇴 여부를 반환한다. 탈퇴 사용자 본문·닉네임은 항상 null이다. `anon_number`는 구버전 앱 호환용으로만 유지한다.
- 답글(CMT-09, #237): 원 댓글만 20개씩 페이지로 자르고, 각 원 댓글의 `replies`에 보이는 답글을 오래된 순으로 모두 넣는다. 커서는 원 댓글 기준이고 이전 앱은 `replies`를 무시한다. 원 댓글이 삭제·숨김되거나 작성자 차단·신고로 빠지면 그 답글도 목록과 `comment_count`에서 빠진다(`community_comment_listed`). `comment_count`는 보이는 원 댓글과 답글을 모두 센다. 답글은 게시글 작성자가 아니라 원 댓글 작성자에게만 "내 댓글에 답글이 달렸어요." 알림을 보낸다(아래 알림 참고).
- 댓글 조회·등록·수정 JSON은 활성 `private.admin_users`에 등록된 작성자 여부를 `is_operator`로 반환하고, 투표글에서는 해당 댓글 작성자의 현재 투표 선택을 `vote_choice`(`buy`/`not`/null)로 반환한다(#227). 관리자 UUID·이메일·역할이나 전체 투표자 명단은 공개하지 않는다. 관리자 비활성화·투표 변경은 다음 댓글 조회에 반영되며, 탈퇴한 작성자는 false/null이다. 앱은 운영자 라벨을 우선 표시하고, 나머지 댓글에는 투표 선택이 있을 때 BUY/NOT을 표시한다. 활성 운영자의 댓글에는 신고·차단 메뉴를 숨기고 본인 댓글의 수정·삭제 메뉴는 유지한다(#229). 기존 `(나)`·`(글쓴이)` 구분은 유지한다. 집계 공개 조건은 바꾸지 않는다.
- 투표 집계는 참여자·작성자에게 공개하고, 마감 후에는 미참여 회원에게도 공개한다(2026-10-20 사용자 확정). 진행 중 미참여 회원의 집계는 null이다. 비회원에게는 항상 집계를 반환하지 않는다. `server_now`와 `ends_at`을 내려 기기 시각으로 마감을 판정하지 않는다.
- 정지 계정과 유효하지 않은 JWT 사용자 접근을 차단한다. 커뮤니티 제한 계정은 조회 가능하다. 내부 `assert_can_write_community()`는 인증·제재 만료를 검사하며 후속 쓰기 RPC가 재사용한다. 앱에는 직접 실행 권한을 주지 않는다.
- definer 구현은 private, invoker 래퍼는 public이다. 비회원 피드 래퍼에 필요한 private 스키마 usage와 피드 함수 execute만 anon에 허용하고 원본·내부 helper·상세·댓글 권한은 주지 않는다.
- 커뮤니티 기능 연결: 작성·삭제·정책 동의는 #95, 투표 참여는 #96, 댓글·좋아요는 #97, 상품 저장은 #98, 내 활동은 #99에서 연결했다. 신고·차단 쓰기는 #112, 운영·제재는 #114에서 연결했으며 알림은 후속 작업이다.

마이그레이션은 로컬 Docker가 없는 환경에서 PR의 임시 CI가 CLI 2.120.0 `db schema declarative sync -f community_read --no-apply`로 생성한 artifact를 검토해 추가했다. 같은 임시 DB에서 전체 마이그레이션·pgTAP·lint·Advisors와 타입 생성을 수행했으며 생성용 워크플로는 최종 변경에서 제거한다. 이후 검증은 공통 DB 배포 워크플로를 따른다.

#### #95 구현된 작성·정책 동의·삭제

- `profiles.community_policy_agreed_at timestamptz null`: 계정별 최초 커뮤니티 동의 시각. 본인만 조회하고 앱의 직접 UPDATE는 허용하지 않는다. 기존 약관·개인정보 처리방침 동의와 별도로 관리한다.
- `agree_community_policy()`: 인증·커뮤니티 쓰기 제한 검사 후 서버 시각을 저장한다. 이미 동의했다면 최초 시각을 보존한다. 일반 게시글 편집기는 동의 여부 조회·저장에 성공한 뒤에만 표시한다. 최초 필수 동의는 DGL-006의 일반글 진입에 적용하며 투표 진입에 추가 강제하지 않는다.
- `create_post(post_kind, post_content, product_ids, request_id) → text`: 인증·제재, NFC 정규화 후 공백 제외 5~50자, 중복 없는 본인 상품(일반글 1~4개·투표글 1개), 일반글 정책 동의를 검증한다. 앱과 DB가 NBSP·전각 공백을 포함한 같은 공백 집합을 제외한다. 줄바꿈은 CRLF·CR을 LF로 바꾸고, 연속된 빈 줄(공백만 있는 줄 포함)은 빈 줄 하나로 줄여 저장한다. 앱 입력도 같은 기준으로 줄인다(BUG-092, #194). 상품 행을 id 순으로 잠근 뒤 선택 순서대로 이미지·이름·브랜드·가격·URL을 Snapshot에 복사한다. 글과 Snapshot은 한 트랜잭션이며 원본 상품 수정·삭제 후에도 유지한다. 투표 종료 시각은 서버 생성 시각 +24시간이다.
- `posts.creation_request_id uuid`와 `(author_id, creation_request_id)` unique로 응답 유실 후 같은 등록 요청을 재시도해도 기존 글 id를 반환한다. 앱은 같은 본문·첨부로 재시도할 때 키를 유지하고 내용을 바꾸면 새 키를 사용한다. 글 id는 bigint 정밀도를 잃지 않도록 문자열로 반환한다.
- `delete_community_post(target_post_id)`: 인증된 본인 글만 잠근 뒤 글·댓글을 soft delete하고 투표 응답은 실제 삭제한다. 재시도는 안전하며 원본 ALL 상품은 변경하지 않는다. RPT-006 최신 기준에 따라 커뮤니티 작성 제한 중 본인 글 삭제도 차단한다. 후속 댓글·투표 쓰기 RPC도 부모 글 행을 먼저 잠그고 삭제 여부를 검사해야 삭제와의 경합을 막을 수 있다.
- 작성 후 수정·이미지 교체 API는 제공하지 않는다. 등록·삭제 성공 시 `community` 캐시 전체를 무효화한다. 후속 내 활동 조회도 이 키 아래에 둔다.
- 작성 이탈 확정 시 초안을 폐기한다. 상품 상세로 돌아갈 대상이 없는 DIGGLE 직접 진입은 DIGGLE로 복귀한다(사용자 확인, 2026-10-19). 이어 쓰기는 본문·첨부를 유지한다.
- 기준: [최신 기능명세](https://docs.google.com/spreadsheets/d/1Q7K3St6Kl0jSTVTvoBYdSzdioU4xfd0dXI_NpNYZ2fQ/edit?gid=1996326967)의 DGL-004~010·013, VOTE-001~003·012, SYS-006. 정책 Banner 문구와 읽기 전용 보기도 동일 기준으로 연결한다.
- 마이그레이션은 CLI 2.120.0 선언형 sync로 생성했다. 임시 로컬 DB에서 전체 이력 reset·pgTAP·lint·Advisors를 검증하며 공유 DB는 변경하지 않는다.

#### #96 BUY·NOT 참여·변경·결과·마감

- `set_community_vote(target_post_id, vote_option)`는 `buy`/`not`만 받고 서버의 게시글 JSON을 반환한다. 사용자는 JWT에서 결정하며 원시 응답·작성자 UUID는 공개하지 않는다. 최초 참여는 insert, 다른 선택은 기존 행 update, 같은 선택은 시각·행을 변경하지 않는다. 계정당 한 표를 unique로 보장한다.
- #97의 부모 글 잠금과 공통 가드로 삭제·숨김·차단/신고·제재를 검사한다. 작성자 본인 참여는 `own_vote`, 마감은 `vote_closed`로 거부한다. 잠금을 얻은 뒤 `clock_timestamp()`로 마감을 다시 판정하므로 트랜잭션 시작 시각이 마감 전이어도 늦은 저장은 차단한다.
- 결과 공개: 진행 중 참여자와 작성자, 마감 후 미참여 회원에게 공개한다(2026-10-20 사용자 확정). 피드·상세가 같은 직렬화 함수를 사용한다. 진행 중 미참여자와 비회원에게 집계 우회 조회를 허용하지 않는다.
- 앱은 저장 성공 응답으로 선택·집계를 같은 화면에 반영한다. 실패하면 기존 선택·결과를 유지하고 SYS 오류를 안내한다. 같은 선택·연타·비회원·마감 요청을 막으며 작성자는 결과 바를 누르면 참여 불가 Toast를 받는다.
- 마감 시점·앱 복귀·성공한 투표 후 community 캐시를 갱신한다. 최종 결과 조회 실패 시 기존 결과를 유지한다. 계정 변경·화면 이탈 뒤 늦은 응답은 새 캐시에 적용하지 않는다.
- 마감 알림 연동 계약: 서버 `ends_at`이 도달한 삭제·숨김 아닌 투표에 대해 `vote_ended:{post_id}` 키로 작성자에게 한 번만 알린다. 수신자는 서버에서 결정한다. 실제 이벤트 저장·스케줄·Push 발송은 알림 작업에서 구현하며 앱 타이머가 알림을 만들지 않는다. 알림 담당자 확인이 필요하다.
- 검증: pgTAP의 권한·공개 범위·마감·중복·변경 검사와 `scripts/check_vote_concurrency.py --container supabase_db_diggin-96`의 실제 동시 참여·잠금 대기 마감 검사를 사용한다.

#### #97 댓글·익명번호·좋아요

- `create_comment(target_post_id, comment_content, request_id, parent_comment_id?)` / `update_comment(target_comment_id, comment_content)`는 작성자 UUID 없이 조회와 같은 댓글 JSON(`parent_id` 포함)을 반환한다. `parent_comment_id`를 주면 답글이며, 같은 글의 보이는 원 댓글에만 달 수 있다(아니면 `comment_not_found`). 답글에 답글은 `invalid_reply_target`으로 거부한다. 같은 `request_id`를 다른 원 댓글이나 원 댓글 작성에 재사용하면 `invalid_request_id`다. 답글 수정·삭제·신고·차단은 댓글 RPC를 그대로 쓴다. `delete_comment(target_comment_id)`는 본인 댓글을 soft delete한다. 수정은 같은 본문도 허용하며 `updated_at`만 갱신하고 정렬용 `created_at`은 보존한다.
- 댓글 본문은 NFC·CRLF/CR → LF 정규화 후 사용자 인식 문자 1~150자다(#227). 공백·줄바꿈도 세며 공백만 있는 본문은 거부한다. 앱은 초과 입력을 유지하되 전송을 막는다. 등록된 댓글을 표시할 때는 연속된 줄바꿈·공백을 한 칸으로 합치고 앞뒤 공백을 제거하며, 저장·수정용 원문은 유지한다. HTTP(S)로 해석 가능한 URL만 외부 링크로 만든다. 작성·수정은 같은 제한을 사용한다. 서버 마이그레이션을 먼저 반영한 뒤 앱을 배포하며, 기존 30자 제한 앱은 계속 사용할 수 있다.
- 모든 댓글·좋아요 쓰기는 `private.lock_community_post_for_write()`로 인증·제재를 확인하고 부모 글 행을 잠근 뒤 변경한다. 글 삭제도 같은 행을 먼저 잠그므로 삭제 후 댓글이나 좋아요가 추가되는 경합을 막는다. 삭제·숨김·차단/신고로 접근할 수 없는 글은 쓰기도 허용하지 않는다. 댓글 수정·삭제는 글쓴이에게도 타인 댓글 권한을 주지 않는다.
- `post_anon_numbers`는 구버전 앱 호환을 위해 최초 댓글 때 할당하고 같은 글에서 유지한다. 부모 글 잠금 안에서 `next_anon_number`를 올리므로 동시 참여에도 중복 번호가 없다. 글쓴이는 번호를 소비하지 않는다. 새 앱은 이 번호 대신 프로필 닉네임을 표시하며 본인·글쓴이·탈퇴 라벨과 본문 비공개는 조회 계약을 따른다.
- `comments.creation_request_id`와 `(author_id, creation_request_id)` unique로 응답 유실·동시 재시도에 같은 댓글을 반환한다. 다른 게시글로 키를 재사용하면 거부한다. 앱은 성공한 댓글을 서버 페이지와 중복 없이 합치며 서버 커서를 바꾸지 않는다. 등록 후 새 댓글까지 남은 페이지를 읽고 이동하고, 실패한 조회는 댓글 영역에서 재시도한다.
- `set_community_like(target_post_id, is_liked)`는 일반글에만 적용하고 `{is_liked, like_count}`를 반환한다. 본인 글 좋아요 등록은 `own_post_like`(42501)로 거부하고, 취소는 예전에 눌러 둔 좋아요를 지울 수 있게 허용한다(BUG-074). 계정당 한 행이며 원하는 상태를 지정하므로 재시도해도 토글되지 않는다. 댓글 작성과 독립적으로 실행하며 앱의 낙관적 아이콘·개수는 실패 시 원상 복구한다.
- `set_comment_like(target_comment_id, is_liked)`(LIKE-004, #237)는 일반글·투표글·공지의 댓글과 답글에 적용하고 `{is_liked, like_count}`를 반환한다. 목록에 보이는 댓글에만 누를 수 있고(`comment_not_found`), 본인 댓글은 `own_comment_like`(42501), 댓글을 닫은 공지는 `notice_comments_closed`로 거부한다. 취소는 안 보이게 된 댓글에서도 허용한다. 기간 제한 중에는 글 좋아요처럼 막는다. 알림은 보내지 않는다. 댓글 JSON에 `like_count`, `is_liked`를 담는다.
- 등록·수정·삭제·좋아요 성공은 `community` 캐시를 갱신한다. 후속 내 활동도 같은 키 아래에 두어 함께 갱신한다. 계정이 바뀌거나 화면을 떠난 후 도착한 응답으로 새 계정의 초안·캐시를 변경하지 않는다.
- 알림 연동 계약: 댓글 등록 성공 트랜잭션에서 `comment:{comment_id}`를 이벤트 키로 사용하고 본인 댓글은 알리지 않는다. 수정·삭제·재시도는 새 등록 이벤트가 아니다. 좋아요 알림은 `(post_id, actor_id)`를 `like_notification_log`에 최초 한 번 기록하는 계약이며 취소·재등록으로 다시 발송하지 않는다. 수신자는 서버가 글에서 결정하고 UUID를 앱에 반환하지 않는다. 알림 테이블·실제 이벤트 저장·Push 발송은 알림 작업에서 이 RPC에 연결한다.
- 로컬 검증: 전체 pgTAP, DB lint·Advisors와 `scripts/check_community_concurrency.py --container supabase_db_diggin-97`로 실제 동시 요청을 확인한다. 테스트 데이터만 사용하는 임시 DB에서 실행한다.

#### #99 내 활동·내가 쓴 글·좋아요한 글

- `get_my_community_activity(activity_type, after_activity_at?, after_id?)`는 `post`/`vote`/`liked` 목록을 20개씩 반환한다. 계정 ID를 인자로 받지 않고 JWT의 본인만 조회한다. 비회원·정지 계정은 차단하고 커뮤니티 작성 제한 중 조회는 허용한다.
- 본인 글은 `(posts.created_at, posts.id)` 최신순으로 일반글·투표를 분리한다. 좋아요한 글은 현재 유효한 본인의 일반글 좋아요만 `(post_likes.created_at, post_likes.id)` 최신순으로 반환한다. 취소·재등록은 새로운 활동으로 정렬한다.
- 각 행은 `{post, activity_at, activity_id}`다. `post`는 기존 공개 JSON 계약을 재사용하고 작성자 UUID는 반환하지 않는다. 앱은 좋아요 목록의 다음 페이지에 글 작성일·글 ID를 쓰지 않고 활동 커서를 그대로 보존한다.
- 삭제·숨김·차단한 작성자의 콘텐츠와 본인이 신고한 해당 게시글은 모든 활동 목록에서 제외한다. 본인 글에는 신고 Action을 제공하지 않고 기존 공통 상세의 삭제 흐름을 재사용한다.
- 앱의 두 메뉴와 실제 목록을 연결했다. 작성한 일반글은 기존 한 줄 목록, 투표는 두 줄·상품 이미지 목록, 좋아요한 일반글은 공통 게시글 카드로 표시한다. 목록에서 종류에 맞는 공통 상세로 이동한다. 투표 참여 목록은 추가하지 않는다.
- 활동 캐시는 `community/viewer/activity/kind`로 계정·종류별 분리한다. 기존 작성·삭제·댓글·좋아요 성공의 community 무효화에 포함되며 화면 복귀 때 재조회한다. 최초 오류·빈 목록·추가 페이지 재시도를 구분하고 재조회 실패 시 기존 목록과 Toast를 유지한다. 이동 예외는 현재 화면에서 안내한다.
- 검증은 `supabase/tests/community_activity.test.sql`, `scripts/community-activity.test.cjs`, `scripts/my-posts.test.cjs`에 권한·정렬·커서·취소·삭제 제외와 UI 복귀·오류·로그인 차단을 포함한다.

#### 후속 쓰기를 포함한 설계 계약

```
posts
  id, author_id uuid not null FK profiles on delete cascade   탈퇴 시 글 삭제(MY-007)
  type post_type, content text
  ends_at timestamptz null                  투표만, created_at + 24h
  deleted_at, hidden_at timestamptz null, hidden_by FK admin_users null
  created_at, next_anon_number integer not null default 1
  creation_request_id uuid not null, unique (author_id, creation_request_id)
  content: 일반글·투표글 모두 공백 제외 5~50자, char_count 기준(DGL-005·VOTE-002 최신 정책)

post_products   (post_id, position 1~4) PK, name, brand, price integer, url, image_url
vote_responses  id, post_id, user_id null(탈퇴 후), choice, created_at, updated_at, unique (post_id, user_id)
post_likes      id, post_id, user_id null(탈퇴 후), created_at, unique (post_id, user_id)
comment_likes   id, comment_id FK cascade, user_id null(탈퇴 후), created_at, unique (comment_id, user_id) (#237)
comments        id, post_id, parent_id null(답글이면 원 댓글, #237), author_id null(탈퇴 후), content 1~150자(줄바꿈 1자) 탈퇴 후 null,
                deleted_at, hidden_at, hidden_by, created_at, updated_at,
                creation_request_id uuid not null, unique (author_id, creation_request_id)
post_anon_numbers  (post_id, user_id) PK, number, unique (post_id, number)
```

- post_products는 `create_post`가 본인 상품에서 값을 복사한다. 원본 product_id는 저장하지 않는다. 일반글 1~4개, 투표글 정확히 1개.
- 수정 RPC는 없다(DGL-008). 삭제는 deleted_at, 댓글도 같이 soft delete. 투표글 삭제 시 vote_responses는 실제로 지운다.
- 커뮤니티 금칙어(#183): `private.contains_community_profanity(text)`가 기존 `nickname_banned_words`의 `profanity` 유형과 `nickname_allowed_words`의 정상 표현 예외를 공유한다. 검사할 때만 NFKC·소문자로 바꾼 뒤 한글 완성형·조합형 자모(U+1100~11FF)·영문·숫자 외의 문자(공백·제로폭·기호)를 지우고, 저장 본문은 기존 NFC를 유지한다(#182). NFKC가 호환 자모(ㅅ)를 조합형 자모로 바꾸므로 사전 단어도 같은 NFKC로 바꿔 비교한다. 숫자를 끼운 우회(시1발)는 숫자까지 지운 값으로 한 번 더 찾고, 숫자가 든 사전 단어(시8)는 숫자를 남긴 값에서만 찾는다. 자모 약어(ㅅㅂ·ㅈㄴ 등)와 흔한 비속어는 `20261104134530_community_profanity_words` 마이그레이션으로 추가했다. 일반글·투표글 작성과 댓글 작성·수정(작성자 댓글 포함)을 서버에서 `community_profanity`로 거부한다. 댓글 공통 정규화 함수는 사전을 읽으므로 STABLE이다. 사칭용 닉네임 규칙은 본문에 적용하지 않으며 기존 콘텐츠를 소급 삭제하거나 자동 제재하지 않는다. 앱은 거부 사유를 안내하고 초안·첨부 아이템을 유지한다. 별도 대댓글 RPC는 현재 없다. 사전 기반 검사이므로 문맥 판단·모든 우회 표기 차단을 보장하지 않으며, 공백 제거에 따른 오탐은 정상 표현 예외로 보정한다.
- `set_community_vote`는 upsert. 공통 쓰기 권한·부모 글 잠금 후 투표글·유효 선택·본인 글 제외·서버 `clock_timestamp() < ends_at`을 검사한다. 잠금 대기 중 마감된 요청도 차단한다.
- 투표 결과는 진행 중 참여자·작성자, 마감 후 미참여 회원에게도 공개한다. 진행 중 미참여자는 buy_count·not_count가 null이고 비회원 미리보기에는 필드 자체가 없다. 퍼센트는 앱이 계산한다.
- 좋아요는 일반글만(LIKE-001).
- 구버전 호환용 댓글 번호는 첫 댓글일 때 posts.next_anon_number를 올리며 받는다. 글쓴이는 번호를 받지 않는다. 댓글 조회·등록·수정은 author_id 대신 `author_nickname, is_post_author, anon_number, is_mine, is_withdrawn`을 돌려준다.
- 닉네임 표시(#195): 게시글·투표글·댓글은 public.profiles의 PK 조인으로 현재 닉네임을 읽는다. 프로필에서 닉네임을 변경하면 기존 콘텐츠 조회에도 반영되며 앱은 변경 성공 시 커뮤니티 조회 캐시(피드·상세·댓글·내 활동)를 무효화한다. 새 댓글 알림·푸시 본문은 생성 시점의 닉네임을 저장하며 이미 생성된 알림 본문은 소급 변경하지 않는다. 새 테이블·공개 프로필 조회 권한은 추가하지 않는다.
- 모든 커뮤니티 조회는 삭제·숨김 콘텐츠와 차단한 작성자의 전체 콘텐츠, 본인이 신고한 해당 콘텐츠만 뺀다.

### 6-3. 신고·차단 (private)

```
reports
  id, reporter_id null, target_type, post_id null, comment_id null, reported_user_id null,
  reason, detail ≤50자 null(reason = 'other'일 때만), reported_content null(댓글 신고 스냅샷),
  status default 'received', created_at, updated_at
  unique (reporter_id, post_id) where target_type = 'post'
  unique (reporter_id, comment_id) where target_type = 'comment'

user_blocks  (blocker_id, blocked_id) PK, created_at, check blocker_id <> blocked_id
```

- 신고만으로 차단하지 않는다. 신고 후 확인 또는 독립적인 '차단하기' 메뉴에서 확인했을 때 user_blocks를 만든다(RPT-003, #186).
- 차단 RPC는 user id를 받지 않고 post_id나 comment_id를 받아 서버에서 작성자를 찾는다. 차단 목록은 앱에 열지 않는다.
- RPT-004 차단은 단방향이다. 차단한 사용자에게만 차단 대상의 게시글·투표글·댓글·답글을 숨긴다. 차단당한 사용자에게는 차단한 사용자의 콘텐츠가 계속 보인다. 기존 콘텐츠와 이후 새 콘텐츠에 동일하게 적용한다.

#### #112 신고·단방향 차단 (RPT-001~004)

- `report_community_content(target_type, target_id, report_reason, report_detail?)`는 `post`(일반글·투표글) 또는 `comment` ID와 사유만 받는다. 서버가 작성자를 결정하고 신고 ID만 반환한다. 클라이언트는 실제 사용자 UUID와 원문 테이블을 조회하지 않는다. 댓글은 목록에 보이는 것만 신고할 수 있어 원 댓글이 빠진 답글은 신고할 수 없다(`community_comment_listed`, #237).
- 인증·정지·본인·삭제·숨김·차단한 작성자·신고한 해당 콘텐츠를 검증한다. 커뮤니티 작성 제한 중 신고·차단은 허용한다. 사유는 abuse/spam/inappropriate/other 중 하나이며 other만 NFC 정규화한 0~50자 상세를 허용한다. 앱과 DB 모두 사용자 인식 문자 기준이다.
- 신고자는 같은 콘텐츠를 1건만 신고한다. 계정·종류·대상별 트랜잭션 잠금과 기존 unique 제약으로 동시 재시도를 보호하고 최초 사유·상태·Snapshot을 보존한다. 댓글은 부모 글 → 댓글 행 잠금 안에서 접수 시점 본문을 복사한다. 수정 불가 글은 별도 Snapshot을 만들지 않는다.
- 활성 운영자의 글·댓글은 신고·작성자 차단 RPC에서 `operator_content_protected`로 거부한다(#229). 과거 신고 이력과 차단 관계가 있어도 활성 운영자의 콘텐츠는 숨기지 않는다. 마이그레이션은 활성 운영자를 대상으로 한 기존 차단만 정리하고 신고 이력은 보존한다. 운영자 비활성화 후에는 일반 신고·차단 규칙을 적용한다.
- `block_community_author(target_type, target_id)`는 기존 신고가 있으면 신고에 기록된 작성자를, 없으면 삭제·관리자 숨김이 아닌 글·댓글의 작성자를 서버에서 결정해 단방향 관계를 저장한다(#186). 댓글의 부모 글도 확인하며 본인이 신고해 보이지 않는 부모 글이나 차단한 부모 작성자를 통한 새 댓글 작성자 차단은 허용하지 않는다. 이미 차단한 대상은 재시도할 수 있다. 본인·비회원·정지 계정·없는 대상은 거부하며 차단만으로 신고를 만들지 않는다. 신고로 이미 숨겨진 대상의 차단은 이전 앱과 호환된다. 계정 ID를 임의 입력해 차단하거나 다른 계정의 신고를 사용할 수 없다.
- 신고만 하면 해당 게시글·투표글·댓글만 신고자의 조회에서 제외한다. 같은 작성자의 다른 콘텐츠는 유지한다. 차단하기를 선택했을 때만 해당 작성자의 기존·신규 피드/상세/댓글/활동 전체를 제외한다. `community_content_visible`은 대상별 신고, `community_author_visible`은 단방향 차단을 검사하며 댓글 수와 쓰기 가드에도 같은 기준을 적용한다. 차단당한 사용자에게는 반대 방향 필터를 만들지 않는다.
- 앱의 피드·상세·댓글·좋아요 목록에서 공통 ReportFlow를 사용한다. 본인·탈퇴 댓글에는 신고 버튼이 없고, 한 NativeModal에서 사유 입력 → 차단 여부 확인을 전환한다. 실패 시 입력·단계를 유지하고 모달 위 Toast를 표시한다. 요청 중 입력·연타·닫기를 막는다.
- 신고·차단 후 community 캐시를 갱신하고 조회 실패도 성공 완료로 표시하지 않는다. 재시도는 서버의 기존 신고/차단을 재사용한다. 계정 변경·화면 이탈 후 늦은 응답은 모달이나 완료 Toast를 변경하지 않는다.
- 관리자 신고 목록·상태 전환·제재·감사 로그와 모든 커뮤니티 변경 차단(본인 글 삭제 포함), 제재 안내·세션 종료는 #114에서 구현한다. Retool 운영 화면은 #115에서 API에 연결한다.
- 검증: `community_reporting.test.sql`, `community_report_scope.test.sql`, `community-reporting.test.cjs`와 `check_report_concurrency.py --container supabase_db_diggin-112`. 실제 동시 신고·차단, Snapshot 보존·단방향·권한·실패 재시도를 확인한다.

### 6-4. 알림 (#104, 전부 private, 목록은 RPC로만)

```
private.notifications
  id, recipient_id FK profiles cascade, type notification_type, post_id FK posts cascade,
  actor_id FK profiles set null, title, body, event_key text unique, created_at, push_sent_at null

private.like_notification_log  (post_id, actor_id) PK, created_at
private.post_like_notifications  post_id PK, created_at  — NOTI-005 좋아요 10개 알림 발송 이력
private.comment_like_notifications  comment_id PK FK comments cascade, recipient_id FK profiles cascade, created_at  — NOTI-011 댓글 좋아요 10개 알림 발송 이력
private.notification_checks    user_id PK FK profiles cascade, checked_at
private.notification_settings  user_id PK FK profiles cascade, push_enabled default true, updated_at
```

처음엔 notifications를 public에 두고 select만 열 생각이었는데, 알림을 눌렀을 때 글이 지워졌는지(NOTI-006)를 앱이 알아야 해서 private.posts를 같이 봐야 했다. 그래서 커뮤니티처럼 원본은 private에 두고 `get_notifications(after_created_at, after_id)`로만 읽는다.

- 알림은 쓰기 RPC를 고치지 않고 트리거로 만든다. 댓글은 `comments` insert, 좋아요는 `post_likes`·`comment_likes` insert 때 돈다. 댓글 재시도는 기존 댓글을 돌려줘 insert가 없고, 좋아요는 on conflict do nothing이라 이미 누른 상태면 트리거가 돌지 않는다.
- 일반 게시글만 알린다(NOTI-004·005). 본인 댓글·본인 좋아요, 받는 사람이 차단·신고한 사용자의 행동, 지워지거나 숨겨진 글은 알리지 않는다.
- 답글(NOTI-010, #237)은 원 댓글 작성자에게 같은 `post_commented` 유형으로 "내 댓글에 답글이 달렸어요."를 보낸다. 본문은 댓글 알림과 같은 `{닉네임}: {내용}`이고 Push 조건도 댓글 알림과 같다. 게시글 작성자에게 가는 댓글 알림(NOTI-004)은 원 댓글에만 보내고, 다른 사람 댓글에 달린 답글은 글쓴이에게 알리지 않는다(2026-11-24 확정). 답글 알림은 투표글에도 보낸다. 자기 댓글에 단 답글은 알리지 않는다. 새 enum 값을 만들지 않아 앱과 Push 제목 처리는 그대로다.
- 알림을 받은 뒤 그 사람을 차단하면 목록과 새 알림 점에서 그 사람의 알림을 모두 뺀다. 그래서 댓글·좋아요 알림에 행동한 사람(actor_id)을 남긴다. 투표 마감은 행동한 사람이 없어 항상 보인다.
- 신고는 커뮤니티 조회(#112)와 같이 신고한 콘텐츠만 뺀다(RPT-002, BUG-265). 신고한 댓글·답글에서 온 알림만 목록과 새 알림 점에서 빼고(`notification_listed`, `event_key`로 댓글을 찾는다), 신고만 한 작성자의 다른 알림과 새 알림은 그대로 보낸다.
- 좋아요는 한 건씩 알리지 않고 일반 게시글의 좋아요가 처음 10개가 될 때 "내 게시글에 10개 이상의 좋아요가 달렸어요."를 한 번 보낸다(2026-11-24 확정, #237). 행동한 사람은 남기지 않는다. 본문은 `'{글 앞 20자}' 게시글에 달린 좋아요를 확인해 보세요.`이고 20자를 넘으면 `...`을 붙인다(NOTI-05·NOTI-07 시안). 글자 수는 서비스 기준(`private.char_count`, 이모지 조합 1자)으로 세고, 이모지 조합은 깨지 않게 통째로 남기거나 뺀다. Push도 같은 본문을 쓴다. 보낸 글은 `post_like_notifications`에 남겨, 취소 후 다시 10개가 되거나 알림이 30일 뒤 지워져도 다시 보내지 않는다(게시글당 1회). `like_notification_log`는 더 이상 쓰지 않는다.
- 댓글 좋아요(NOTI-011, #310)는 원 댓글의 좋아요가 처음 10개가 될 때 댓글 작성자에게 `comment_liked` 유형으로 "내 댓글에 10개 이상의 좋아요가 달렸어요."를 한 번 보낸다. 일반 게시글·투표글·공지 댓글 모두 해당하고 답글 좋아요는 알리지 않는다. 본문은 `'{댓글 앞 20자}' 댓글에 달린 좋아요를 확인해 보세요.`로 게시글 좋아요와 같은 방식으로 자르고 Push도 같은 문구를 쓴다. 10개가 되는 시점에 댓글이나 글이 지워졌거나 숨겨졌으면 만들지 않는다. 행동한 사람은 남기지 않는다. 보낸 댓글은 `comment_like_notifications`에 남겨 댓글당 1회만 보낸다. 이 이력은 댓글이나 그 글이 지워지면(소프트 삭제는 `notifications-cleanup` 작업에서) 또는 작성자가 탈퇴하면 함께 지운다. 배포 전에 이미 10개를 넘긴 원 댓글은 마이그레이션에서 발송한 것으로 기록해, 취소 후 다시 10개가 되어도 보내지 않는다. 트리거 등록과 이 기록은 같은 트랜잭션에서 `comment_likes`를 잠그고 처리해 그 사이 좋아요 변경으로 기록이 빠지지 않게 했다. 공지 댓글 알림의 `post_type`은 `post`이고, 앱 상세 화면이 공지임을 알아보고 공지 화면으로 바꿔 연다.
- 투표 마감은 pg_cron `notifications-vote-ended`가 1분마다 `ends_at`이 지난 투표를 찾아 작성자에게 만든다(NOTI-003). 알림을 만들 때 지워졌거나 숨겨진 투표는 건너뛴다(NOTI-003). 삭제 시 투표 응답도 지워져(VOTE-012) 보여 줄 결과가 없다. 알림을 받은 뒤 지워지면 누를 때 NOTI-006 안내를 띄운다. 작업이 밀려도 놓치지 않게 시각 범위가 아니라 event_key로 중복을 막는다.
- event_key는 `comment:{comment_id}`, `reply:{comment_id}`(원 댓글 작성자에게 가는 답글 알림), `like10:{post_id}`(이전 `like:{post_id}:{actor_id}`), `comment_like10:{comment_id}`, `vote_ended:{post_id}`. Push는 댓글·답글·댓글 좋아요 키 모두 댓글이 지워지지 않았을 때만 보낸다. 앱에는 주지 않는다.
- 제목·본문은 만들 때 정해 저장한다. 줄바꿈은 공백으로 바꾸고 좋아요 알림의 글·댓글 인용(20자)만 자른다(`private.notification_excerpt`). 답글 Push는 발송할 때 `{닉네임}: ` 뒤 본문을 42자로 줄인다(NOTI-010). 댓글 Push는 명세(NOTI-004)대로 자르지 않고 OS에 맡긴다. 댓글·답글 Push는 보내기 직전에 그 댓글과 원 댓글이 지워지거나 숨겨졌는지 다시 확인한다.
- 목록은 최근 30일, 최신순 20개씩. 알림은 항상 받는 사람 자신의 글이라 `is_post_available`은 삭제·숨김만 본다.
- 읽음은 알림마다 두지 않고 알림함을 마지막으로 연 시각(notification_checks) 하나로 본다. 명세(NOTI-007)는 개발 검토로 남겨 뒀고, 시안의 종 아이콘 점(Dot=On), 목록 주석 "읽지 않은 알림은 배경(Gray50)으로 구분", 개인정보처리방침의 "알림함 마지막 확인 시각"에 맞췄다.
  - `has_unread_notifications()`: 확인 시각 뒤에 온 최근 30일 알림이 있으면 true. 종 아이콘 점.
  - `mark_notifications_checked()`: 알림함을 열 때 부른다. 확인 시각을 지금으로 바꾸고 이전 시각을 돌려준다(처음이면 null). 앱은 이전 시각보다 뒤에 온 알림을 Gray50으로 보여 주고, 다음에 열면 흰색이 된다.
- pg_cron `notifications-cleanup`이 매일 03:00(KST)에 30일 지난 알림을 지운다.
- 수신 설정(MY-011)은 시안대로 Push 토글 하나다. `get_push_enabled()`·`set_push_enabled(enabled)`로 읽고 쓰며, 행이 없으면 켜진 것으로 본다. 종류별 설정은 없다.
- 수신 설정·OS 권한과 관계없이 알림은 목록에 남긴다(NOTI-007). Push를 끈 사용자에게는 발송만 하지 않는다(발송 작업에서 반영).
- 목록 문구는 시안(NOTI-07)대로 저장한다. 제목은 "투표 결과가 나왔어요.", "내 게시글에 댓글이 달렸어요.", "내 게시글에 좋아요가 달렸어요."이다.
- Push 문구는 목록 문구와 다르다(시안 NOTI-03~05). 투표 마감은 "투표가 종료됐어요." / "내 투표 결과를 확인해 보세요.", 좋아요는 본문 자리에 게시글 본문을 쓴다. 댓글은 목록과 같다. 발송할 때 종류별로 만든다.
- Push 발송(#131)은 신규 알림 insert 트리거가 `private.notification_push_deliveries`에 기기별로 넣고, `notification-push` Edge Function이 Expo Push Service를 통해 FCM/APNs로 보낸다. 배포 전 알림과 토큰 등록 전 알림은 소급 발송하지 않는다. 목록·빨간 점은 기존 정책을 유지한다.
- 발송 큐: `id bigint identity`, `notification_id FK notifications cascade`, `token_id FK push_tokens cascade`, 등록 시각 `token_updated_at`, `state(pending/receipt/delivered/failed/skipped)`, `ticket_id`, `attempts`, `available_at`, `lease_id`, `leased_until`, `last_error`. `(notification_id, token_id)` unique, due 부분 인덱스와 token FK 인덱스를 둔다. RLS를 켜고 직접 접근은 service_role에도 주지 않는다.
- 서버 전용 RPC `claim_notification_pushes(receipts)`와 `finish_notification_push(delivery_id, claim_id, outcome, ticket, error_code)`만 service_role에 허용한다. public invoker/private definer 패턴이며 일반 사용자·anon은 호출할 수 없다. 한 번에 최대 100건, SKIP LOCKED와 5분 lease로 동시 실행을 막고 오래된 lease의 결과는 거절한다.
- 발송 직전 토큰 소유자·수신 설정·정지·차단·글 삭제/숨김·원문 댓글 삭제를 다시 확인한다. HTTP 호출 이후 설정 변경과 OS에 이미 전달된 알림은 회수할 수 없다. 실패 기기만 2~60분 간격으로 재시도하고 24시간 지난 작업은 종료한다.
- 접수 ticket과 전달 receipt를 구분한다. ticket 성공은 15분 뒤 receipt를 조회하고, 조회 실패/누락은 발송을 반복하지 않고 조회만 재시도한다. `DeviceNotRegistered`는 토큰의 소유자와 등록 시각이 그대로일 때만 삭제해 재등록/계정 전환된 토큰을 보호한다. 본문은 푸시 전체가 4KB 미만이 되도록 줄이며 목록 원문은 보존한다.
- `push_sent_at`은 기기별 작업이 모두 Expo에 접수되거나 제외되었고 적어도 한 기기가 접수됐을 때 기록한다. 실제 기기 수신 보장값이 아니다. 작업 재시도 기준은 기기별 state/available_at이며, 성공 기기는 재발송하지 않는다. 외부 발송 성공 직후 DB 기록 전에 프로세스가 종료되면 중복이 생길 수 있는 at-least-once 방식이다.
- pg_cron `notifications-push-dispatch`가 매분 처리 시각이 된 pending·receipt 작업(lease 없음/만료)이 있을 때만 Vault의 `push_dispatch_url`/`push_dispatch_secret`으로 함수를 호출한다. 함수는 별도 `PUSH_DISPATCH_SECRET`을 검증하고 앱 JWT를 받지 않는다. 최초 Vault·Edge secret 설정은 배포 후 운영자가 한다. 미설정 상태에는 외부 호출 없이 종료한다. 운영 절차와 Android 검증은 [ANDROID_NOTIFICATIONS.md](ANDROID_NOTIFICATIONS.md)를 따른다. iOS·Android 수신·탭 이동과 실행 중 목록·빨간 점 갱신은 공통 `PushNotifications`에서 처리한다.
- `cron-run-details-cleanup`은 매일 18:10 UTC에 `end_time` 기준 7일 지난 완료 기록만 삭제한다. 최근 기록과 실행 중인 작업은 보존한다.

### 6-5. 운영 (#114, private)

- `admin_users`: Supabase Auth UUID, 이메일, operator/super_admin 역할, 비활성화 시각. 실제 Auth 세션과 ban·프로필 상태를 매 요청에서 검사한다.
- `admin_actions`: 운영자·request_id(unique)·조치·대상·신고·위반 유형·필수 상세 사유·전후 상태·시각. UPDATE·DELETE·TRUNCATE를 거부하는 감사 기록이다.
- `user_sanctions`: 제재 건별 유형·종료일·위반 유형·최초 확인 시각·해제 시각. 새 제재는 이전 확인 여부를 공유하지 않는다. 해제 시각은 운영자가 직접 해제(release)할 때만 남긴다. 새 제재를 줘도 이전 제재는 해제하지 않고, 이미 끝난 7일 제한은 직접 해제해도 해제로 기록하지 않는다(#235).
- `moderation_requests`: 제재 준비와 Auth 적용 결과(pending/applied/failed), 요청자·대상·사유·감사 ID. 대상별 진행 중 요청은 하나만 허용한다.
- 모두 RLS를 켜고 service_role을 포함해 직접 테이블 접근을 회수한다. 관리자 API는 `service_role` 전용 public invoker/private definer RPC를 호출하며 검증한 관리자 UUID와 실제 세션을 전달한다. 일반 앱 RPC의 auth.uid() 검사와 구분한다.
- 신고는 콘텐츠별 그룹·상세·50건 커서 조회를 제공한다. 상태는 received → reviewing → resolved/rejected이며 자동 숨김·자동 제재는 없다. 운영자가 숨긴 콘텐츠만 복구하고 작성자 삭제는 복구하지 않는다.
- 제재는 준비 RPC → Auth Admin 변경 → auth.users 지연 트리거 순서다. Auth 트랜잭션 안에서 최종 ban 확인·프로필·제재·감사 기록·세션 제거를 함께 확정하며 실패하면 함께 롤백한다. 재시도는 같은 request_id로 최초 적용 결과를 반환한다.
- API 계약·관리자 등록·OIDC 설정·검증 방법과 남은 실기기 확인은 [MODERATION_API.md](MODERATION_API.md)를 따른다.

### 6-6. 관리자 웹 연결 (#224)

- 개발 관리자 등록 데이터는 `20261121031503_register_development_admin_accounts.sql`로 관리한다. 사용자 확인을 받은 개발 Auth UUID·이메일 2쌍, 이메일 확인·비밀번호 설정 완료를 대조한 계정만 operator로 등록한다. 기존 등록·비활성화 상태는 보존하며 운영 계정 UUID나 스키마는 바꾸지 않는다. 데이터 마이그레이션이므로 선언형 스키마와 생성 타입에는 변경이 없다. 검증은 `development_admin_registration.test.sql`에 포함한다.

- `supabase/schemas/admin_console.sql`의 `admin_console`은 관리자 세션 확인·신고 그룹/상세·회원·전체 제재 목록을 제공한다. public 래퍼와 private 구현은 모두 service_role 전용이며 기존 `assert_moderator(actor,actor_session)`로 매번 권한과 실제 세션을 검사한다. 브라우저에는 publishable key와 관리자 세션만 사용한다.
- 목록은 서버에서 문자 그대로 검색·상태/유형 필터를 적용하며, 신고 목록은 20건·회원 및 제재 목록은 8건씩 페이지를 나눈다. 신고 그룹은 received가 있으면 received, 아니면 reviewing → resolved → rejected 순으로 상태를 결정한다. 상단 건수는 전체 콘텐츠 그룹 기준이다. 보관된 제재 수와 실효 계정 상태(7일 제한 만료 반영)를 표시하며 Auth 이메일·메타데이터는 회원 목록에 반환하지 않는다.
- `admin_report_group_status`는 콘텐츠별 미완료 신고를 행 ID 순서로 잠그고 하나의 트랜잭션에서 상태·감사 기록을 변경한다. 접수 → 검토 중 → 완료/반려만 허용하고 기존 완료 신고는 보존한다. request_id로 결과를 재사용하고 본문이 달라지면 거부한다. Auth 제재는 기존 준비/확정 경로를 그대로 재사용하며 웹이 단계별 성공과 요청 UUID를 보존한다.
- `private.admin_console_access_logs(id bigint identity, admin_id FK admin_users, resource, session_ip inet null, subject_ids uuid[], created_at)`는 신고·회원·제재 목록의 개인정보 조회 기록이다. 실제 반환 페이지에 포함된 회원 UUID만 저장한다. 상세의 기존 `admin_access_logs`에도 같은 열을 추가하고 반환된 작성자·신고자 UUID를 기록한다. `session_ip`는 actor/session 재검증을 거친 `auth.sessions.ip`의 **로그인 당시 IP**이며 현재 요청 IP로 간주하지 않는다. 과거 기록이나 IP 없는 세션은 null/빈 배열을 유지한다. RLS·직접 권한 회수·관리자/시간 인덱스와 1년 보관은 유지하며 검색어·비밀번호·토큰은 저장하지 않는다. 요청 당시 IP의 신뢰 가능한 수집 경로와 최종 접속기록 기준은 별도 확정이 필요하다.
- `private.reject_public_email_signup(jsonb)`는 Auth의 before-user-created 전용 invoker 훅이다. 실행 권한은 `supabase_auth_admin`에만 부여한다. Auth가 설정한 `app_metadata.provider`가 email이거나 없으면 공개 가입을 거부하고 사용자 수정 가능한 metadata는 신뢰하지 않는다. 소셜 가입·기존 이메일 로그인·Admin API 발급을 유지한다. 로컬 비밀번호 정책은 12자·대소문자·숫자·특수문자다. 원격은 승인 배포 후 `scripts/configure_auth_security.py`가 해당 설정과 훅만 선택 반영하고 재조회 검증한다. 유출 비밀번호 차단도 시도하되 플랜·권한 제한은 경고와 미완료 상태로 남기며 유료 업그레이드는 하지 않는다. 기존 관리자 비밀번호의 원문은 조회하지 않으며 기존 계정의 정책 충족/재설정과 MFA는 별도 점검한다.
- 기존 신고 상세는 같은 콘텐츠의 다른 신고에서 수행한 콘텐츠 조치도 반환한다. pgTAP `admin_console.test.sql`, Edge handler 테스트와 로컬 Auth/DB 통합 테스트로 권한 차단·검색/페이지·일괄 상태·중복 요청·실제 Auth 제재를 검증한다. 운영 반영과 Retool 호스팅 전환은 별도 승인 배포를 따른다.

### 6-7. 관리자 공지 (#229)

- 공지는 `private.posts.notice_title`이 있는 일반글(`type=post`)이며 상품 첨부 없이 작성한다. 제목 1~100자, 본문 1~10,000자, 선택 알림함 요약 0~200자는 NFC 정규화 후 `private.char_count` 기준이다. 일반글의 기존 5~50자·상품 첨부 규칙은 유지한다.
- `notice_inbox_body`, `notice_inbox_only`, `notice_comments_closed`, `notice_revision`을 함께 저장한다. 최신 공개 공지 중 알림함 전용이 아닌 1건을 DIGGLE 두 탭의 상단에 고정한다. 게시글 목록·MY 활동 목록과는 분리한다.
- `admin_notice(actor,actor_session,operation,target_id?,request_id?,payload?)`는 service_role 전용 public 래퍼/private definer RPC다. `assert_moderator`로 활성 관리자·실제 세션을 확인한다. 목록은 최신순 20건 페이지, 작성·수정·공개/숨김·삭제를 제공하며 `notice_revision`으로 오래된 화면의 덮어쓰기를 거부한다.
- RLS를 켜고 직접 접근을 회수한 `private.notice_requests`에 관리자·요청 UUID·작업·요청 내용·결과를 저장한다. 동일 UUID를 직렬화해 응답 유실 후 최초 결과를 반환하고 내용 변경은 거부한다. 웹은 기존 관리자 요청 보관 기능으로 미확인 작성·수정을 같은 UUID로 복구한다.
- 앱 상세는 기존 `get_community_post` 응답의 선택 `notice={title,comments_closed}`로 구분한다. 댓글 150자·운영자 라벨·좋아요·일반 회원 댓글 신고/차단·본인 댓글 수정/삭제는 기존 경로를 재사용한다. 댓글을 닫으면 기존 댓글과 입력창을 숨기며 작성·수정 RPC도 부모 글 잠금 후 거부한다. `notice_comments_closed`를 받은 앱은 전용 안내를 표시하고 상세·댓글을 다시 조회한다. 본인 댓글 삭제는 허용한다.
- `get_featured_notice()`와 `get_app_notifications(after_created_at?,after_key?)`를 사용한다. 알림함은 개인 알림과 최근 30일 공개 공지를 합쳐 20건씩 반환한다. 공지 ID는 `notice:<게시글ID>`, 동률 순서는 시각·문자열 키(C collation)로 고정한다. 기존 `get_notifications` 계약은 유지한다. `has_unread_notices()`와 기존 확인 시각으로 빨간 점·읽음 상태를 처리한다.
- 수정은 기존 알림 내용을 갱신하며 새 알림을 만들지 않는다. 숨김·삭제 후 다음 조회에서 피드·알림함·직접 상세 접근을 제외한다. 삭제는 복구 API가 없는 soft delete다. 공지 게시와 공지 댓글·좋아요는 휴대폰 푸시를 생성하지 않는다(사용자 확인).
- DB·Edge Function을 기존 승인 경로로 먼저 배포한 뒤 새 앱/OTA와 관리자 웹을 배포한다. 최초 앱 기능 반영 후에는 공지 등록에 추가 앱 업데이트가 필요 없다.

### 6-8. 앱 업데이트 안내 (#281, SYS-015~017)

- `public.app_update_releases`는 플랫폼과 버전명·빌드 번호 조합별로 제목, 변경 목록, 선택 요약, 공개 시각을 저장한다. 주요 변경사항은 1~4개이며, 선택 요약은 마지막에 한 줄 더 표시할 수 있다. 스토어에서 설치 가능함을 확인한 버전만 공개 시각을 설정한다.
- `public.app_update_policies`는 iOS·Android별 최신 버전과 선택적인 최소 지원 버전을 지정한다. 같은 플랫폼의 릴리스만 가리키며 버전명, 빌드 번호 순서로 비교해 최소 지원 버전이 최신 버전을 넘을 수 없다. 일반 출시는 최신 값만 갱신한다. 치명적 오류 때문에 강제가 필요한 경우 스토어 제공을 확인하고 최소 지원 값도 올린다.
- 공개 시각이 지난 릴리스와 그 릴리스만 참조하는 정책을 기존 Supabase Data API로 조회한다. `anon`·`authenticated`는 RLS를 적용한 읽기 전용이며, 설정 쓰기는 운영 권한으로 관리한다. 마이그레이션에는 초기 버전 정책 행을 넣지 않는다.
- 앱은 설치된 버전이 최소 지원 버전보다 낮으면 앱 진입 전 강제 업데이트 화면을 표시하고, 스토어에서 돌아올 때 정책을 다시 읽는다. 조회 실패·시간 초과·잘못된 값은 앱 진입을 허용한다.
- 기기에서 직전 실행 버전과 빌드 번호를 관리한다. 업데이트 후 안내는 실제 설치된 릴리스의 변경사항을 버전별로 한 번 표시한다. 직전 실행 기록이 없으면 현재 버전을 기록한다. 일반 안내의 [나중에 할게요]는 현재 실행 동안 숨긴다.

## 7. 제재 (RPT-006)

- warning: 기능 제한 없이 이력과 안내만.
- community_restricted: restricted_until = 제재 시각 + 7×24시간(UTC). 커뮤니티 읽기 전용. 모든 쓰기 RPC(본인 게시글 삭제 포함)는 공통 가드 `private.assert_can_write_community()`를 먼저 부른다. 프로필 행을 잠가 운영자 제재와 변경 요청의 경합을 보호한다. 신고·차단·조회는 허용. 만료는 매 요청 시 확인하고 해제 배치는 없다. 제한 중에 경고를 주면 경고는 기록만 남기고 계정은 제한 상태와 종료일을 유지한다(#235).
- suspended: profiles.status 변경과 함께 Supabase Auth 계정 정지(ban)와 전체 세션 무효화를 한다. status만으로는 상품·폴더 접근을 못 막기 때문이다. 해제할 때 둘 다 푼다.
- 만 14세 미만(AUTH-002~004, #164): 운영자가 `underage` 사유로 suspended 처리한다. 앱은 MSG-AUTH-007 이용 중단 안내를 띄운다. 이용 중단일부터 30일 안에 해제(release)되지 않으면 pg_cron `underage-account-cleanup`(매일 03:30 KST)이 대상이 있을 때만 Vault의 `underage_cleanup_url`/`underage_cleanup_secret`으로 `underage-cleanup` Edge Function을 부른다. 함수는 `due_underage_deletions()`(service_role 전용, 50건씩)로 대상을 받아 MY-007 탈퇴와 같은 순서(애플 연결 해제 → 프로필 사진 → auth.users 삭제)로 지운다. 각 계정은 지우기 직전에 `claim_underage_deletion`으로 프로필 행을 잠그고 아직 대상인지, 진행 중인 제재·해제 요청이 없는지 다시 확인한다. 확인되면 `private.underage_deletion_claims`에 표시하고, 이후 한 시간 동안 운영자 해제(release)는 `account_deletion_in_progress`로 거부한다. 목록을 받은 뒤 복구된 계정은 건너뛴다. 애플 해제가 실패한 계정은 지우지 않고 다음 날 다시 시도한다. 저장된 애플 토큰이 없는 계정은 연결 해제 없이 지운다. 함수 secret `UNDERAGE_CLEANUP_SECRET`과 Vault 값이 없으면 호출하지 않는다.
- 관리자 신고 상세의 기록 보관(#299)은 대표 신고 ID와 `hold_type='report_group'`을 받아 같은 게시글 또는 같은 댓글의 기존 신고에 각각 `report_group` 보관을 기록한다. 기존·개별 보관은 `report`로 유지한다. 각 해제는 같은 유형만 지우며 어느 쪽이든 남아 있으면 자동 삭제를 막는다. 제재 보관은 독립적이다.
- 신고 상세의 `held_count`는 하나 이상의 보관이 있는 신고 수, `group_held_count`는 묶음 보관된 신고 수다. `is_held`는 기존대로 모든 신고가 보관 중일 때 true다. 이후 접수된 신고는 자동으로 보관되지 않으며 일부에만 묶음 보관이 있을 때는 추가 보관과 묶음 해제를 모두 제공한다.
- 보관기간 경과 기록 삭제(#164, 개인정보 처리방침 제3조): pg_cron `expired-records-cleanup`(매일 03:20 KST)이 `private.delete_expired_records()`를 실행한다. 탈퇴 설문은 30일(월간 집계는 3년, 끝난 달의 응답 수가 기준보다 적으면 응답 수만 남김), 처리 완료(resolved·rejected, 이후 상태가 바뀌지 않아 updated_at이 완료 시각) 신고의 `reported_content` 사본은 30일, 제재 이력은 경고 적용일·7일 제한 종료일·영구 제한 해제일부터 6개월, 운영자 조치 기록(`admin_actions`)과 완료된 `moderation_requests`는 1년 뒤 지운다. 해제되지 않은 영구 제한과 그 조치 기록, `private.retention_holds`로 보관 유지 중인 신고·제재(운영 API `retention_hold`)는 남긴다. `admin_actions`는 append-only 트리거를 유지하고 이 함수의 트랜잭션 설정으로만 삭제를 허용한다. 운영자의 개인정보 "조회" 기록은 아직 따로 저장하지 않는다.
- 애플 refresh token(#164): 앱이 애플 로그인 직후 받은 인증 코드를 `apple-token` Edge Function에 보낸다. 함수는 JWT 사용자의 애플 계정과 코드의 계정이 같을 때만 토큰을 받아 `store_apple_refresh_token`으로 Vault에 저장한다. `private.apple_refresh_tokens`에는 Vault secret ID만 두고 앱·service_role 모두 테이블을 직접 읽지 못한다. 계정을 지우면 FK cascade와 트리거로 Vault 토큰도 지운다.

## 8. 탈퇴 (MY-007, Edge Function)

`account-withdrawal` Edge Function이 JWT의 사용자만 지운다(#120).

0. 애플 가입자는 앱이 탈퇴 직전 다시 받은 애플 인증 코드(`apple_authorization_code`)로 애플 토큰을 받아 해지한다(#159, Apple 계정 삭제 가이드). 코드가 없으면 400, 재인증한 애플 계정이 가입 계정과 다르면 403, 토큰 발급·해지가 실패하면 503으로 계정을 지우지 않는다. 재시도는 새 코드로 다시 해지한다. 로그인 때 저장한 애플 토큰(7장)은 탈퇴에 쓰지 않고 계정 삭제와 함께 지운다. Edge secret `APPLE_PRIVATE_KEY`(Sign in with Apple .p8), `APPLE_KEY_ID`, `APPLE_TEAM_ID`가 필요하고, client_id는 앱 번들 ID다.
1. Storage avatars/{user_id}/ 파일을 지운다. 실패하면 계정을 지우지 않는다.
2. auth.users를 지운다. 세션·리프레시 토큰이 함께 지워지고, 나머지는 FK가 처리한다. 이미 발급된 access token은 만료 전까지 남지만 프로필이 없어 쓸 데이터가 없다.
   - cascade: profiles, products, folders, product_folders, import_*, posts(와 그 글의 하위 데이터), notifications, push_tokens, user_policy_consents, user_blocks, like_notification_log, comment_like_notifications
   - set null: comments.author_id, vote_responses.user_id, post_likes.user_id, comment_likes.user_id, reports.reporter_id
   - profiles 삭제 전 트리거(`profiles_clear_withdrawn_comments`)가 같은 트랜잭션에서 사용자 글을 먼저 지우고(그 글의 댓글도 함께 지워짐), 남은 사용자 댓글 content를 null로 바꾼다. 글을 FK 연쇄에 맡기면 본인 글에 단 본인 댓글이 먼저 수정된 뒤 글이 지워져 comments_post_id_fkey 위반으로 탈퇴가 실패했다.
3. 계정이 지워진 뒤 설문을 private.withdrawal_surveys에 저장한다(user_id 없음). 재시도로 중복되지 않게 마지막에 두고, 실패해도 탈퇴는 성공으로 본다. 설문은 선택 응답이라(#159) 사유와 직접 작성이 모두 비어 있으면 저장하지 않는다. 직접 작성만 고른 경우는 앱이 내용 입력 전까지 탈퇴하기를 막는다.

## 8-1. 계정별 첫 진입 안내 (#152)

- `private.first_visit_guides`는 사용자별 ALL(`all`)·FOLDER(`folder`)·폴더 상세(`folder-detail`, #270)·상품 상세(`item-detail`) 안내와 상품 상세 나의 소장템 ? 툴팁(`owned-tooltip`, #279)을 닫은 시각을 각각 저장한다. `(user_id, guide_kind)` unique로 중복 기록을 막는다.
- `get_first_visit_guides(target_user_id)`와 `dismiss_first_visit_guide(target_user_id, target_guide_kind)` RPC만 허용한다. 실제 세션·계정 상태와 대상 UUID가 본인인지 검사하며, 앱의 테이블 직접 접근은 차단한다.
- 같은 계정은 재로그인·재설치·다른 기기에서도 닫은 안내를 반복하지 않는다. 기존 기기 저장 기록은 계정 소유자를 구분할 수 없어 승계하지 않는다. 따라서 전환 후 서버 기록이 없는 기존 사용자도 각 안내를 한 번 다시 본다. 탈퇴 시 프로필 FK cascade로 기록도 삭제되므로 새 UUID로 재가입하면 다시 안내한다.
- 비회원·인증 복원 중에는 표시하지 않는다. 조회 실패 시에는 안내를 표시하고, 닫기 저장 실패 시 현재 앱 실행 중에만 재노출을 막는다. 다음 실행까지의 중복 방지는 서버 저장 성공을 전제로 한다.

## 8-2. 이용 기록 분석 선택 동의 (#156)

- 가입·MY에서 받는 선택 동의 2개: 서비스 이용 기록 분석(`usage_analysis`), 이용 기록의 국외 이전(`overseas_transfer`). 두 항목 모두 동의한 회원만 앱이 Amplitude를 켠다. 비회원과 기존 회원(기록 없음)은 미동의다.
- `private.analytics_consent_logs`: 동의·철회할 때마다 항목·값·출처(`signup`·`login`·`settings`·`operator`)·시각을 쌓는다. 기존 회원이 로그인 동의 화면에서 체크한 항목은 앱이 현재 상태와 합쳐(`login`) 보내 체크하지 않은 항목이 철회되지 않는다. 항목별 가장 최근 기록이 현재 상태이고, 상태 테이블은 따로 두지 않는다. 기록이 없는 항목과 값이 바뀐 항목만 쌓아 가입 때 체크하지 않은 항목도 미동의로 남는다. 운영자 처리 기록에는 `admin_id`를 남긴다. 탈퇴하면 프로필과 함께 지운다.
- `get_analytics_consent()` → `{usage_analysis, overseas_transfer}`, `set_analytics_consent(usage_analysis, overseas_transfer, consent_source)`: 본인만. 앱은 `operator` 출처를 쓸 수 없다. 프로필 행을 잠가 동시 변경을 줄 세운다.
- `admin_withdraw_analytics_consent(actor, actor_session, target_email, withdraw_usage_analysis default true, withdraw_overseas_transfer default true)`: 이메일 철회 요청을 운영자가 처리한다(service_role 전용, `assert_moderator`). 요청 메일 주소로 회원을 찾고 같은 이메일 계정이 둘 이상이면 `user_email_conflict`로 거부한다. 관리자 화면에서 고른 항목만 미동의로 바꾸고 고르지 않은 항목은 그대로 둔다(#233). 둘 다 false면 `invalid_analytics_consent`로 거부하고, 항목 인자를 생략한 이전 호출은 두 항목을 모두 철회한다. 회원 앱은 다음 실행 때 반영한다.
- `admin_find_analytics_consent_member(actor, actor_session, search_query)`: 분석 동의 철회 화면의 회원 검색(#257, service_role 전용). 닉네임 또는 이메일 완전 일치(대소문자 무시)로 1명을 찾아 `{user_id, nickname, provider, email, usage_analysis, overseas_transfer}`를 돌려주고 없으면 null이다. 항목 상태는 최근 기록이 동의면 `agreed`, 동의했다가 철회했으면 `withdrawn`, 동의한 적 없으면 `none`이다. Apple 가입 회원은 이메일 가리기 중계 주소일 수 있어 email을 null로 준다. 이메일·동의 상태를 보여 주므로 `admin_console_access_logs`에 `analytics_consent`로 조회 기록을 남긴다.
- `admin_withdraw_analytics_consent_member(actor, actor_session, target_user, withdraw_usage_analysis, withdraw_overseas_transfer)`: 검색한 회원 ID로 고른 항목만 철회하고 바뀐 회원 정보를 같은 모양으로 돌려준다(#257). 이메일 철회와 같은 `private.withdraw_analytics_consent`를 써 운영자 기록·삭제 요청 규칙이 같다.
- `private.amplitude_deletion_jobs`: 앱에서 두 항목 동의 상태를 철회하면(`consent_withdrawn`) Amplitude 삭제를 요청한다. 운영자 이메일 철회와 회원 삭제(`account_deleted`, 탈퇴·만 14세 미만 정리 공통 트리거)는 동의 이력 없이 수집한 이전 빌드 데이터도 지워야 해 이력과 관계없이 항상 요청한다. 수집된 적 없는 ID는 Amplitude가 무시한다(`ignore_invalid_id`). 탈퇴 후에도 처리해야 해서 profiles와 연결하지 않고, 회원별 대기 중 요청은 하나만 둔다.
- `claim_amplitude_deletions()`·`finish_amplitude_deletions(claim_id, succeeded, error_code)`: service_role 전용. 100명씩 5분 lease로 가져가고, 실패하면 2분부터 두 배씩 최대 6시간 간격으로 계속 다시 시도한다. 지난 lease의 결과는 반영하지 않는다.
- pg_cron `amplitude-deletion-dispatch`가 10분마다 처리할 요청이 있을 때만 Vault의 `amplitude_deletion_url`/`amplitude_deletion_secret`으로 Edge Function을 부른다. 설정 전에는 호출하지 않는다. `amplitude-deletion-cleanup`이 매일 03:40(KST)에 처리 끝난 지 35일(Amplitude 처리 기간) 지난 요청을 지운다.

## 9. DB에 두지 않는 것

최근 검색어(기기 저장), 온보딩 완료 여부, 로그인 전 공유 임시 데이터, 일반 툴팁 노출 여부, Analytics 이벤트(Amplitude에만 보낸다. 선택 동의 기록은 위 8-2), 추천. ALL·FOLDER·상품 상세 첫 진입 안내는 위 계정별 서버 기록으로 관리한다.

## 10. 확인 필요 (PM·팀 결정 대기)

- 닉네임 "한글"에 자음·모음 단독(ㄱ, ㅏ)을 허용할지. 지금은 허용하지 않는다
- 차단 해제 화면 없음. 차단 방향은 RPT-004 단방향으로 확정했으며, 앱 모달의 "서로의 게시글" 문구는 후속 작업에서 맞춘다.
- 영구 제한 상태에서 JWT가 이미 만료된 경우의 안내 흐름은 사용자 확인으로 유지한다. [MODERATION_API.md](MODERATION_API.md)의 실기기 QA가 남아 있다.
- CSV 한도 초과 시 신규 버킷 선택 순서: 기존 DB 설계는 상품 많은 순, 현재 CSV 저장 계획은 최초 등장 순이다. 이번에 구체화된 기준에는 우선순위가 없어 추가 확인한다.
- IMP-005 원화 판별 규칙 미완료: 검증된 스토어·도메인 목록을 PM과 확정해야 한다. 현재 실사용 CSV 가격은 모두 null이다.
- IMP-006의 기존 정보 유지와 PDT-008의 소장 시 위시레벨 제거가 충돌한다. 현재 소장 Y를 추가하면 공통 규칙대로 위시레벨을 비우며, 명세 예외를 PM과 확인한다.
- 운영자가 숨긴 글을 작성자 본인에게 보여줄지, 작성자가 지운 글·댓글 원문 보관 기간
- URL 정규화 규칙(쿼리스트링, 끝 슬래시)
- 기능명세 문구 수정 요청: FLD-002 색상·중복명 허용, IMP-008 중복 허용, SAVE-002·004·IMP-007 HTTP(S)
