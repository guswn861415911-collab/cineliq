# 관리자·통계 구현 및 운영 반영 기록

## 현재 상태

운영 007·008 적용과 GitHub Pages 배포를 완료했다. 기능 배포 커밋은 9d45ae770d77e1f063ab65bd1075cc1455faa911이며 Pages 작업 52508072319의 success를 확인했다. 활동·조회 수집 시작은 자동 승인 검토가 명시적 수집 동의 부족으로 거절하여 OFF로 유지했다. 기존 자격 증명을 추출하거나 우회하지 않았다. 아래 문서의 '운영 반영 순서'는 재현·복구를 위한 절차이며 현재 상태는 이 기록을 우선한다.

## 운영 DB 검증 기록

- 운영 프로젝트 bjztgycagiartzjiotcc에서 실제 Auth 컬럼, 기존 RLS, FK와 함수 권한을 대조했다. 새 분석 객체가 없는 상태에서 007을 한 트랜잭션으로 적용했고 성공 응답을 확인했다.
- 기존 북마크·폴더·폴더 항목의 적용 전후 행 수와 전체 행 지문이 모두 같았다. 회원 삭제·관리자 지정·데이터 이전은 실행하지 않았다. 운영 개인 행의 실제 값은 문서에 저장하지 않았다.
- 새 테이블 8개 모두 RLS 활성화. 분석 원시 테이블은 anon/authenticated 직접 SELECT 권한이 없다. 프로필은 본인 RLS만 적용되며 관리자도 타인 프로필을 직접 읽는 정책이 없다.
- 운영 SQL의 읽기 전용 역할 검사에서 관리자 RPC 성공, 회원 행의 키가 display_name·gender 두 개임을 확인했다. 일반 authenticated 회원 역할에서는 관리자 목록·통계 및 활동 원시 테이블 접근을 거부했다. 이는 SQL 역할 검사이며 실제 외부 OAuth 재로그인 검증과 구분한다.
- 실제 허용 기법 414개와 공개 집계 RPC 반환 개수 414개가 일치했다. 수집은 이 시점에 OFF다.
- Supabase 공식 pg_cron을 활성화했다. 기존 스케줄러는 없었으며 cineliq-analytics-cleanup 작업을 postgres 소유로 등록했다. 초기 1분 주기로 3회의 succeeded 실행 이력을 확인한 뒤 최종 주기를 */5 * * * *로 변경했다. anon/authenticated는 cron 스키마 USAGE 권한이 없다.
- 008은 최종 스케줄 재현 SQL이다. 롤백은 이 작업만 중지하며 pg_cron 확장을 제거하지 않아 다른 작업에 영향을 주지 않는다. 외부 이메일·메시지 실패 알림은 구성하지 않았고 cron.job_run_details에서 실행 상태를 확인한다.

공식 설치 근거: https://supabase.com/docs/guides/cron/install

## 운영 배포·HTTP·브라우저 결과

- 원본 cineliq main에 정상 fast-forward 푸시했고 Pages 빌드·배포 성공을 확인했다. cineliq-review, OAuth 설정, CNAME, 기존 Google 소유권 인증 파일은 변경하지 않았다.
- index.html, admin-dashboard.html/js/css, analytics.js, member-profile.js, media-cloud.js, app.js, privacy.html, 소유권 인증 HTML과 favicon.svg 모두 HTTP 200이며 기능 배포 커밋의 Git 원본과 바이트 단위로 일치했다. 작업 폴더 CRLF와 배포 LF의 차이는 커밋 원본 비교로 구분했다.
- 공개 집계 RPC는 HTTP 200과 실제 기법 414개를 반환했다. 비로그인 관리자 overview/members RPC는 HTTP 401, 코드 42501로 거부했다.
- 운영 브라우저에서 비로그인 관리자 화면이 로그인 안내만 표시하고 회원 자료를 노출하지 않는 것을 확인했다. 라이브러리 카드와 이미지, 북마크 많은순 + Dolly 검색 조합, 상세 모달의 다음 기법 이동과 닫기, 320px 라이브러리 가로 넘침 없음, 브라우저 오류 로그 없음도 확인했다.
- 실제 운영 관리자 웹 세션으로 회원 표를 여는 검증과 실제 Google·Kakao 재로그인, 실제 iOS/Android는 미검증이다. 관리자 회원 행의 반환 필드는 운영 DB 읽기 전용 역할 검사로 검증했다. 선택 성별의 실제 회원 저장은 임의로 실행하지 않았다.
- 정리 작업의 최종 주기는 5분이며 마지막 실행 상태 succeeded를 확인했다. 신규 프로필과 활동 행은 아직 없고 collection_enabled=false, started_at=null이다.
- 수집 활성화 SQL의 Run 클릭은 자동 승인 검토에서 거절되었다. 실제 수집은 시작하지 않았고 설정을 읽기 전용으로 재확인했다. 조회수·활동 통계는 '수집 전'으로 남으며 관련 조회수 정렬은 사용 불가 상태다. 가입 통계와 현재 북마크 집계는 사용할 수 있다. 회원 UUID·기법 ID·활동 시각 수집 시작에 대한 사용자의 별도 명시적 승인이 필요하다.

