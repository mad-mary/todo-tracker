const test = require('node:test');
const assert = require('node:assert/strict');
const { createFakeNotion } = require('./fake-notion');
const { ensureDatabases, runSync } = require('../electron/sync');
const { applyChange } = require('../electron/apply');
const { readText } = require('../electron/mapping');

const t = (q) => ({ title: [{ type: 'text', text: { content: q } }] });
const r = (q) => ({ rich_text: [{ type: 'text', text: { content: q } }] });

function sample() {
  return {
    todos: {
      '2026-12-06': [{ id: 1, text: '어제 할일', tags: [10], memo: '', completed: false, startTime: null, elapsedTime: 0, running: false, onHold: false, holdHistory: [] }],
      '2026-12-07': [{ id: 2, text: '오늘 할일', tags: [], memo: '메모', completed: true, startTime: null, elapsedTime: 1800000, running: false, onHold: false, holdHistory: [], estimatedMinutes: 30, scheduledAt: '09:00' }],
    },
    tags: [{ id: 10, name: 'Delivery', color: '#F59B23' }],
    habits: [{ id: 100, name: '수영', startDate: '2026-12-01', endDate: '2026-12-31', stamp: '💧', color: '#1DB954', days: [1], stamps: { '2026-12-01': true } }],
    diary: { '2026-12-07': [{ id: 200, text: '생각 하나', time: '10:00', source: 'manual' }] },
    tbBlocked: [{ id: 1, label: '점심', start: '12:00', end: '13:00', days: [1, 2, 3, 4, 5] }],
    pfCatOverrides: {},
  };
}

async function setup() {
  const fake = createFakeNotion();
  const dbIds = await ensureDatabases(fake.client, 'parent');
  let state = { items: {} };
  let data = sample();
  let n = 0;
  const genId = () => 9000 + (++n);
  const sync = async (full = false) => {
    const res = await runSync({ client: fake.client, dbIds, state, snapshot: data, full, now: fake.now, genId });
    state = res.state;
    for (const c of res.changes) applyChange(data, c);
    return res;
  };
  return { fake, dbIds, sync, getData: () => data, setData: (d) => { data = d; }, getState: () => state };
}

const findTodo = (data, id) => Object.values(data.todos).flat().find((x) => x.id === id);

test('DB를 4개 만들고 다시 부르면 재사용한다', async () => {
  const fake = createFakeNotion();
  const a = await ensureDatabases(fake.client, 'parent');
  const b = await ensureDatabases(fake.client, 'parent');
  assert.deepEqual(a, b);
  assert.equal(fake.dbs.size, 4);
  const c = await ensureDatabases(fake.client, 'parent', a);
  assert.deepEqual(a, c);
});

test('처음 동기화하면 모든 항목을 올리고, 바뀐 게 없으면 아무것도 안 한다', async () => {
  const s = await setup();
  const first = await s.sync();
  assert.equal(first.stats.created, 2 + 1 + 1 + 3);
  assert.equal(first.changes.length, 0);
  const before = s.fake.calls.length;
  const second = await s.sync();
  assert.deepEqual(second.stats, { pulled: 0, created: 0, updated: 0, archived: 0, deletedLocal: 0 });
  const writes = s.fake.calls.slice(before).filter((c) => c !== 'queryDatabase');
  assert.deepEqual(writes, []);
  const third = await s.sync(true);
  assert.equal(third.changes.length, 0);
  assert.equal(third.stats.created + third.stats.updated, 0);
});

test('앱에서 고치면 그 항목만 올린다', async () => {
  const s = await setup();
  await s.sync();
  findTodo(s.getData(), 1).text = '고친 할일';
  const res = await s.sync();
  assert.equal(res.stats.updated, 1);
  const page = s.fake.pages.get(s.getState().items['todo:2026-12-06:1'].pageId);
  assert.equal(readText(page.properties.할일), '고친 할일');
});

test('노션에서 제목·상태·날짜·태그를 고치면 앱에 반영된다', async () => {
  const s = await setup();
  await s.sync();
  const pageId = s.getState().items['todo:2026-12-06:1'].pageId;
  s.fake.user.edit(pageId, {
    할일: t('노션에서 고침'),
    상태: { select: { name: '완료' } },
    날짜: { date: { start: '2026-12-08' } },
    태그: { multi_select: [{ name: 'Delivery' }, { name: '새태그' }] },
  });
  const res = await s.sync();
  const todo = findTodo(s.getData(), 1);
  assert.equal(todo.text, '노션에서 고침');
  assert.equal(todo.completed, true);
  assert.ok(s.getData().todos['2026-12-08'].some((x) => x.id === 1));
  assert.ok(!s.getData().todos['2026-12-06'].some((x) => x.id === 1));
  assert.equal(todo.tags.length, 2);
  assert.ok(s.getData().tags.some((x) => x.name === '새태그'));
  assert.ok(res.changes.some((c) => c.kind === 'setting' && c.item.name === 'tags'));
  assert.ok(s.getState().items['todo:2026-12-08:1']);
  assert.equal(s.getState().items['todo:2026-12-06:1'], undefined);
  const again = await s.sync();
  assert.equal(again.changes.length, 0);
  assert.equal(again.stats.updated, 0);
});

