// 구글 캘린더 비공개 iCal 주소에서 일정을 읽는다(읽기 전용)
// 반복 일정은 펼치고, 내가 거절한 일정·"한가함" 표시 일정·종일 일정은 뺀다
const ICAL = require('ical.js');

const CACHE_MS = 5 * 60 * 1000;
const BACKOFF_MS = 30 * 60 * 1000; // 429(요청 막힘)이면 30분 동안 다시 요청하지 않는다
let cache = { url: null, at: 0, text: null };
let blockedUntil = 0;
let lastError = null;
// 마지막으로 받은 캘린더를 디스크(암호화)에 두는 훅. main.js에서 연결한다
let store = { load: async () => null, save: async () => {} };
function setStore(s) { store = s; }

function validateUrl(url) {
  let u;
  try { u = new URL(String(url || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'webcal:') return null;
  if (u.protocol === 'webcal:') u = new URL('https:' + u.href.slice('webcal:'.length));
  return u.href;
}

// .../calendar/ical/<내 이메일>/private-.../basic.ics 에서 이메일을 꺼낸다(거절한 일정 판단용)
function ownerEmail(url) {
  const m = /\/ical\/([^/]+)\//.exec(url);
  if (!m) return null;
  try { return decodeURIComponent(m[1]).toLowerCase(); } catch { return null; }
}

function errorFor(status) {
  if (status === 404) return '캘린더 주소를 찾을 수 없어요. 주소를 다시 확인해요.';
  if (status === 429) return '구글이 지금 이 네트워크의 캘린더 요청을 막고 있어요. 30분 뒤에 다시 시도해요.';
  return `캘린더를 불러오지 못했어요 (${status})`;
}

async function fetchIcs(url, fresh = false) {
  if (!fresh && cache.url === url && Date.now() - cache.at < CACHE_MS) return cache.text;
  if (Date.now() < blockedUntil) {
    const err = new Error(lastError || errorFor(429));
    err.status = 429;
    throw err;
  }
  const res = await fetch(url, { headers: { Accept: 'text/calendar' } });
  if (!res.ok) {
    if (res.status === 429) blockedUntil = Date.now() + BACKOFF_MS;
    lastError = errorFor(res.status);
    const err = new Error(lastError);
    err.status = res.status;
    throw err;
  }
  const text = await res.text();
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('iCal 형식이 아니에요. "iCal 형식의 비공개 주소"를 붙여넣어요.');
  cache = { url, at: Date.now(), text };
  lastError = null;
  try { await store.save(text); } catch {}
  return text;
}

function declinedBy(vevent, email) {
  if (!email) return false;
  return vevent.getAllProperties('attendee').some((p) => {
    const v = String(p.getFirstValue() || '').toLowerCase().replace(/^mailto:/, '');
    return v === email && String(p.getParameter('partstat') || '').toUpperCase() === 'DECLINED';
  });
}

// from, to: Date. 반환: [{ title, start: ISO, end: ISO }]
function parseEvents(text, from, to, email) {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const tz of root.getAllSubcomponents('vtimezone')) {
    try { ICAL.TimezoneService.register(tz); } catch {}
  }
  const vevents = root.getAllSubcomponents('vevent');
  const exceptions = vevents.filter((v) => v.hasProperty('recurrence-id'));
  const masters = vevents.filter((v) => !v.hasProperty('recurrence-id'));
  const out = [];
  const fromMs = from.getTime(), toMs = to.getTime();

  const push = (vevent, startTime, endTime) => {
    if (!startTime || !endTime || startTime.isDate) return; // 종일 일정
    if (String(vevent.getFirstPropertyValue('status') || '').toUpperCase() === 'CANCELLED') return;
    if (String(vevent.getFirstPropertyValue('transp') || '').toUpperCase() === 'TRANSPARENT') return;
    if (declinedBy(vevent, email)) return;
    const s = startTime.toJSDate(), e = endTime.toJSDate();
    if (e.getTime() <= fromMs || s.getTime() >= toMs) return;
    out.push({ title: String(vevent.getFirstPropertyValue('summary') || '일정'), start: s.toISOString(), end: e.toISOString() });
  };

  for (const vevent of masters) {
    const event = new ICAL.Event(vevent);
    for (const ex of exceptions) {
      if (ex.getFirstPropertyValue('uid') === event.uid) {
        try { event.relateException(ex); } catch {}
      }
    }
    if (!event.isRecurring()) {
      push(vevent, event.startDate, event.endDate);
      continue;
    }
    const it = event.iterator();
    let next, guard = 0;
    while ((next = it.next()) && guard++ < 2000) {
      if (next.toJSDate().getTime() >= toMs) break;
      const occ = event.getOccurrenceDetails(next);
      push(occ.item.component, occ.startDate, occ.endDate);
    }
  }
  // 반복 없이 따로 떨어진 예외(원본이 범위 밖에 있는 경우)도 원본 쪽에서 처리되므로 여기선 생략
  out.sort((a, b) => a.start.localeCompare(b.start));
  return out;
}

// 받아오기 실패하면 마지막으로 받은 캘린더로 보여준다. 반환: { events, error, stale }
async function loadEvents(url, from, to, fresh = false) {
  try {
    const text = await fetchIcs(url, fresh);
    return { events: parseEvents(text, from, to, ownerEmail(url)), error: null, stale: false };
  } catch (err) {
    const saved = cache.text || (await store.load().catch(() => null));
    if (!saved) throw err;
    return { events: parseEvents(saved, from, to, ownerEmail(url)), error: err.message, stale: true, status: err.status };
  }
}

function clearCache() { cache = { url: null, at: 0, text: null }; blockedUntil = 0; lastError = null; }

module.exports = { validateUrl, loadEvents, parseEvents, ownerEmail, clearCache, setStore, errorFor };