## 구현 파일

- admin-dashboard.html / admin-dashboard.js / admin-dashboard.css: 별도 관리자 화면. 회원 목록은 이름·성별만, 통계는 집계만 표시한다. 매 RPC에서 서버 관리자 검증을 수행한다.
- analytics.js: 공개 기법 통계 조회, 5분 클라이언트 캐시, 상세 2초 열람과 실제 조작 활동 기록. 회원별 하루 1회 중복 방지를 서버와 클라이언트에 둔다. 비회원은 기록하지 않는다.
- member-profile.js: 선택 성별 읽기·저장·미입력 전환, 본인 세션 변경과 늦은 응답 보호.
- media-cloud.js: 기존 Supabase 클라이언트에 한정된 RPC wrapper와 본인 프로필 조회 추가. OAuth·연결 함수는 변경하지 않는다.
- app.js / index.html: 관리자 전용 진입 링크, 카드·상세 조회수, 정렬 옵션, 상세 생명주기 연동. 기존 라우팅·기법 탐색·카드 및 이미지 캐러셀은 유지한다.
- privacy.html: 선택 정보와 활동 수집 목적·관리자 열람 범위·보존·삭제 안내 추가. 배포 전 운영자 확인 필요 항목이 남아 있는 기존 고지는 유지한다.
- supabase/007_admin_analytics.sql: 새 테이블 8개, 본인 프로필 RLS, 관리자·공개 집계·활동 기록 RPC, 기존 기법 414개 허용 목록. 기존 Auth·회원·북마크·폴더·미디어 테이블의 행은 변경하지 않는다. 북마크 집계 인덱스만 추가한다.
- supabase/tests/admin_analytics_preflight.sql: 운영 구조를 대조할 읽기 전용 쿼리. 아직 운영에서 실행하지 않았다.
- supabase/rollback/007_admin_analytics.sql: 신규 데이터가 없을 때만 제거하는 롤백. 수집된 데이터가 있으면 예외로 중단한다.

## 재현 가능한 자동 검사

테스트는 사이트 빌드 시스템을 도입하지 않고 Node 테스트 러너와 격리 PostgreSQL(PGlite)만 사용한다.

```powershell
npm.cmd install --prefix work/analytics-test --no-audit --no-fund @electric-sql/pglite@0.6.4
node --test tests/*.test.cjs
node --check analytics.js
node --check member-profile.js
node --check admin-dashboard.js
node --check media-cloud.js
node --check app.js
git diff --check
```

17개 테스트 통과. SQL 테스트 내부 51개 검증은 격리된 메모리 DB에서만 실행했다. 운영 계정·폴더·북마크를 생성하거나 삭제하지 않았다. anon·일반 회원의 관리자 RPC 차단, 위조 관리자 메타데이터 거부, 관리자 미디어 쓰기 OFF 상태에서 통계 읽기, 타인 프로필 접근 차단, 이름·성별 응답만 반환, 이메일 대체 이름 금지, 임의 검색 문자열 처리, 성별 수정·미입력·길이 제한, 반복 조회 제한, 집계·활동 수, 폴더 독립성·RLS 및 테스트 사용자 삭제 CASCADE를 검증했다. 서버 전용 만료 데이터 정리, 빈 상태 롤백, 수집 자료가 있을 때 롤백 차단도 확인했다.

PGlite 검증은 실제 운영 PostgreSQL 다중 연결 부하·경합 테스트를 대신하지 않는다. 동시성은 서버의 고유 키·트랜잭션·회원별 advisory lock으로 설계했으며 실제 다중 연결 검증은 남아 있다.

