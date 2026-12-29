(() => {
  'use strict';
  const cloud = window.CINELIQ_CLOUD;
  const api = cloud.analytics;
  const find = selector => document.querySelector(selector);
  const names = new Map((window.CAMERA_TECHNIQUES || []).map(item => [item.id, item.ko]));
  let version = 0;
  let memberVersion = 0;
  let allowed = false;
  let page = 0;
  let search = '';
  let memberBusy = false;
  let hasMore = false;

  function number(value) {
    return value == null ? '기록 없음' : Number(value).toLocaleString('ko-KR');
  }

  function textElement(tag, text) {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
  }

  function clearPrivateContent() {
    find('#dashboardContent').hidden = true;
    for (const selector of ['#dashboardMembers','#dashboardMetrics','#dashboardDaily','#dashboardChart','#dashboardTopViews','#dashboardTopBookmarks']) find(selector).replaceChildren();
    ++memberVersion;
  }

  function rankings(selector, rows, missing) {
    const list = find(selector);
    list.replaceChildren();
    if (!rows?.length) { list.append(textElement('li', missing)); return; }
    for (const row of rows) list.append(textElement('li', `${names.get(row.technique_id) || row.technique_id} · ${number(row.count)}`));
  }

  function paintOverview(data) {
    const metrics = [
      ['전체 가입 회원',data.members_total],['오늘 신규 가입',data.members_today],
      ['최근 7일 신규 가입',data.members_7d],['최근 30일 신규 가입',data.members_30d],
      ['최근 7일 활동 회원',data.active_7d],['최근 30일 활동 회원',data.active_30d],['전체 기법 조회',data.views_total],
    ];
    const root = find('#dashboardMetrics');
    root.replaceChildren();
    for (const [label,value] of metrics) {
      const card = document.createElement('div');
      card.className = 'dashboard-metric';
      card.append(textElement('h2', label), textElement('p', number(value)));
      root.append(card);
    }
    find('#dashboardPeriod').textContent = data.started_at
      ? `활동·조회 수집 시작: ${new Date(data.started_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})} (한국 시간). 로그인 회원 기준, 같은 기법 하루 1회. ${data.enabled ? '' : '현재 수집 중지 상태입니다.'} 최근 접속을 확정하는 통계가 아닙니다.`
      : '활동·조회 수집 전입니다. 과거 기록을 소급 생성하지 않습니다. 가입 통계와 현재 북마크 수는 기존 데이터 기준입니다.';
    const body = find('#dashboardDaily');
    const chart = find('#dashboardChart');
    body.replaceChildren();
    chart.replaceChildren();
    const maximum = Math.max(1, ...data.daily.flatMap(row => [Number(row.signups), Number(row.active || 0)]));
    for (const row of data.daily) {
      const line = document.createElement('tr');
      line.append(textElement('th', row.date), textElement('td', number(row.signups)), textElement('td', number(row.active)));
      line.firstElementChild.scope = 'row';
      body.append(line);
      const column = document.createElement('div');
      column.className = 'dashboard-chart-column';
      column.title = `${row.date}: 가입 ${number(row.signups)}, 활동 ${number(row.active)}`;
      for (const [index,value] of [row.signups,row.active].entries()) {
        if (value == null) continue;
        const bar = document.createElement('span');
        bar.className = 'dashboard-chart-bar' + (index ? ' active' : '');
        bar.style.height = `${Math.max(0,Number(value)) / maximum * 100}%`;
        column.append(bar);
      }
      chart.append(column);
    }
    rankings('#dashboardTopViews',data.top_views,data.started_at ? '집계된 조회가 없습니다.' : '수집 전입니다.');
    rankings('#dashboardTopBookmarks',data.top_bookmarks,'저장된 북마크가 없습니다.');
  }

  function paintPaging() {
    find('#dashboardPrevious').disabled = memberBusy || !allowed || page === 0;
    find('#dashboardNext').disabled = memberBusy || !allowed || !hasMore;
    find('#dashboardMemberSearch button').disabled = memberBusy || !allowed;
    find('#dashboardPage').textContent = `${page + 1} 페이지`;
  }

  async function loadMembers() {
    if (!allowed) return;
    const current = ++memberVersion;
    const sessionVersion = version;
    memberBusy = true;
    paintPaging();
    find('#dashboardMembers').replaceChildren();
    find('#dashboardMemberStatus').textContent = '회원 목록을 불러오는 중입니다.';
    try {
      const result = await api.memberList(search,page);
      if (sessionVersion !== version || current !== memberVersion || !allowed) return;
      for (const row of result.members) {
        if (Object.keys(row).sort().join(',') !== 'display_name,gender') throw Error('Unexpected member fields');
      }
      for (const row of result.members) {
        const line = document.createElement('tr');
        line.append(textElement('td',row.display_name || '이름 미입력'),textElement('td',row.gender || '미입력'));
        find('#dashboardMembers').append(line);
      }
      hasMore = result.has_more === true;
      find('#dashboardMemberStatus').textContent = result.members.length ? '' : '표시할 회원이 없습니다.';
    } catch {
      if (current === memberVersion && sessionVersion === version) {
        hasMore = false;
        find('#dashboardMemberStatus').textContent = '회원 목록을 불러오지 못했습니다. 새로고침해 주세요.';
      }
    } finally {
      if (current === memberVersion && sessionVersion === version) { memberBusy = false; paintPaging(); }
    }
  }

  async function load() {
    const current = ++version;
    allowed = false;
    clearPrivateContent();
    find('#refreshDashboard').disabled = true;
    find('#dashboardStatus').textContent = '관리자 권한을 확인하고 있습니다.';
    try {
      const session = await cloud.members.session();
      if (current !== version) return;
      if (!session) { find('#dashboardStatus').textContent = 'CINELIQ에서 관리자 계정으로 로그인한 후 다시 열어 주세요.'; return; }
      const administrator = await api.isAdmin();
      if (current !== version) return;
      if (!administrator) { find('#dashboardStatus').textContent = '관리자만 이용할 수 있습니다.'; return; }
      const data = await api.overview();
      if (current !== version) return;
      allowed = true;
      paintOverview(data);
      find('#dashboardStatus').textContent = '';
      find('#dashboardContent').hidden = false;
      page = 0;
      await loadMembers();
    } catch {
      if (current === version) find('#dashboardStatus').textContent = '관리자 데이터를 불러오지 못했습니다. 서버 설정과 로그인 상태를 확인해 주세요.';
    } finally {
      if (current === version) find('#refreshDashboard').disabled = false;
    }
  }

  find('#refreshDashboard').addEventListener('click',load);
  find('#dashboardMemberSearch').addEventListener('submit',event => {
    event.preventDefault();
    if (memberBusy) return;
    search = find('#dashboardSearch').value.trim();
    page = 0;
    void loadMembers();
  });
  find('#dashboardPrevious').addEventListener('click',() => { if (!memberBusy && page > 0) { page--; void loadMembers(); } });
  find('#dashboardNext').addEventListener('click',() => { if (!memberBusy && hasMore) { page++; void loadMembers(); } });
  window.addEventListener('pagehide',() => { ++version; allowed = false; clearPrivateContent(); });
  window.addEventListener('pageshow',event => { if (event.persisted) void load(); });
  async function start() {
    try {
      await cloud.connect();
      cloud.onAuthChange(() => { void load(); });
      await load();
    } catch { find('#dashboardStatus').textContent = '인증 서버에 연결하지 못했습니다.'; }
  }
  void start();
})();
