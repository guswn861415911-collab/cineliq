(() => {
  let administrator = true;
  let gender = null;
  const cloud = window.CINELIQ_CLOUD;
  const rows = Array.from({length:414}, (_,index) => ({technique_id:'CAM-'+String(index+1).padStart(3,'0'),views_total:index,views_7d:index%7,views_30d:index%30,bookmarks:index%4}));
  cloud.analytics = {
    isAdmin:async()=>administrator,
    stats:async()=>({started_at:'2026-12-01T00:00:00Z',enabled:true,techniques:rows}),
    record:async()=>({enabled:true,recorded:true}),
    profile:async()=>({gender}),
    saveGender:async value=>{gender=value;},
    memberList:async (query,page)=>({members:page?[]:[{display_name:'테스트 회원',gender:null},{display_name:'<script>테스트 이름</script>',gender:'여성'}].filter(row=>!query||row.display_name.includes(query)),has_more:page===0&&!query}),
    overview:async()=>{
      if(!administrator)throw Error('Administrator required');
      return {members_total:3,members_today:1,members_7d:2,members_30d:3,active_7d:2,active_30d:3,views_total:12,started_at:'2026-12-01T00:00:00Z',enabled:true,
        daily:Array.from({length:30},(_,index)=>({date:'2026-12-'+String(index+1).padStart(2,'0'),signups:index%3,active:index%5})),
        top_views:[{technique_id:'CAM-001',count:12}],top_bookmarks:[{technique_id:'CAM-002',count:2}]};
    },
  };
  const tools=document.createElement('div');tools.style.cssText='position:relative;padding:8px;background:#fff;color:#000;z-index:99999';tools.setAttribute('aria-label','로컬 모의 테스트 도구');
  tools.append(document.createTextNode('로컬 모의 데이터 · 운영 데이터 아님 '));
  const ordinary=document.createElement('button');ordinary.textContent='일반 회원으로 전환';ordinary.onclick=()=>{administrator=false;window.__mock.admin(false);};
  const admin=document.createElement('button');admin.textContent='테스트 관리자로 전환';admin.onclick=()=>{administrator=true;window.__mock.admin(true);};
  const guest=document.createElement('button');guest.textContent='테스트 로그아웃';guest.onclick=()=>{administrator=false;window.__mock.guest();};
  tools.append(ordinary,admin,guest);document.body.prepend(tools);
})();