test('노션에서 새로 추가한 행은 ID를 붙여 앱에 들어온다', async () => {
  const s = await setup();
  await s.sync();
  const pid = s.fake.user.add(s.dbIds.todo, { 할일: t('노션에서 추가'), 날짜: { date: { start: '2026-12-07' } } });
  const res = await s.sync();
  const added = s.getData().todos['2026-12-07'].find((x) => x.text === '노션에서 추가');
  assert.ok(added);
  assert.equal(res.stats.updated, 1); // ID·데이터 다시 쓰기
  assert.equal(readText(s.fake.pages.get(pid).properties.ID), String(added.id));
  const again = await s.sync();
  assert.equal(again.changes.length + again.stats.updated + again.stats.created, 0);
});

test('노션에서 보관하면 전체 동기화 때 앱에서도 지운다', async () => {
  const s = await setup();
  await s.sync();
  s.fake.user.archive(s.getState().items['diary:2026-12-07:200'].pageId);
  await s.sync(true);
  assert.equal(s.getData().diary['2026-12-07'].length, 0);
  assert.equal(s.getState().items['diary:2026-12-07:200'], undefined);
});

test('앱에서 지우면 노션 페이지를 보관한다', async () => {
  const s = await setup();
  await s.sync();
  const pid = s.getState().items['habit:100'].pageId;
  s.getData().habits = [];
  const res = await s.sync();
  assert.equal(res.stats.archived, 1);
  assert.equal(s.fake.pages.get(pid).archived, true);
});

test('양쪽에서 같은 항목을 고치면 앱 쪽이 남는다', async () => {
  const s = await setup();
  await s.sync();
  s.fake.user.edit(s.getState().items['todo:2026-12-07:2'].pageId, { 메모: r('노션 메모') });
  findTodo(s.getData(), 2).memo = '앱 메모';
  await s.sync();
  assert.equal(findTodo(s.getData(), 2).memo, '앱 메모');
  assert.equal(readText(s.fake.pages.get(s.getState().items['todo:2026-12-07:2'].pageId).properties.메모), '앱 메모');
});

test('설정(작업 불가 시간)도 노션에서 바꾸면 들어온다', async () => {
  const s = await setup();
  await s.sync();
  s.fake.user.edit(s.getState().items['setting:tbBlocked'].pageId, { 데이터: r('[]') });
  await s.sync();
  assert.deepEqual(s.getData().tbBlocked, []);
});

test('기록이 없어도 내용이 같은 페이지는 새로 만들지 않고 연결한다', async () => {
  const s = await setup();
  await s.sync();
  const fresh = await runSync({ client: s.fake.client, dbIds: s.dbIds, state: { items: {} }, snapshot: s.getData(), now: s.fake.now });
  assert.equal(fresh.stats.created, 0);
  assert.equal(fresh.changes.length, 0);
});

test('2000자 넘는 글도 잘라 올리고 그대로 읽는다', async () => {
  const s = await setup();
  const long = '가'.repeat(4500);
  s.getData().diary['2026-12-07'][0].text = long;
  await s.sync();
  const fresh = await runSync({ client: s.fake.client, dbIds: s.dbIds, state: { items: {} }, snapshot: { todos: {}, diary: {}, habits: [], tags: [] }, now: s.fake.now });
  const entry = fresh.changes.find((c) => c.kind === 'diary').item.entry;
  assert.equal(entry.text, long);
});

test('같은 ID의 할일이 여러 날짜에 있어도 각각 따로 동기화한다', async () => {
  const s = await setup();
  const copy = { ...findTodo(s.getData(), 1), completed: true };
  s.getData().todos['2026-12-07'].push(copy);
  const res = await s.sync();
  assert.equal(res.stats.created, 3 + 1 + 1 + 3);
  s.fake.user.edit(s.getState().items['todo:2026-12-07:1'].pageId, { 할일: t('둘째 날 것만') });
  await s.sync();
  assert.equal(s.getData().todos['2026-12-07'].find((x) => x.id === 1).text, '둘째 날 것만');
  assert.equal(s.getData().todos['2026-12-06'].find((x) => x.id === 1).text, '어제 할일');
});