## 브라우저 검증

```powershell
node tests/serve-admin-preview.cjs
```

이 서버만 media-cloud.js를 tests/fixtures의 모의 구현으로 바꾼다. 운영 HTML은 모의 파일을 참조하지 않는다. 상단에 '로컬 모의 데이터 · 운영 데이터 아님'이 표시된다.

브라우저에서 PC 1280px, 태블릿 768px, 모바일 320px 대시보드 가로 넘침 없음, 회원 목록 2개 열(이름·성별), 미입력 표시, HTML 형태의 이름을 텍스트로 표시, 일반 회원 전환 시 화면 차단, 이름 검색 결과 없음, 390px 회원 정보 화면 넘침 없음, 선택 성별 저장을 확인했다. 모의 관리자 권한 변경 시 링크 갱신 문제를 수정하고 단위 테스트 및 브라우저 재검사를 통과했다. 조회수 정렬 후 첫 카드·조회 표시 변경, Dolly 검색 후 정렬 유지, 상세의 다음 기법 이동·조회 표시 갱신·닫기 동작을 확인했다. 해당 검사에서 브라우저 오류 로그는 없었다.

실제 iOS/Android와 실제 외부 OAuth는 미검증이다. 기존 브라우저 회귀 스크립트 전체 실행과 스크린 리더 수동 검증도 아직 하지 않았다. 운영 SQL 역할 검사·스케줄러 실행 확인은 위 기록과 같으며 운영 HTTP·브라우저 검사는 배포 후 추가한다.

## 운영 반영 순서

1. Supabase 콘솔 로그인 복원. 운영 프로젝트 URL이 media-config.js와 일치하는지 확인한다. 콘솔 토큰·service_role·Client Secret을 채팅이나 파일로 복사하지 않는다.
2. preflight SQL로 실제 RLS·FK·함수 권한·Auth 컬럼·기존 행 수를 확인한다. 동명 신규 객체가 있거나 006과 다르면 적용하지 않고 대조한다. 기존 테이블의 전체 행이 바뀌지 않았는지 적용 전후 비교한다.
3. 007을 한 트랜잭션으로 적용한다. 관리자 지정은 하지 않는다. collection_enabled는 false로 유지한다. 새 함수의 실행 권한과 기존 RLS가 유지되는지 확인한다.
4. 기존 관리자 세션과 일반 회원 세션으로 읽기 검증한다. 실제 사용자 자료를 테스트 목적으로 수정하지 않는다. 관리자 회원 RPC의 응답 키를 이름·성별로 한정했는지 확인한다.
5. 브랜치 변경을 검증한 뒤 원본 cineliq main에 병합·배포한다. cineliq-review는 대상이 아니다. Google Search Console 인증 파일·CNAME·OAuth 설정은 그대로 유지한다.
6. 공개 HTML·JS·CSS·파비콘·인증 파일의 HTTP 응답, 관리자/일반 회원 UI, 선택 성별과 정렬의 운영 API 연동을 확인한다.
7. 수집 고지와 보존 정리 작업을 확인한 뒤 수집을 활성화한다. pg_cron이 실제 설치되어 있으면 관리 권한으로 일일 정리 작업을 등록할 수 있다. 확장 설치나 스케줄 등록을 추정해 실행하지 않는다. 정리는 service_role 또는 운영 DB 관리자만 cineliq_cleanup_analytics()를 실행한다. 실행 이력·실패 알림까지 확인하기 전에는 정기 정리가 된다고 보고하지 않는다.

활성화는 콘솔에서 다음 SQL을 실행하며, started_at은 최초 시각을 유지한다. 정기 정리와 운영 확인이 끝나기 전에는 실행하지 않는다.

```sql
begin;
update public.cineliq_analytics_settings
set collection_enabled = true, started_at = coalesce(started_at, now())
where singleton;
commit;
```

## 운영 복구

먼저 collection_enabled=false로 수집을 멈춘다. 프런트는 기능 커밋을 되돌리고 Pages 반영을 확인한다. 새 테이블에 개인 프로필·활동 데이터가 있으면 보존한 채 중지하는 것을 기본으로 한다. 해당 데이터의 백업·삭제는 별도 승인 없이 실행하지 않는다. 빈 상태에서만 rollback SQL을 사용할 수 있다. 기존 관리자·미디어·회원·북마크·폴더·Storage·RLS는 롤백에서 제거하지 않는다.
