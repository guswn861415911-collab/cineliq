const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('detail collection waits, cancels, deduplicates and respects session changes and filters', async () => {
  const timers = new Map(), events = new Map(), windowEvents = new Map(), calls = [], callbacks = [];
  const link = {hidden:true}, modal = {hidden:false};
  let timerId = 0;
  let session = {user:{id:'first'}};
  let administrator = true;
  const stats = {started_at:'2026-01-01T00:00:00Z',enabled:true,techniques:[
    {technique_id:'CAM-001',views_total:2,views_7d:1,bookmarks:3},
    {technique_id:'CAM-002',views_total:5,views_7d:4,bookmarks:0},
    {technique_id:'CAM-003',views_total:5,views_7d:2,bookmarks:1},
  ]};
  const document = {
    visibilityState:'visible',
    querySelector:selector => selector === '#detailModal' ? modal : null,
    querySelectorAll:selector => selector === '[data-admin-dashboard]' ? [link] : [],
    addEventListener:(name,callback) => events.set(name,callback),
  };
  const window = {CINELIQ_CLOUD:{analytics:{stats:async()=>stats,isAdmin:async()=>administrator && session?.user.id === 'first',record:async id=>{calls.push({id,user:session.user.id});return{enabled:true,recorded:true};}},members:{session:async()=>session},onAuthChange:callback=>callbacks.push(callback)},addEventListener:(name,callback)=>windowEvents.set(name,callback),dispatchEvent:()=>{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../analytics.js'),'utf8'),{
    window, document, Intl, Date, Event, setTimeout:callback=>{timers.set(++timerId,callback);return timerId;},clearTimeout:id=>timers.delete(id),
  });
  const client = window.CINELIQ_ANALYTICS;
  const flush = async () => { for(let index=0;index<8;index++)await Promise.resolve(); };
  const runTimers = async () => { const waiting=[...timers.values()];timers.clear();waiting.forEach(callback=>callback());await flush(); };
  await client.start();await flush();
  assert.equal(link.hidden,false);
  administrator=false;callbacks[0]('TOKEN_REFRESHED',session);await flush();assert.equal(link.hidden,true,'same UUID role refresh');
  administrator=true;callbacks[0]('SIGNED_IN',session);await flush();assert.equal(link.hidden,false);
  assert.equal(calls.length,0,'listing does not count');
  client.open('CAM-001');assert.equal(calls.length,0,'no immediate count');
  client.close();await runTimers();assert.equal(calls.length,0,'closed before dwell');
  client.open('CAM-001');await runTimers();assert.deepEqual(calls,[{id:'CAM-001',user:'first'}]);
  client.open('CAM-001');await runTimers();assert.equal(calls.length,1,'client duplicate limit');
  client.open('CAM-002');document.visibilityState='hidden';events.get('visibilitychange')();await runTimers();assert.equal(calls.length,1,'background does not count');
  document.visibilityState='visible';events.get('visibilitychange')();await runTimers();assert.equal(calls.length,2,'visible dwell restarts');
  session={user:{id:'second'}};callbacks[0]('SIGNED_IN',session);await flush();assert.equal(link.hidden,true);
  await runTimers();assert.equal(calls.at(-1).user,'second','new session uses own identity');
  events.get('pointerdown')({isTrusted:false});await flush();assert.equal(calls.length,3,'synthetic activity ignored');
  const items=[{id:'CAM-001',number:1},{id:'CAM-002',number:2},{id:'CAM-003',number:3}];
  assert.deepEqual(client.sort([...items],'views').map(item=>item.id),['CAM-002','CAM-003','CAM-001']);
  assert.deepEqual(client.sort([...items],'views_asc').map(item=>item.id),['CAM-001','CAM-002','CAM-003']);
  assert.deepEqual(client.sort([items[0],items[2]],'popular').map(item=>item.id),['CAM-003','CAM-001'],'filtered subset retained');
  assert.deepEqual(client.sort([...items],'bookmarks').map(item=>item.id),['CAM-001','CAM-003','CAM-002']);
  session=null;callbacks[0]('SIGNED_OUT',null);await flush();client.open('CAM-003');await runTimers();assert.equal(calls.length,3,'guest no authenticated tracking');
});
