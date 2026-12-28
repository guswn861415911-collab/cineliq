# 관리자·분석 SQL 검토 초안

실행 금지: 실제 운영 구조 대조 및 승인 전 설계 자료다. 아래는 테이블/RLS와 관리자 검사 초안이며 집계·쓰기 RPC, 실제 기법 목록 seed, 정리 함수는 후속 구현 대상이다. 이 SQL만으로 대시보드가 작동하지 않는다. migration 디렉터리에 넣지 않아 자동 적용 대상에서 제외한다.

```sql
begin;

create table public.cineliq_member_profiles (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  gender text check (
    gender is null or (gender = btrim(gender) and char_length(gender) between 1 and 40)
  )
);
alter table public.cineliq_member_profiles enable row level security;
revoke all on public.cineliq_member_profiles from public, anon, authenticated;
grant select, insert, delete on public.cineliq_member_profiles to authenticated;
grant update (gender) on public.cineliq_member_profiles to authenticated;
create policy cineliq_profiles_read_own on public.cineliq_member_profiles
  for select to authenticated using ((select auth.uid()) = user_id);
create policy cineliq_profiles_insert_own on public.cineliq_member_profiles
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy cineliq_profiles_update_own on public.cineliq_member_profiles
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy cineliq_profiles_delete_own on public.cineliq_member_profiles
  for delete to authenticated using ((select auth.uid()) = user_id);

create table public.cineliq_analytics_settings (
  singleton boolean primary key default true check (singleton),
  collection_enabled boolean not null default false,
  started_at timestamptz,
  time_zone text not null default 'Asia/Seoul' check (time_zone = 'Asia/Seoul'),
  check (not collection_enabled or started_at is not null)
);
insert into public.cineliq_analytics_settings (singleton) values (true);

create table public.cineliq_technique_catalog (
  technique_id text primary key check (technique_id ~ '^CAM-[0-9]{3}$')
);

create table public.cineliq_technique_totals (
  technique_id text primary key references public.cineliq_technique_catalog(technique_id),
  views_total bigint not null default 0 check (views_total >= 0)
);

create table public.cineliq_technique_daily_views (
  technique_id text not null references public.cineliq_technique_catalog(technique_id),
  view_date date not null,
  views bigint not null default 0 check (views >= 0),
  primary key (technique_id, view_date)
);
create index cineliq_daily_views_date_idx
  on public.cineliq_technique_daily_views (view_date, technique_id);

create table public.cineliq_view_dedupe (
  user_id uuid not null references auth.users(id) on delete cascade,
  technique_id text not null references public.cineliq_technique_catalog(technique_id),
  view_date date not null,
  primary key (user_id, technique_id, view_date)
);
create index cineliq_view_dedupe_date_idx on public.cineliq_view_dedupe (view_date);

create table public.cineliq_member_last_activity (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_active_at timestamptz not null
);
create index cineliq_member_last_activity_time_idx
  on public.cineliq_member_last_activity (last_active_at desc);

create table public.cineliq_activity_daily (
  user_id uuid not null references auth.users(id) on delete cascade,
  activity_date date not null,
  last_active_at timestamptz not null,
  primary key (user_id, activity_date)
);
create index cineliq_activity_daily_date_idx
  on public.cineliq_activity_daily (activity_date, user_id);

alter table public.cineliq_analytics_settings enable row level security;
alter table public.cineliq_technique_catalog enable row level security;
alter table public.cineliq_technique_totals enable row level security;
alter table public.cineliq_technique_daily_views enable row level security;
alter table public.cineliq_view_dedupe enable row level security;
alter table public.cineliq_member_last_activity enable row level security;
alter table public.cineliq_activity_daily enable row level security;

revoke all on table
  public.cineliq_analytics_settings,
  public.cineliq_technique_catalog,
  public.cineliq_technique_totals,
  public.cineliq_technique_daily_views,
  public.cineliq_view_dedupe,
  public.cineliq_member_last_activity,
  public.cineliq_activity_daily
from public, anon, authenticated;

create function public.cineliq_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.cineliq_admins where user_id = auth.uid()
  );
$$;
revoke all on function public.cineliq_is_admin() from public, anon, authenticated;
grant execute on function public.cineliq_is_admin() to authenticated;

create index cineliq_favorites_technique_analytics_idx
  on public.cineliq_favorites (technique_id);

commit;
```

