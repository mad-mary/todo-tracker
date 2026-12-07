// 테스트용 메모리 노션
function createFakeNotion() {
  let seq = 0;
  let clock = Date.parse('2026-12-07T00:00:00Z');
  const dbs = new Map();
  const pages = new Map();
  const children = [];
  const calls = [];
  const nid = () => `id-${++seq}`;
  const stamp = () => new Date((clock += 60000)).toISOString();
  const err = (status) => Object.assign(new Error(`HTTP ${status}`), { status });

  const client = {
    async getPage(id) { calls.push('getPage'); if (!pages.has(id)) throw err(404); return pages.get(id); },
    async getDatabase(id) { calls.push('getDatabase'); if (!dbs.has(id)) throw err(404); return dbs.get(id); },
    async createDatabase(body) {
      calls.push('createDatabase');
      const id = nid();
      const db = { id, title: body.title, properties: JSON.parse(JSON.stringify(body.properties)) };
      for (const [k, v] of Object.entries(db.properties)) v.type = Object.keys(v)[0];
      dbs.set(id, db);
      children.push({ id, type: 'child_database', child_database: { title: body.title[0].text.content } });
      return db;
    },
    async updateDatabase(id, body) { calls.push('updateDatabase'); const db = dbs.get(id); Object.assign(db.properties, body.properties); return db; },
    async listChildren() { calls.push('listChildren'); return children; },
    async queryDatabase(id, filter) {
      calls.push('queryDatabase');
      const since = filter ? Date.parse(filter.last_edited_time.on_or_after) : 0;
      return [...pages.values()].filter((p) => p.parent.database_id === id && !p.archived && Date.parse(p.last_edited_time) >= since);
    },
    async createPage(body) {
      calls.push('createPage');
      const id = nid();
      const page = { id, parent: body.parent, archived: false, last_edited_time: stamp(), properties: normalize(body.properties) };
      pages.set(id, page);
      return page;
    },
    async updatePage(id, body) {
      calls.push('updatePage');
      const page = pages.get(id);
      if (!page) throw err(404);
      if (page.archived) throw err(400);
      Object.assign(page.properties, normalize(body.properties));
      page.last_edited_time = stamp();
      return page;
    },
    async archivePage(id) { calls.push('archivePage'); const p = pages.get(id); if (!p) throw err(404); p.archived = true; return p; },
  };

  function normalize(props) {
    const out = JSON.parse(JSON.stringify(props));
    for (const v of Object.values(out)) {
      for (const arr of [v.title, v.rich_text]) if (arr) arr.forEach((t) => { t.plain_text = t.text.content; });
    }
    return out;
  }

  // 사용자가 노션에서 직접 고치는 상황
  const user = {
    edit(pageId, props) { const p = pages.get(pageId); Object.assign(p.properties, normalize(props)); p.last_edited_time = stamp(); },
    add(dbId, props) { const id = nid(); pages.set(id, { id, parent: { database_id: dbId }, archived: false, last_edited_time: stamp(), properties: normalize(props) }); return id; },
    archive(pageId) { const p = pages.get(pageId); p.archived = true; p.last_edited_time = stamp(); },
  };

  return { client, user, pages, dbs, calls, now: () => new Date(clock) };
}
module.exports = { createFakeNotion };
