// 동기화 결과(변경 목록)를 앱 데이터에 반영하는 순수 함수. 메인 프로세스(node)와 렌더러(브라우저) 공용
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TodoCloudApply = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  const SETTING_DEFAULTS = { tags: [], tbBlocked: [], pfCatOverrides: {} };

  function removeFromDated(map, id, onlyDate) {
    for (const date of onlyDate ? [onlyDate] : Object.keys(map)) {
      if (!map[date]) continue;
      const idx = map[date].findIndex((x) => x.id === id);
      if (idx !== -1) {
        map[date].splice(idx, 1);
        return { date, idx };
      }
    }
    return null;
  }

  // 같은 날짜 안에서만 같은 ID를 바꾼다. fromDate가 있으면 그 날짜에서 옮겨 온 것
  function upsertDated(map, date, obj, prepend, fromDate) {
    if (fromDate && fromDate !== date) removeFromDated(map, obj.id, fromDate);
    const prev = removeFromDated(map, obj.id, date);
    if (!map[date]) map[date] = [];
    if (prev && prev.date === date) map[date].splice(prev.idx, 0, obj);
    else if (prepend) map[date].unshift(obj);
    else map[date].push(obj);
  }

  // data: { todos, tags, habits, diary, tbBlocked, pfCatOverrides } 를 직접 고친다
  function applyChange(data, change) {
    const { op, kind } = change;
    if (kind === 'todo') {
      if (!data.todos) data.todos = {};
      if (op === 'delete') removeFromDated(data.todos, change.id, change.date);
      else upsertDated(data.todos, change.item.date, change.item.todo, false, change.fromDate);
    } else if (kind === 'diary') {
      if (!data.diary) data.diary = {};
      if (op === 'delete') removeFromDated(data.diary, change.id, change.date);
      else upsertDated(data.diary, change.item.date, change.item.entry, true, change.fromDate);
    } else if (kind === 'habit') {
      if (!data.habits) data.habits = [];
      const idx = data.habits.findIndex((h) => h.id === (op === 'delete' ? change.id : change.item.id));
      if (op === 'delete') { if (idx !== -1) data.habits.splice(idx, 1); }
      else if (idx !== -1) data.habits[idx] = change.item;
      else data.habits.push(change.item);
    } else if (kind === 'setting') {
      const name = op === 'delete' ? change.id : change.item.name;
      if (!(name in SETTING_DEFAULTS)) return;
      data[name] = op === 'delete' ? SETTING_DEFAULTS[name] : change.item.value;
    }
  }

  return { applyChange, SETTING_DEFAULTS };
}));
