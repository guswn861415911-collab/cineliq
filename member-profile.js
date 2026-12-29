(() => {
  'use strict';
  const cloud = window.CINELIQ_CLOUD;
  const api = cloud?.analytics;
  const form = document.querySelector('#memberGenderForm');
  if (!api || !form) return;
  const select = form.querySelector('select');
  const custom = form.querySelector('input');
  const button = form.querySelector('button');
  const status = form.querySelector('[role=status]');
  let userId = null;
  let version = 0;
  let busy = false;

  function paint() {
    custom.hidden = select.value !== 'custom';
    custom.required = !custom.hidden;
    button.disabled = busy || !userId;
  }

  async function sync(session) {
    const next = session?.user.id || null;
    if (next === userId) return;
    userId = next;
    const current = ++version;
    select.value = '';
    custom.value = '';
    status.textContent = '';
    busy = Boolean(next);
    paint();
    if (!next) return;
    try {
      const row = await api.profile();
      if (current !== version) return;
      const value = row?.gender || '';
      select.value = ['', '남성', '여성', '응답하지 않음'].includes(value) ? value : 'custom';
      custom.value = select.value === 'custom' ? value : '';
    } catch {
      if (current === version) status.textContent = '선택 정보를 불러오지 못했습니다. 잠시 후 다시 로그인해 주세요.';
    } finally {
      if (current === version) { busy = false; paint(); }
    }
  }

  select.addEventListener('change', paint);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !userId) return;
    const current = version;
    const value = (select.value === 'custom' ? custom.value : select.value).trim();
    if (value.length > 40 || (select.value === 'custom' && !value)) { status.textContent = '40자 이내로 입력해 주세요.'; return; }
    busy = true;
    paint();
    status.textContent = '저장 중입니다.';
    try {
      const session = await cloud.members.session();
      if (current !== version || session?.user.id !== userId) throw Error('Session changed');
      await api.saveGender(value || null, userId);
      if (current === version) status.textContent = value ? '선택 정보를 저장했습니다.' : '성별을 미입력으로 변경했습니다.';
    } catch {
      if (current === version) status.textContent = '저장하지 못했습니다. 로그인 상태를 확인하고 다시 시도해 주세요.';
    } finally {
      if (current === version) { busy = false; paint(); }
    }
  });
  window.addEventListener('cineliq-cloud-ready', async () => {
    cloud.onAuthChange((event, session) => { void sync(session); });
    await sync(await cloud.members.session());
  }, {once:true});
  paint();
})();