분석 테이블에는 직접 SELECT/INSERT 정책을 추가하지 않는다. RLS 기본 거부와 권한 회수로 브라우저의 분석 개인 행 직접 접근을 차단하고 제한된 RPC만 허용한다. 선택 입력 프로필은 위의 본인 전용 정책만 적용한다. 관리자에게 타인 프로필 직접 SELECT 정책을 부여하지 않는다.

## 후속 RPC 필수 구현 조건

1. 모든 새 함수는 생성과 같은 트랜잭션 안에서 PUBLIC/anon/authenticated의 기본 실행 권한을 명시적으로 회수하고 필요한 역할에만 부여한다.
2. 관리자 함수 진입부는 auth.uid()가 없거나 cineliq_is_admin()이 false이면 SQLSTATE 42501로 거부한다. definer의 RLS 우회 때문에 이 검사를 생략하면 안 된다.
3. 수집 함수는 활성 상태, auth.uid(), 실제 catalog ID를 검사한다. 서버 시간의 Asia/Seoul 날짜를 사용한다. dedupe INSERT ... ON CONFLICT DO NOTHING RETURNING으로 성공한 요청에만 일별·누적 UPSERT를 수행한다. 전체 처리는 한 트랜잭션이다.
4. 활동 갱신은 사용자 행 잠금/조건부 UPSERT로 동시성을 처리한다. 5분 이내 요청은 새 날짜가 아닌 한 갱신하지 않는다. auth.uid() 외의 UUID를 인자로 받지 않는다.
5. 공개 집계 함수는 집계 숫자와 기준시각만 반환한다. 관리자 회원 RPC의 행은 display_name, gender 두 필드만 반환한다. UUID·가입일·최근 활동일·개인별 북마크/폴더 수·회원 상태·이메일·토큰·개인 설정·인증 identity 원문은 포함하지 않는다. 이름/성별은 textContent로 표시한다. 이름이 없으면 이메일을 대신 사용하지 않는다. 성별 null은 '미입력'으로 표시한다.
6. 기법 catalog는 승인된 배포의 실제 고유 ID 목록과 비교해 seed한다. 새 콘텐츠 배포 시 catalog 동기화가 필요하다. 중복 ID·누락 ID 검증 없이 하드코딩한 범위로 채우지 않는다.
7. collection_enabled=false로 설치하며 시작 시각 기록과 활성화는 별도 운영 승인 후 한 트랜잭션으로 수행한다. 권한 부여 SQL은 이 초안에 포함하지 않는다.
8. 프로필 gender는 선택 입력이고 null로 지울 수 있다. 운영자 권한과 무관한 사용자 입력값이다. 이름·프로필 사진·OAuth 정보에서 추론하거나 성별 관련 새 OAuth scope를 요청하지 않는다. 프로필 수집 고지와 화면 준비 전에는 사용자 입력 기능을 활성화하지 않는다.

## 롤백 초안

실행 전 새 데이터 유무·함수 의존 관계·해당 배포가 생성한 객체인지 확인한다. 아래는 미수집 상태에서만 사용할 신규 테이블 제거 예시다. 수집 후에는 기본적으로 비활성화해 보존하고, 삭제를 따로 승인받는다. 후속 RPC는 실행 권한을 먼저 회수한 뒤 정확한 함수 시그니처별로 삭제해야 하므로 여기서는 실행 가능한 전체 롤백으로 제시하지 않는다.

```sql
begin;
update public.cineliq_analytics_settings set collection_enabled = false where singleton;
drop index public.cineliq_favorites_technique_analytics_idx;
drop table public.cineliq_activity_daily;
drop table public.cineliq_member_last_activity;
drop table public.cineliq_view_dedupe;
drop table public.cineliq_technique_daily_views;
drop table public.cineliq_technique_totals;
drop table public.cineliq_technique_catalog;
drop table public.cineliq_analytics_settings;
drop table public.cineliq_member_profiles;
drop function public.cineliq_is_admin();
commit;
```

기존 cineliq_can_write(), cineliq_admins, 기존 RLS, Auth, Storage, 북마크·폴더 데이터는 삭제·수정하지 않는다. 이름이 충돌하는 기존 객체가 발견되면 IF NOT EXISTS로 넘어가지 말고 작업을 중단해 구조를 대조한다.
