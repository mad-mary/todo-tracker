// 노션 API 클라이언트: 요청 간격 조절(초당 약 3회), 429·5xx 재시도, 페이지네이션
const API = process.env.TODO_TRACKER_NOTION_API || 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';
const MIN_GAP_MS = 350;

function parsePageId(input) {
  if (typeof input !== 'string') return null;
  const last = input.trim().split(/[?#]/)[0].split('/').filter(Boolean).pop() || '';
  const match = last.replace(/-/g, '').match(/[0-9a-f]{32}$/i);
  if (!match) return null;
  const h = match[0].toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

class NotionError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function errorMessage(status, body) {
  if (status === null) return '네트워크에 연결할 수 없어요.';
  if (status === 401) return '노션 토큰이 올바르지 않아요.';
  if (status === 403 || status === 404) return '페이지를 찾을 수 없어요. 연동에 페이지를 공유했는지 확인해 주세요.';
  if (status === 429) return '요청이 많아요. 잠시 후 다시 시도해 주세요.';
  const detail = body && body.message ? `: ${body.message}` : '';
  return `노션 오류 (HTTP ${status})${detail}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function createClient({ token, fetchImpl = fetch, minGapMs = MIN_GAP_MS, sleepImpl = sleep }) {
  let lastAt = 0;

  async function call(method, path, body) {
    for (let attempt = 0; ; attempt += 1) {
      const wait = lastAt + minGapMs - Date.now();
      if (wait > 0) await sleepImpl(wait);
      lastAt = Date.now();
      let res;
      try {
        res = await fetchImpl(`${API}${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            'Notion-Version': NOTION_VERSION,
            'Content-Type': 'application/json',
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      } catch {
        if (attempt < 2) { await sleepImpl(1000 * (attempt + 1)); continue; }
        throw new NotionError(null, errorMessage(null));
      }
      if (res.ok) return res.json();
      const retryable = res.status === 429 || res.status >= 500;
      if (retryable && attempt < 5) {
        const after = Number(res.headers && res.headers.get && res.headers.get('retry-after'));
        await sleepImpl(after > 0 ? after * 1000 : 1000 * (attempt + 1));
        continue;
      }
      let parsed = null;
      try { parsed = await res.json(); } catch { /* 본문 없음 */ }
      throw new NotionError(res.status, errorMessage(res.status, parsed));
    }
  }

  async function paginate(method, path, body = {}) {
    const results = [];
    let cursor;
    do {
      const page = method === 'GET'
        ? await call('GET', `${path}${path.includes('?') ? '&' : '?'}page_size=100${cursor ? `&start_cursor=${cursor}` : ''}`)
        : await call('POST', path, { ...body, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
      results.push(...page.results);
      cursor = page.has_more ? page.next_cursor : null;
    } while (cursor);
    return results;
  }

  return {
    getPage: (id) => call('GET', `/pages/${id}`),
    getDatabase: (id) => call('GET', `/databases/${id}`),
    createDatabase: (body) => call('POST', '/databases', body),
    updateDatabase: (id, body) => call('PATCH', `/databases/${id}`, body),
    listChildren: (id) => paginate('GET', `/blocks/${id}/children`),
    queryDatabase: (id, filter) => paginate('POST', `/databases/${id}/query`, filter ? { filter } : {}),
    createPage: (body) => call('POST', '/pages', body),
    updatePage: (id, body) => call('PATCH', `/pages/${id}`, body),
    archivePage: (id) => call('PATCH', `/pages/${id}`, { archived: true }),
  };
}

function pageTitle(page) {
  const prop = Object.values(page.properties || {}).find((p) => p && p.type === 'title');
  return prop ? prop.title.map((t) => t.plain_text).join('') : '';
}

module.exports = { parsePageId, createClient, NotionError, errorMessage, pageTitle };
