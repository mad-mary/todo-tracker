// 앱 데이터 ↔ 노션 페이지 속성 변환
const crypto = require('node:crypto');
const { SETTING_DEFAULTS } = require('./apply');

const KINDS = ['todo', 'diary', 'habit', 'setting'];

const STATUS = { todo: '대기', running: '진행', hold: '보류', done: '완료' };

const SCHEMAS = {
  todo: {
    title: 'todo-tracker · 할일',
    titleProp: '할일',
    properties: {
      할일: { title: {} },
      날짜: { date: {} },
      상태: { select: { options: [
        { name: STATUS.todo, color: 'gray' },
        { name: STATUS.running, color: 'blue' },
        { name: STATUS.hold, color: 'yellow' },
        { name: STATUS.done, color: 'green' },
      ] } },
      태그: { multi_select: {} },
      '예상(분)': { number: {} },
      배치: { rich_text: {} },
      '소요(분)': { number: {} },
      메모: { rich_text: {} },
      ID: { rich_text: {} },
      데이터: { rich_text: {} },
    },
  },
  diary: {
    title: 'todo-tracker · 매일생각',
    titleProp: '내용',
    properties: {
      내용: { title: {} },
      날짜: { date: {} },
      시간: { rich_text: {} },
      ID: { rich_text: {} },
      데이터: { rich_text: {} },
    },
  },
  habit: {
    title: 'todo-tracker · 매일습관',
    titleProp: '이름',
    properties: {
      이름: { title: {} },
      시작일: { date: {} },
      종료일: { date: {} },
      ID: { rich_text: {} },
      데이터: { rich_text: {} },
    },
  },
  setting: {
    title: 'todo-tracker · 설정',
    titleProp: '이름',
    properties: {
      이름: { title: {} },
      ID: { rich_text: {} },
      데이터: { rich_text: {} },
    },
  },
};

const SETTING_LABELS = { tags: '태그 목록', tbBlocked: '작업 불가 시간', pfCatOverrides: '포트폴리오 분류 수정' };

// ── 노션 값 만들기·읽기 ──────────────────────────────
function chunks(text) {
  const s = String(text ?? '');
  const out = [];
  for (let i = 0; i < s.length; i += 2000) out.push({ type: 'text', text: { content: s.slice(i, i + 2000) } });
  return out.slice(0, 100);
}
const rt = (text) => ({ rich_text: chunks(text) });
const title = (text) => ({ title: chunks(text) });
const date = (d) => ({ date: d ? { start: d } : null });
const num = (n) => ({ number: typeof n === 'number' && Number.isFinite(n) ? n : null });

function readText(prop) {
  if (!prop) return '';
  const arr = prop.title || prop.rich_text;
  return (arr || []).map((t) => t.plain_text ?? (t.text && t.text.content) ?? '').join('');
}
function readDate(prop) {
  const start = prop && prop.date && prop.date.start;
  return start ? start.slice(0, 10) : null;
}
function readNumber(prop) {
  return prop && typeof prop.number === 'number' ? prop.number : null;
}
function readJson(prop) {
  const s = readText(prop);
  if (!s) return null;
  try { return JSON.parse(s); } catch { return null; }
}

const tagName = (name) => String(name).replace(/,/g, ' ').trim().slice(0, 100);

function todoStatus(todo) {
  if (todo.completed) return STATUS.done;
  if (todo.running) return STATUS.running;
  if (todo.onHold) return STATUS.hold;
  return STATUS.todo;
}

// ── 앱 데이터 → 항목 목록 ──────────────────────────────
function flatten(data) {
  const out = new Map();
  for (const [d, list] of Object.entries(data.todos || {})) {
    for (const todo of list || []) out.set(`todo:${d}:${todo.id}`, { kind: 'todo', id: todo.id, item: { date: d, todo } });
  }
  for (const [d, list] of Object.entries(data.diary || {})) {
    for (const entry of list || []) out.set(`diary:${d}:${entry.id}`, { kind: 'diary', id: entry.id, item: { date: d, entry } });
  }
  for (const habit of data.habits || []) out.set(`habit:${habit.id}`, { kind: 'habit', id: habit.id, item: habit });
  for (const name of Object.keys(SETTING_DEFAULTS)) {
    out.set(`setting:${name}`, { kind: 'setting', id: name, item: { name, value: data[name] ?? SETTING_DEFAULTS[name] } });
  }
  return out;
}

// ── 항목 → 노션 속성 ──────────────────────────────
function toProps(kind, item, tags) {
  if (kind === 'todo') {
    const { todo } = item;
    const names = (todo.tags || [])
      .map((id) => (tags || []).find((t) => t.id === id))
      .filter(Boolean)
      .map((t) => tagName(t.name))
      .filter(Boolean);
    return {
      할일: title(todo.text),
      날짜: date(item.date),
      상태: { select: { name: todoStatus(todo) } },
      태그: { multi_select: [...new Set(names)].map((name) => ({ name })) },
      '예상(분)': num(todo.estimatedMinutes),
      배치: rt(todo.scheduledAt || ''),
      '소요(분)': num(Math.round((todo.elapsedTime || 0) / 60000)),
      메모: rt(todo.memo || ''),
      ID: rt(String(todo.id)),
      데이터: rt(JSON.stringify(todo)),
    };
  }
  if (kind === 'diary') {
    const { entry } = item;
    return {
      내용: title(entry.text),
      날짜: date(item.date),
      시간: rt(entry.time || ''),
      ID: rt(String(entry.id)),
      데이터: rt(JSON.stringify(entry)),
    };
  }
  if (kind === 'habit') {
    return {
      이름: title(item.name),
      시작일: date(item.startDate || null),
      종료일: date(item.endDate || null),
      ID: rt(String(item.id)),
      데이터: rt(JSON.stringify(item)),
    };
  }
  return {
    이름: title(SETTING_LABELS[item.name] || item.name),
    ID: rt(item.name),
    데이터: rt(JSON.stringify(item.value)),
  };
}

