const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {PGlite} = require('../work/analytics-test/node_modules/@electric-sql/pglite');
const root = path.resolve(__dirname, '..');
const administrator = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const first = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const second = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

test('isolated PostgreSQL validates admin permissions, minimal member data, counts, profiles and existing RLS', async () => {
  const db = new PGlite();
  let checks = 0;
  const check = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
  async function as(role, userId, sql, values = []) {
    await db.exec('begin');
    try {
      await db.exec('set local role ' + role);
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [userId || '']);
      const result = await db.query(sql, values);
      await db.exec('commit');
      return result.rows;
    } catch (error) { await db.exec('rollback'); throw error; }
  }
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth;
      create table auth.users (id uuid primary key, created_at timestamptz not null default now(), raw_user_meta_data jsonb default '{}', email text);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema public, auth to anon, authenticated, service_role;
      create table public.cineliq_admins(user_id uuid primary key references auth.users(id) on delete cascade);
      alter table public.cineliq_admins enable row level security;
      revoke all on public.cineliq_admins from public,anon,authenticated;
      create table public.cineliq_settings(singleton boolean primary key default true, writes_enabled boolean default true);
      insert into public.cineliq_settings values (true, false);
      create function public.cineliq_can_write() returns boolean language sql stable security definer set search_path='' as $$
        select exists(select 1 from public.cineliq_admins where user_id=auth.uid()) and exists(select 1 from public.cineliq_settings where writes_enabled) $$;
      revoke all on function public.cineliq_can_write() from public,anon;
      grant execute on function public.cineliq_can_write() to authenticated;`);
    for (const file of ['002_favorites.sql','003_personal_library.sql','006_independent_folders.sql','007_admin_analytics.sql']) await db.exec(fs.readFileSync(path.join(root,'supabase',file),'utf8'));
    await db.exec(fs.readFileSync(path.join(root,'supabase/rollback/007_admin_analytics.sql'),'utf8'));
    check((await db.query("select to_regclass('public.cineliq_analytics_settings') as table_name")).rows[0].table_name,null,'empty rollback removes only new schema');
    check((await db.query("select to_regclass('public.cineliq_favorites') as table_name")).rows[0].table_name,'cineliq_favorites','existing favorites retained on rollback');
    await db.exec(fs.readFileSync(path.join(root,'supabase/007_admin_analytics.sql'),'utf8'));
    await db.query(`insert into auth.users(id,raw_user_meta_data,email) values
      ($1,'{"display_name":"운영자"}','admin@example.invalid'),
      ($2,'{"display_name":"동일 이름","role":"admin"}','private@example.invalid'),
      ($3,'{}','hidden@example.invalid')`,[administrator,first,second]);
    await db.query('insert into public.cineliq_admins values($1)',[administrator]);
    const context={window:{}};vm.runInNewContext(fs.readFileSync(path.join(root,'data.js'),'utf8'),context);
    check((await db.query('select technique_id from public.cineliq_technique_catalog order by 1')).rows.map(row=>row.technique_id),Array.from(context.window.CAMERA_TECHNIQUES,row=>row.id).sort(),'catalog exact IDs');
    await assert.rejects(as('anon',null,'select public.cineliq_admin_overview()'),/permission denied/);checks++;
    await assert.rejects(as('authenticated',first,'select public.cineliq_admin_overview()'),/Administrator required/);checks++;
    await assert.rejects(as('authenticated',first,"select public.cineliq_admin_members()"),/Administrator required/);checks++;
    check((await as('authenticated',first,'select public.cineliq_is_admin() as value'))[0].value,false,'metadata cannot grant admin');
    check((await as('authenticated',administrator,'select public.cineliq_is_admin() as value, public.cineliq_can_write() as writable'))[0],{value:true,writable:false},'read privilege independent of media switch');
    for (const table of ['cineliq_admins','cineliq_view_dedupe','cineliq_activity_daily','cineliq_technique_totals']) {
      await assert.rejects(as('authenticated',first,`select * from public.${table}`),/permission denied/);checks++;
    }
    await assert.rejects(as('authenticated',first,'insert into public.cineliq_admins values ($1)',[first]),/permission denied/);checks++;
    check((await as('authenticated',first,'select public.cineliq_record_activity($1) as value',['CAM-001']))[0].value,{enabled:false,recorded:false},'disabled collection');
    let overview=(await as('authenticated',administrator,'select public.cineliq_admin_overview() as value'))[0].value;
    check(overview.members_total,3,'actual UUID count');check(overview.views_total,null,'no fake history');check(overview.active_7d,null,'no fake active history');
    await as('authenticated',first,'select public.cineliq_set_gender($1,$2)',['여성',first]);
    await as('authenticated',first,'select public.cineliq_set_gender($1,$2)',['직접 입력',first]);
    await assert.rejects(as('authenticated',first,'select public.cineliq_set_gender($1,$2)',['남성',second]),/Session changed/);checks++;
    await assert.rejects(as('authenticated',first,'insert into public.cineliq_member_profiles values($1,$2)',[second,'남성']),/row-level security/);checks++;
    await assert.rejects(as('authenticated',first,'select public.cineliq_set_gender($1,$2)',['a'.repeat(41),first]),/check constraint/);checks++;
    check((await as('authenticated',second,'select * from public.cineliq_member_profiles')).length,0,'other profile not readable');
    check((await as('authenticated',administrator,'select * from public.cineliq_member_profiles')).length,0,'admin has no direct other profile access');
    const memberResponse=(await as('authenticated',administrator,'select public.cineliq_admin_members() as value'))[0].value;
    check(memberResponse.members.length,3,'all members');
    for (const row of memberResponse.members) check(Object.keys(row).sort(),['display_name','gender'],'minimal keys only');
    check(JSON.stringify(memberResponse).includes('@'),false,'no email fallback');
    check(memberResponse.members.some(row=>row.display_name==='이름 미입력'),true,'unnamed member safe label');
    await as('authenticated',first,'select public.cineliq_set_gender(null,$1)',[first]);
    check((await as('authenticated',first,'select gender from public.cineliq_member_profiles'))[0].gender,null,'optional gender removal');
    await assert.rejects(as('authenticated',administrator,'select public.cineliq_admin_members($1,$2,$3)',['',-1,100]),/Invalid member page/);checks++;
    check((await as('authenticated',administrator,'select public.cineliq_admin_members($1) as value',["%' OR true --"]))[0].value.members.length,0,'search literal no injection');
    await db.exec("update public.cineliq_analytics_settings set collection_enabled=true,started_at=now() where singleton");
    await assert.rejects(as('anon',null,"select public.cineliq_record_activity('CAM-001')"),/permission denied/);checks++;
    await assert.rejects(as('authenticated',first,"select public.cineliq_record_activity('CAM-999')"),/Unknown technique/);checks++;
    for(let index=0;index<8;index++) await as('authenticated',first,"select public.cineliq_record_activity('CAM-001')");
    await as('authenticated',second,"select public.cineliq_record_activity('CAM-001')");
    const stats=(await as('anon',null,'select public.cineliq_public_technique_stats() as value'))[0].value;
    check(stats.techniques.find(row=>row.technique_id==='CAM-001').views_total,2,'repeated view dedup per UUID');
    check(stats.techniques.find(row=>row.technique_id==='CAM-001').views_7d,2,'7 day count');
    check((await db.query('select count(*)::int as count from public.cineliq_activity_daily')).rows[0].count,2,'daily activity dedup');
    await as('authenticated',first,"insert into public.cineliq_favorites(user_id,technique_id) values($1,'CAM-001')",[first]);
    await assert.rejects(as('authenticated',second,"delete from public.cineliq_favorites where user_id=$1 returning 1",[first]).then(rows=>{if(rows.length===0)throw Error('RLS correctly denied');}),/RLS correctly denied/);checks++;
    const folder=(await as('authenticated',first,"insert into public.cineliq_folders(name) values('보존 테스트') returning id"))[0].id;
    await as('authenticated',first,"select public.cineliq_set_technique_folders('CAM-001',$1::uuid[],$2::uuid[])",[[folder],[]]);
    await as('authenticated',first,"delete from public.cineliq_favorites where technique_id='CAM-001'");
    check((await as('authenticated',first,'select * from public.cineliq_folder_items')).length,1,'independent folders preserved');
    check((await as('authenticated',second,'select * from public.cineliq_folder_items')).length,0,'existing folder RLS');
    await assert.rejects(as('authenticated',first,'select public.cineliq_cleanup_analytics()'),/permission denied/);checks++;
    await db.query("insert into public.cineliq_view_dedupe values($1,'CAM-002',(now() at time zone 'Asia/Seoul')::date-3)",[second]);
    await db.query("insert into public.cineliq_activity_daily values($1,(now() at time zone 'Asia/Seoul')::date-100,now()-interval '100 days')",[second]);
    await as('service_role',null,'select public.cineliq_cleanup_analytics()');
    check((await db.query("select count(*)::int as count from public.cineliq_view_dedupe where view_date < (now() at time zone 'Asia/Seoul')::date-1")).rows[0].count,0,'expired dedupe removed');
    check((await db.query('select count(*)::int as count from public.cineliq_view_dedupe')).rows[0].count,2,'today dedupe preserved');
    check((await db.query('select count(*)::int as count from public.cineliq_activity_daily')).rows[0].count,2,'expired activity removed, today retained');
    overview=(await as('authenticated',administrator,'select public.cineliq_admin_overview() as value'))[0].value;
    check(overview.views_total,2,'overview total');check(overview.active_7d,2,'actual active members');check(overview.daily.length,30,'daily series count');
    await db.query('delete from auth.users where id=$1',[first]);
    check((await db.query('select count(*)::int as count from public.cineliq_member_profiles where user_id=$1',[first])).rows[0].count,0,'profile delete cascade test user only');
    check((await db.query('select count(*)::int as count from public.cineliq_activity_daily where user_id=$1',[first])).rows[0].count,0,'activity cascade');
    check((await db.query("select views_total::int from public.cineliq_technique_totals where technique_id='CAM-001'")).rows[0].views_total,2,'aggregate preserved');
    await assert.rejects(db.exec(fs.readFileSync(path.join(root,'supabase/rollback/007_admin_analytics.sql'),'utf8')),/Collected data exists/);checks++;
    await db.exec('rollback');
    check((await db.query("select views_total::int from public.cineliq_technique_totals where technique_id='CAM-001'")).rows[0].views_total,2,'rollback refuses collected data loss');
    console.log('Verified isolated assertions:',checks);
  } finally { await db.close(); }
});
