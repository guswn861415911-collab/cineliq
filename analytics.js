(() => {
  'use strict';
  const cloud = window.CINELIQ_CLOUD;
  const api = cloud?.analytics;
  const sortModes = {views:'views_total', views_asc:'views_total', popular:'views_7d', bookmarks:'bookmarks'};
  let statistics = null;
  let rows = new Map();
  let currentUserId = null;
  let sessionVersion = 0;
  let roleVersion = 0;
  let lastActivity = 0;
  let recording = false;
  let detailId = null;
  let detailTimer;
  let loadTime = 0;
  let request = null;
  const recorded = new Set();

  function koreanDay() {
    return new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date());
  }

  function displayCounts() {
    document.querySelectorAll('[data-view-count]').forEach(element => {
      const count = rows.get(element.dataset.viewCount)?.views_total;
      element.hidden = count == null;
      element.textContent = count == null ? '' : `조회 ${Number(count).toLocaleString('ko-KR')}`;
      element.title = '로그인 회원 기준 · 같은 기법 하루 1회 · 수집 시작 이후';
    });
    const select = document.querySelector('#sortSelect');
    if (!select) return;
    for (const option of select.options) {
      if (!Object.hasOwn(sortModes, option.value)) continue;
      option.disabled = !statistics || (option.value !== 'bookmarks' && !statistics.started_at);
    }
  }

  async function refresh() {
    if (!api || request || Date.now() - loadTime < 300000) return request;
    request = api.stats().then(value => {
      if (!value || !Array.isArray(value.techniques)) throw Error('Invalid statistics');
      statistics = value;
      rows = new Map(value.techniques.map(row => [row.technique_id, row]));
      loadTime = Date.now();
      displayCounts();
      window.dispatchEvent(new Event('cineliq-statistics'));
    }).catch(() => {
      const status = document.querySelector('#analyticsStatus');
      if (status) status.textContent = '조회·인기 통계를 불러오지 못했습니다. 기존 검색과 기법 탐색은 계속 이용할 수 있습니다.';
    }).finally(() => { request = null; });
    return request;
  }

  async function record(techniqueId = null) {
    if (!api || !currentUserId || !statistics?.enabled || document.visibilityState !== 'visible') return;
    const version = sessionVersion;
    const key = techniqueId ? `${currentUserId}:${koreanDay()}:${techniqueId}` : null;
    if (key && recorded.has(key)) return;
    if (!techniqueId && (recording || Date.now() - lastActivity < 300000)) return;
    if (key) recorded.add(key);
    else { recording = true; lastActivity = Date.now(); }
    try {
      const response = await api.record(techniqueId);
      if (version !== sessionVersion) return;
      if (response.enabled) lastActivity = Date.now();
      else {
        statistics.enabled = false;
        if (key) recorded.delete(key);
      }
    } catch {
      if (key) recorded.delete(key);
    } finally {
      if (version === sessionVersion) recording = false;
    }
  }

  function scheduleDetail() {
    clearTimeout(detailTimer);
    if (!detailId || document.visibilityState !== 'visible') return;
    const expectedId = detailId;
    detailTimer = setTimeout(() => {
      if (detailId === expectedId && !document.querySelector('#detailModal')?.hidden) void record(expectedId);
    }, 2000);
  }

  async function sync(session) {
    const nextUserId = session?.user.id || null;
    const changed = nextUserId !== currentUserId;
    const roleRequest = ++roleVersion;
    if (changed) {
      currentUserId = nextUserId;
      ++sessionVersion;
      lastActivity = 0;
      recording = false;
      clearTimeout(detailTimer);
    }
    const links = document.querySelectorAll('[data-admin-dashboard]');
    links.forEach(link => { link.hidden = true; });
    if (!nextUserId) return;
    try {
      const allowed = await api.isAdmin();
      if (roleRequest === roleVersion && nextUserId === currentUserId) links.forEach(link => { link.hidden = !allowed; });
    } catch {}
    if (changed && nextUserId === currentUserId) scheduleDetail();
  }

  window.CINELIQ_ANALYTICS = {
    async start() {
      if (!api) return;
      void refresh();
      await sync(await cloud.members.session());
      cloud.onAuthChange((event, session) => { void sync(session); });
      document.addEventListener('pointerdown', event => { if (event.isTrusted) void record(); }, {passive:true});
      document.addEventListener('keydown', event => { if (event.isTrusted) void record(); });
      document.addEventListener('visibilitychange', scheduleDetail);
      window.addEventListener('focus', () => { void refresh(); });
    },
    open(id) { detailId = id; scheduleDetail(); },
    close() { detailId = null; clearTimeout(detailTimer); },
    paint: displayCounts,
    sort(items, mode) {
      const key = sortModes[mode];
      if (!key || !statistics || (mode !== 'bookmarks' && !statistics.started_at)) return items;
      return items.sort((first, second) => {
        const difference = Number(rows.get(second.id)?.[key] || 0) - Number(rows.get(first.id)?.[key] || 0);
        return (mode === 'views_asc' ? -difference : difference) || first.number - second.number;
      });
    },
  };
})();