function hashProps(props) {
  return crypto.createHash('sha1').update(JSON.stringify(props)).digest('hex');
}

function parseId(text) {
  if (!text) return null;
  return /^\d+$/.test(text) ? Number(text) : text;
}

// ── 노션 페이지 → 항목 ──────────────────────────────
// ctx: { tags(앱 태그 배열, 새 태그가 생기면 직접 추가됨), today, genId }
// 반환: { id, item, needsWriteBack, tagsChanged } 또는 읽을 수 없으면 null
function fromPage(kind, page, ctx) {
  const p = page.properties || {};
  const data = readJson(p.데이터);
  const idFromProp = parseId(readText(p.ID));

  if (kind === 'setting') {
    const name = readText(p.ID) || (data && data.name);
    if (!(name in SETTING_DEFAULTS) || data === null) return null;
    return { id: name, item: { name, value: data }, needsWriteBack: false };
  }

  let id = (data && data.id) ?? idFromProp;
  const needsWriteBack = id === null || id === undefined || data === null;
  if (id === null || id === undefined) id = ctx.genId();

  if (kind === 'todo') {
    // 데이터가 있으면 키 순서까지 그대로 둔다(해시 비교용)
    const todo = data ? { ...data } : {
      id, text: '', tags: [], memo: '', completed: false, startTime: null,
      elapsedTime: 0, running: false, onHold: false, holdHistory: [],
    };
    todo.id = id;
    const text = readText(p.할일);
    if (text !== (todo.text || '')) todo.text = text;
    const memo = readText(p.메모);
    if (memo !== (todo.memo || '')) todo.memo = memo;
    const est = readNumber(p['예상(분)']);
    if (est !== (todo.estimatedMinutes ?? null)) {
      if (est === null) delete todo.estimatedMinutes; else todo.estimatedMinutes = est;
    }
    const sched = readText(p.배치) || null;
    if (sched !== (todo.scheduledAt || null)) todo.scheduledAt = sched;
    const status = p.상태 && p.상태.select ? p.상태.select.name : null;
    if (status === STATUS.done && !todo.completed) todo.completed = true;
    else if (status && status !== STATUS.done && todo.completed) todo.completed = false;

    let tagsChanged = false;
    if (p.태그 && Array.isArray(p.태그.multi_select)) {
      const remoteNames = p.태그.multi_select.map((o) => o.name);
      const localNames = (todo.tags || [])
        .map((tid) => ctx.tags.find((t) => t.id === tid))
        .filter(Boolean)
        .map((t) => tagName(t.name));
      const same = remoteNames.length === new Set(localNames).size && remoteNames.every((n) => localNames.includes(n));
      if (!same) {
        todo.tags = remoteNames.map((name) => {
          let tag = ctx.tags.find((t) => tagName(t.name) === name);
          if (!tag) {
            tag = { id: ctx.genId(), name, color: '#45B7D1' };
            ctx.tags.push(tag);
            tagsChanged = true;
          }
          return tag.id;
        });
      }
    }
    const d = readDate(p.날짜) || (data && data.date) || ctx.today;
    return { id, item: { date: d, todo }, needsWriteBack, tagsChanged };
  }

  if (kind === 'diary') {
    const entry = data ? { ...data } : { id, text: '', time: '', source: 'notion' };
    entry.id = id;
    const text = readText(p.내용);
    if (text !== (entry.text || '')) entry.text = text;
    const time = readText(p.시간);
    if (time !== (entry.time || '')) entry.time = time;
    const d = readDate(p.날짜) || ctx.today;
    return { id, item: { date: d, entry }, needsWriteBack };
  }

  // habit
  const habit = data ? { ...data } : { id, name: '', stamp: '⭐', color: '#1DB954', days: [], stamps: {} };
  habit.id = id;
  const name = readText(p.이름);
  if (name !== (habit.name || '')) habit.name = name;
  const start = readDate(p.시작일);
  if (start !== (habit.startDate || null)) { if (start) habit.startDate = start; else delete habit.startDate; }
  const end = readDate(p.종료일);
  if (end !== (habit.endDate || null)) { if (end) habit.endDate = end; else delete habit.endDate; }
  return { id, item: habit, needsWriteBack };
}

// 같은 ID의 할일이 여러 날짜에 있을 수 있어 날짜까지 키에 넣는다
function keyOf(kind, id, item) {
  if (kind === 'todo' || kind === 'diary') return `${kind}:${item.date}:${id}`;
  return `${kind}:${id}`;
}
function dateOfKey(key) {
  const parts = key.split(':');
  return parts.length === 3 ? parts[1] : null;
}

module.exports = { keyOf, dateOfKey, KINDS, SCHEMAS, flatten, toProps, fromPage, hashProps, readText };
