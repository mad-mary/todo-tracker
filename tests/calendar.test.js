const test = require('node:test');
const assert = require('node:assert');
const { parseEvents, ownerEmail, validateUrl } = require('../electron/calendar');

const ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:test
BEGIN:VTIMEZONE
TZID:Asia/Seoul
BEGIN:STANDARD
TZOFFSETFROM:+0900
TZOFFSETTO:+0900
TZNAME:KST
DTSTART:19700101T000000
END:STANDARD
END:VTIMEZONE
BEGIN:VEVENT
UID:standup
DTSTART;TZID=Asia/Seoul:20261207T100000
DTEND;TZID=Asia/Seoul:20261207T103000
RRULE:FREQ=DAILY;COUNT=5
SUMMARY:스탠드업
END:VEVENT
BEGIN:VEVENT
UID:standup
RECURRENCE-ID;TZID=Asia/Seoul:20261209T100000
DTSTART;TZID=Asia/Seoul:20261209T110000
DTEND;TZID=Asia/Seoul:20261209T113000
SUMMARY:스탠드업(변경)
END:VEVENT
BEGIN:VEVENT
UID:declined
DTSTART;TZID=Asia/Seoul:20261208T140000
DTEND;TZID=Asia/Seoul:20261208T150000
SUMMARY:거절한 회의
ATTENDEE;PARTSTAT=DECLINED:mailto:me@example.com
END:VEVENT
BEGIN:VEVENT
UID:free
DTSTART;TZID=Asia/Seoul:20261208T160000
DTEND;TZID=Asia/Seoul:20261208T170000
TRANSP:TRANSPARENT
SUMMARY:한가함
END:VEVENT
BEGIN:VEVENT
UID:allday
DTSTART;VALUE=DATE:20261208
DTEND;VALUE=DATE:20261209
SUMMARY:종일
END:VEVENT
BEGIN:VEVENT
UID:utc
DTSTART:20261208T060000Z
DTEND:20261208T070000Z
SUMMARY:기획 리뷰
ATTENDEE;PARTSTAT=ACCEPTED:mailto:me@example.com
END:VEVENT
END:VCALENDAR`;

test('반복 펼치기·예외·거절·한가함·종일 처리', () => {
  const from = new Date('2026-12-08T00:00:00+09:00'), to = new Date('2026-12-10T00:00:00+09:00');
  const ev = parseEvents(ICS, from, to, 'me@example.com');
  const kst = (iso) => new Date(iso).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(5, 16);
  assert.deepStrictEqual(ev.map((e) => `${kst(e.start)} ${e.title}`), [
    '12-08 10:00 스탠드업',
    '12-08 15:00 기획 리뷰',
    '12-09 11:00 스탠드업(변경)',
  ]);
});

test('주소 검사와 이메일 추출', () => {
  const url = 'https://calendar.google.com/calendar/ical/me%40example.com/private-abc/basic.ics';
  assert.strictEqual(validateUrl(url), url);
  assert.strictEqual(validateUrl('webcal://calendar.google.com/x.ics'), 'https://calendar.google.com/x.ics');
  assert.strictEqual(validateUrl('ftp://x'), null);
  assert.strictEqual(ownerEmail(url), 'me@example.com');
});

test('429면 마지막으로 받은 캘린더로 보여주고 30분 동안 다시 요청하지 않는다', async () => {
  const cal = require('../electron/calendar');
  cal.clearCache();
  let saved = null, calls = 0;
  cal.setStore({ load: async () => saved, save: async (t) => { saved = t; } });
  const realFetch = global.fetch;
  const url = 'https://calendar.google.com/calendar/ical/me%40example.com/private-abc/basic.ics';
  const from = new Date('2026-12-08T00:00:00+09:00'), to = new Date('2026-12-10T00:00:00+09:00');
  try {
    global.fetch = async () => { calls++; return { ok: true, status: 200, text: async () => ICS }; };
    const ok = await cal.loadEvents(url, from, to, true);
    assert.strictEqual(ok.stale, false);
    assert.ok(saved);
    cal.clearCache();
    global.fetch = async () => { calls++; return { ok: false, status: 429 }; };
    const r1 = await cal.loadEvents(url, from, to, true);
    assert.strictEqual(r1.stale, true);
    assert.strictEqual(r1.events.length, 3);
    assert.match(r1.error, /막고 있어요/);
    const before = calls;
    await cal.loadEvents(url, from, to, true);
    assert.strictEqual(calls, before, '막힌 동안은 요청하지 않음');
  } finally {
    global.fetch = realFetch;
    cal.clearCache();
  }
});
