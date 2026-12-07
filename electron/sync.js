// 앱 데이터 ↔ 노션 DB 동기화 엔진
// 실패하면 예외를 던지고 state는 그대로 둔다(다음 동기화에서 이미 만든 페이지는 내용이 같으면 그대로 연결)
// state: { items: { [key]: { pageId, hash } }, lastPullAt }
//  - hash: 마지막으로 노션과 일치했던 속성 해시. 로컬 해시가 다르면 앱에서 바뀐 것, 노션 해시가 다르면 노션에서 바뀐 것
//  - 양쪽이 다 바뀌면 앱 쪽을 남긴다
const { KINDS, SCHEMAS, flatten, toProps, fromPage, hashProps, keyOf, dateOfKey } = require('./mapping');
const { applyChange } = require('./apply');
const { pageTitle } = require('./notion');

const PULL_MARGIN_MS = 2 * 60 * 1000; // 노션 last_edited_time은 분 단위라 여유를 둔다

function todayStr(now) {
  const d = now();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function defaultGenId() {
  let last = 0;
  return () => {
    last = Math.max(Date.now(), last + 1);
    return last;
  };
}

// 부모 페이지 아래에서 DB를 찾거나 만들고, 빠진 속성은 추가한다
async function ensureDatabases(client, parentPageId, known = {}) {
  const ids = {};
  let children = null;
  for (const kind of KINDS) {
    const schema = SCHEMAS[kind];
    let id = known[kind] || null;
    let db = null;
    if (id) {
      try { db = await client.getDatabase(id); } catch { db = null; }
      if (db && db.archived) db = null;
    }
    if (!db) {
      if (!children) children = await client.listChildren(parentPageId);
      const found = children.find((b) => b.type === 'child_database' && b.child_database.title === schema.title);
      if (found) db = await client.getDatabase(found.id);
    }
    if (!db) {
      db = await client.createDatabase({
        parent: { type: 'page_id', page_id: parentPageId },
        title: [{ type: 'text', text: { content: schema.title } }],
        properties: schema.properties,
      });
    } else {
      const have = db.properties || {};
      const missing = {};
      for (const [name, def] of Object.entries(schema.properties)) {
        if (!have[name] && !('title' in def)) missing[name] = def;
      }
      const titleName = Object.keys(have).find((n) => have[n].type === 'title');
      if (titleName && titleName !== schema.titleProp) missing[titleName] = { name: schema.titleProp };
      if (Object.keys(missing).length) db = await client.updateDatabase(db.id, { properties: missing });
    }
    ids[kind] = db.id;
  }
  return ids;
}

async function checkPage(client, pageId) {
  const page = await client.getPage(pageId);
  return { title: pageTitle(page) };
}

async function runSync({ client, dbIds, state, snapshot, full = false, now = () => new Date(), genId = defaultGenId() }) {
  const startedAt = now();
  const st = { items: { ...(state.items || {}) }, lastPullAt: state.lastPullAt || null };
  const working = JSON.parse(JSON.stringify(snapshot));
  if (!Array.isArray(working.tags)) working.tags = [];
  const original = flatten(snapshot);
  const localHash = new Map();
  for (const [key, e] of original) localHash.set(key, hashProps(toProps(e.kind, e.item, snapshot.tags || [])));

  const changes = [];
  const stats = { pulled: 0, created: 0, updated: 0, archived: 0, deletedLocal: 0 };
  const doFull = full || !st.lastPullAt;
  const ctx = { get tags() { return working.tags; }, today: todayStr(now), genId };
  let tagsChanged = false;

  const emit = (change) => {
    applyChange(working, change);
    changes.push(change);
  };

  // ── 1. 노션 → 앱 ── (태그 목록이 든 설정을 먼저 읽어야 할일의 태그 이름을 ID로 바꿀 수 있다)
  for (const kind of [...KINDS].reverse()) {
    const filter = doFull ? undefined : {
      timestamp: 'last_edited_time',
      last_edited_time: { on_or_after: new Date(new Date(st.lastPullAt).getTime() - PULL_MARGIN_MS).toISOString() },
    };
    const pages = (await client.queryDatabase(dbIds[kind], filter)).filter((pg) => !pg.archived && !pg.in_trash);
    const pageIds = new Set(pages.map((pg) => pg.id));

    const byPage = new Map(Object.entries(st.items).filter(([k]) => k.startsWith(`${kind}:`)).map(([k, v]) => [v.pageId, k]));

    for (const page of pages) {
      const r = fromPage(kind, page, ctx);
      if (!r) continue;
      if (r.tagsChanged) tagsChanged = true;
      const newKey = keyOf(kind, r.id, r.item);
      let oldKey = byPage.get(page.id);

      if (!oldKey) {
        const other = st.items[newKey];
        if (other && other.pageId !== page.id) {
          // 같은 항목의 페이지가 둘: 기록된 페이지가 사라졌으면 이걸 쓰고, 아니면 중복을 보관 처리
          if (doFull && !pageIds.has(other.pageId)) { other.pageId = page.id; oldKey = newKey; }
          else { await client.archivePage(page.id); stats.archived += 1; continue; }
        }
      }

      const key = oldKey || newKey;
      const known = st.items[key];
      const moved = Boolean(oldKey) && oldKey !== newKey; // 노션에서 날짜를 바꿈
      const remoteHash = hashProps(toProps(kind, r.item, working.tags));
      const local = localHash.get(key);
      if (!moved && known && known.hash === remoteHash && !r.needsWriteBack) continue; // 노션 변경 없음
      if (!known && local === remoteHash) { st.items[key] = { pageId: page.id, hash: remoteHash }; continue; }
      if (known && local !== undefined && local !== known.hash) continue; // 양쪽 변경: 앱 우선
      if (known && local === undefined) continue; // 앱에서 지운 항목: 아래에서 노션도 보관 처리
      if (moved && st.items[newKey]) continue; // 옮긴 날짜에 같은 항목이 이미 있음: 앱 기준으로 되돌린다

      emit({ op: 'upsert', kind, item: r.item, ...(moved ? { fromDate: dateOfKey(oldKey) } : {}) });
      if (moved) delete st.items[oldKey];
      st.items[newKey] = { pageId: page.id, hash: r.needsWriteBack ? null : remoteHash };
      stats.pulled += 1;
    }

    if (doFull) {
      // 노션에서 지운(보관한) 페이지 → 앱에서도 삭제. 단, 앱에서 바꾼 항목은 다시 만든다
      for (const [key, known] of Object.entries(st.items)) {
        if (!key.startsWith(`${kind}:`) || pageIds.has(known.pageId)) continue;
        delete st.items[key];
        const local = localHash.get(key);
        if (local !== undefined && local === known.hash) {
          if (kind === 'setting') continue; // 설정은 지우지 않고 다시 올린다
          emit({ op: 'delete', kind, id: original.get(key).id, date: dateOfKey(key) });
          stats.deletedLocal += 1;
        }
      }
    }
  }
  if (tagsChanged) changes.push({ op: 'upsert', kind: 'setting', item: { name: 'tags', value: working.tags } });

  // ── 2. 앱 → 노션 ──
  const current = flatten(working);
  for (const [key, e] of current) {
    const props = toProps(e.kind, e.item, working.tags);
    const h = hashProps(props);
    const known = st.items[key];
    if (known && known.hash === h) continue;
    if (known) {
      try {
        await client.updatePage(known.pageId, { properties: props });
        known.hash = h;
        stats.updated += 1;
        continue;
      } catch (err) {
        if (err.status !== 404 && err.status !== 400) throw err; // 지워진 페이지면 새로 만든다
      }
    }
    const page = await client.createPage({ parent: { database_id: dbIds[e.kind] }, properties: props });
    st.items[key] = { pageId: page.id, hash: h };
    stats.created += 1;
  }

  for (const key of Object.keys(st.items)) {
    if (current.has(key)) continue;
    try { await client.archivePage(st.items[key].pageId); } catch (err) { if (err.status !== 404 && err.status !== 400) throw err; }
    delete st.items[key];
    stats.archived += 1;
  }

  st.lastPullAt = startedAt.toISOString();
  return { state: st, changes, stats };
}

module.exports = { ensureDatabases, checkPage, runSync };
