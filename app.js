class TodoTracker {
    constructor() {
        if (window.todoCloud) {
            // 데스크톱 앱: 타이틀바를 숨긴 창이라 맨 위에 창 이동용 영역을 둔다
            document.documentElement.classList.add('desktop');
            const drag = document.createElement('div');
            drag.className = 'desktop-drag-region';
            document.body.prepend(drag);
        }
        this.currentDate = this.formatDate(new Date());
        this.todos = this.loadFromLocalStorage();
        this.runningTimers = new Map(); // id → intervalId
        this.runningTodoId = null; // 히어로에 표시할 기준 태스크
        this.pendingHoldTodoId = null;
        this.currentView = 'daily';
        this.focusScoreChart = null;
        this.focusHoldChart = null;
        this.notifiedTasks = new Set();
        this.pendingEditTodoId = null;
        this.gistToken = localStorage.getItem('gist_token') || '';
        this.gistId = localStorage.getItem('gist_id') || '';
        // 데스크톱 앱(Electron)이면 Gist 대신 노션으로 동기화
        this.cloud = window.todoCloud || null;
        this.cloudConnected = false;
        this.cloudSyncing = false;
        this.cloudPending = false;
        this.cloudApplying = false;
        this.cloudDebounce = null;
        this.syncIntervalTimer = null;
        this.SYNC_INTERVAL_MS = 10 * 60 * 1000; // 10분
        this.tags = this.loadTags();
        this.selectedTagIds = [];
        this.editSelectedTagIds = [];
        this.pendingTagColor = '#FF6B6B';
        this.TAG_COLORS = ['#FF6B6B', '#F59B23', '#1DB954', '#45B7D1', '#BB8FCE', '#F8A5C2', '#78E8C0', '#85C1E9'];
        this.habits = this.loadHabits();
        this.diary = this.loadDiary();
        this.calendarYear = new Date().getFullYear();
        this.calendarMonth = new Date().getMonth();
        this.pendingHabitStamp = '📚';
        this.pendingHabitColor = '#1DB954';
        this.pendingHabitDays = [];
        this.STAMPS = ['📚','✏️','🏃','💪','🎯','🍎','💧','🧘','📝','🎵','🌟','🔥','😊','🎨','🍵','🌙','☀️','🐣','🦋','⭐'];
        this.QUOTES = [
            { text: '우리는 반복적으로 하는 행동의 결과물이다. 탁월함은 행동이 아니라 습관이다.', author: '아리스토텔레스' },
            { text: '작은 습관이 쌓여 위대한 삶이 된다.', author: 'James Clear' },
            { text: '동기는 시작하게 하지만, 습관이 계속하게 만든다.', author: 'Jim Ryun' },
            { text: '성공은 매일의 작은 노력이 쌓인 결과다.', author: 'Robert Collier' },
            { text: '당신이 하는 일이 곧 당신이 된다.', author: 'Epictetus' },
            { text: '한 번에 한 걸음씩. 그것이 산을 오르는 방법이다.', author: '아프리카 속담' },
            { text: '나무를 심기에 가장 좋은 때는 20년 전이었다. 두 번째로 좋은 때는 지금이다.', author: '중국 속담' },
            { text: '완벽한 계획보다 불완전한 실행이 낫다.', author: '조지 패튼' },
            { text: '당신의 미래는 오늘 당신이 하는 것에 달려 있다.', author: '마하트마 간디' },
            { text: '변화는 어렵다. 변하지 않는 것은 더 어렵다.', author: 'James Baldwin' },
            { text: '규칙적인 삶은 창조적인 일을 위한 최고의 토대다.', author: '귀스타브 플로베르' },
            { text: '한 가지 일을 매일 두렵더라도 해라.', author: '엘리너 루스벨트' },
            { text: '시간이 지나면 하지 않은 일이 한 일보다 더 후회된다.', author: 'Mark Twain' },
            { text: '전진하는 한, 속도는 문제가 되지 않는다.', author: '공자' },
            { text: '오늘 할 수 있는 일을 내일로 미루지 마라.', author: '벤자민 프랭클린' },
            { text: '1%씩 나아지면 1년 후엔 37배 성장한다.', author: 'James Clear' },
            { text: '처음엔 당신이 습관을 만들고, 그다음엔 습관이 당신을 만든다.', author: 'John Dryden' },
            { text: '시작이 반이다.', author: '아리스토텔레스' },
            { text: '지금 이 순간도 언젠가는 그리워하게 된다.', author: '' },
            { text: '지속성은 재능을 이긴다. 재능 있지만 꾸준하지 못한 사람은 흔하다.', author: 'Calvin Coolidge' },
        ];

        this.taskHistoryCache = null;

        // Portfolio state
        this.pfPeriod = 'week';       // 'week' | 'all'
        this.pfFilter = 'all';        // 'all' | 'missed'
        this.pfWeekOffset = 0;        // 0 = 이번 주, -1 = 저번 주, ...
        this.pfDonutChart = null;
        this.pfBarChart = null;
        this.pfCatOverrides = JSON.parse(localStorage.getItem('pfCatOverrides') || '{}');

        // Timebox state
        this.tbCurrentDate  = this.formatDate(new Date());
        this.tbPlacingId    = null;
        this.tbDragId       = null;
        this.tbAvailH       = 8;
        this.tbSelectedMin  = 30;
        this.tbCalYear      = new Date().getFullYear();
        this.tbCalMonth     = new Date().getMonth();
        this.tbBlocked      = JSON.parse(localStorage.getItem('tbBlocked') || '[]');

        // Pomodoro state
        this.tbPomoTaskId   = null;
        this.tbPomoInterval = null;
        this.tbPomoRemain   = 0;
        this.tbPomoTotal    = 0;
        this.tbPomoPaused   = false;

        this.initElements();
        this.initEventListeners();
        this.setDateInput();
        this.requestNotificationPermission();
        this.restoreActiveState();
        this.render();
        this.renderDiary();
        this.updateSyncDot();

        if (this.cloud) {
            this.cloudInit();
        } else {
            if (this.gistToken && this.gistId) {
                this.syncFromGist();
            }
            this.startSyncInterval();
            window.addEventListener('beforeunload', () => this.syncToGistKeepAlive());
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'hidden') this.syncToGistKeepAlive();
            });
        }
        this.initDropZone();
        this.initTaskHistoryAutocomplete();
        // 처음 열 때 타임라인을 지금 시간으로
        if (this.tbIsToday()) { this.tbScrolledOnce = true; this.tbScrollToNow(); }
        this.notifInit();
        // 로컬 모드는 바로, 노션 모드는 첫 동기화가 끝난 뒤(cloudInit) 밀린 할일을 오늘로 넘긴다
        if (!this.cloud) this.carryOverBacklog();
        setInterval(() => this.carryOverIfNewDay(), 60 * 1000);
        window.addEventListener('focus', () => this.carryOverIfNewDay());
    }

    // ── 밀린 할일 자동 이월 ─────────────────────────────────────────────────
    // 최근 7일 안의 미완료 할일을 오늘 맨 위로 옮긴다. 진행 중인 타이머는 건드리지 않는다
    carryOverIfNewDay() {
        if (this.cloud && !this.carryReady) return;
        if (this.carryLastDate !== this.formatDate(new Date())) this.carryOverBacklog();
    }

    carryOverBacklog() {
        const CARRY_DAYS = 7;
        const now = new Date();
        const today = this.formatDate(now);
        const from = new Date(now); from.setDate(from.getDate() - CARRY_DAYS);
        const cutoff = this.formatDate(from);
        this.carryLastDate = today;
        const moved = [];
        for (const date of Object.keys(this.todos).filter(d => d < today && d >= cutoff).sort()) {
            const list = this.todos[date] || [];
            for (let i = list.length - 1; i >= 0; i--) {
                const t = list[i];
                if (t.completed || t.running) continue;
                list.splice(i, 1);
                delete t.scheduledAt; // 배치 시간은 그날 기준이라 오늘 다시 정한다
                if (!t.firstDate) t.firstDate = date;
                moved.unshift({ date, t });
            }
        }
        if (!moved.length) return 0;
        // 오래된 것부터 위에 오도록 날짜순으로 맨 앞에 넣는다
        moved.sort((a, b) => a.date.localeCompare(b.date));
        if (!this.todos[today]) this.todos[today] = [];
        this.todos[today].unshift(...moved.map(m => m.t));
        this.saveToLocalStorage();
        this.render();
        return moved.length;
    }

    // ── Claude 작업 요약(매일 19시 예약 작업이 받은함에 넣는다) ─────────────
    async claudeInboxPoll() {
        if (!this.cloud?.inboxTake || this.claudePolling) return;
        this.claudePolling = true;
        try {
            const files = await this.cloud.inboxTake();
            if (!files?.length) return;
            for (const f of files) {
                if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) continue;
                const id = Number(f.date.replace(/-/g, '')) * 100; // 날짜마다 하나, 다시 받으면 덮어쓴다
                const time = (f.generatedAt.match(/T(\d{2}:\d{2})/) || [])[1] || '21:00';
                const entry = {
                    id, time, source: 'claude', items: f.items,
                    text: f.items.length ? f.items.map(i => `${i.project}: ${i.summary}`).join('\n') : 'Claude 작업 없음',
                };
                const list = (this.diary[f.date] || []).filter(e => e.id !== id);
                list.unshift(entry);
                this.diary[f.date] = list;
            }
            this.saveDiary();
            this.renderClaudeLog();
        } catch (err) {
            console.warn('Claude 요약 가져오기 실패', err);
        } finally {
            this.claudePolling = false;
        }
    }

    claudeEntry(date) {
        return (this.diary[date] || []).find(e => e.source === 'claude') || null;
    }

    fillClaudeList(ul, entry) {
        ul.innerHTML = '';
        for (const it of entry.items || []) {
            const li = document.createElement('li');
            const p = document.createElement('span');
            p.className = 'claude-project';
            p.textContent = it.project;
            const s = document.createElement('span');
            s.className = 'claude-summary';
            s.textContent = it.summary;
            li.append(p, s);
            ul.appendChild(li);
        }
    }

    renderClaudeLog() {
        const fold = document.getElementById('claudeFold');
        if (!fold) return;
        const entry = this.claudeEntry(this.currentDate);
        if (!entry || !(entry.items || []).length) { fold.style.display = 'none'; return; }
        fold.style.display = '';
        document.getElementById('claudeFoldSub').textContent = `${entry.items.length}개 프로젝트 · ${entry.time} 정리`;
        this.fillClaudeList(document.getElementById('claudeLog'), entry);
    }

    carryDays(todo, listDate) {
        if (!todo.firstDate || todo.completed || todo.firstDate >= listDate) return 0;
        const a = new Date(todo.firstDate + 'T00:00:00'), b = new Date(listDate + 'T00:00:00');
        return Math.round((b - a) / 86400000);
    }

    // ── 알림: 퇴근 전 마무리 + 타임라인 배치 시간 (데스크톱 앱 전용) ──────────

    notifInit() {
        const defaults = { wrapOn: true, wrapTime: '18:00', wrapDays: [1, 2, 3, 4, 5], slotOn: true, slotLead: 0, autoPlaceOn: true, autoTime: '08:30' };
        let saved = {};
        try { saved = JSON.parse(localStorage.getItem('todoTrackerNotif') || '{}'); } catch {}
        this.notifSettings = { ...defaults, ...saved };
        try { this.notifFired = JSON.parse(localStorage.getItem('todoTrackerNotifFired') || '{}'); } catch { this.notifFired = {}; }
        this.initWrapModal();
        this.calEvents = [];
        document.getElementById('tbAutoPlaceBtn')?.addEventListener('click', () => this.tbAutoPlaceClick());
        if (!this.cloud?.notify) {
            document.getElementById('notifSettings')?.remove();
            document.getElementById('calSettings')?.remove();
            return;
        }
        this.initCalSettingsUI();
        this.calRefresh();
        this.calTimer = setInterval(() => this.calRefresh(), 15 * 60 * 1000);
        window.addEventListener('focus', () => { if (Date.now() - (this.calLoadedAt || 0) > 5 * 60 * 1000) this.calRefresh(); });
        this.cloud.onNotificationClick((id) => this.notifHandleClick(id));
        this.initNotifSettingsUI();
        this.notifTick();
        this.notifTimer = setInterval(() => this.notifTick(), 30000);
    }

    notifSaveSettings() {
        localStorage.setItem('todoTrackerNotif', JSON.stringify(this.notifSettings));
    }

    // 같은 알림은 한 번만. 사흘 지난 기록은 지운다
    notifSend(id, title, body, force = false) {
        if (!this.cloud?.notify) return;
        if (!force) {
            if (this.notifFired[id]) return;
            const cutoff = Date.now() - 3 * 86400000;
            for (const k of Object.keys(this.notifFired)) if (this.notifFired[k] < cutoff) delete this.notifFired[k];
            this.notifFired[id] = Date.now();
            localStorage.setItem('todoTrackerNotifFired', JSON.stringify(this.notifFired));
        }
        this.cloud.notify({ id, title, body });
    }

    // 정한 시각부터 10분 안에만 보낸다(잠자기에서 깬 뒤 오래된 알림은 건너뜀)
    notifTick(now = new Date()) {
        const WINDOW_MIN = 10;
        const today = this.formatDate(now);
        const nowMin = now.getHours() * 60 + now.getMinutes();
        const s = this.notifSettings;
        const toMin = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + m; };
        const inWindow = (at) => nowMin >= at && nowMin - at < WINDOW_MIN;

        if (s.slotOn) {
            for (const t of this.todos[today] || []) {
                if (!t.scheduledAt || t.completed || t.running) continue;
                const at = toMin(t.scheduledAt) - (Number(s.slotLead) || 0);
                if (!inWindow(at)) continue;
                this.notifSend(`slot|${today}|${t.id}|${t.scheduledAt}`,
                    `${t.scheduledAt} · ${this.truncate(t.text, 40)}`,
                    Number(s.slotLead) ? `${s.slotLead}분 뒤 시작이에요. 누르면 바로 시작해요.` : '시작할 시간이에요. 누르면 바로 시작해요.');
            }
        }

        // 매일 아침 한 번: 배치 안 된 할일을 빈 시간에 자동 배치(캘린더를 한 번은 읽은 뒤에)
        if (s.autoPlaceOn && this.calTried && nowMin >= toMin(s.autoTime)
            && localStorage.getItem('todoTrackerAutoPlaced') !== today) {
            localStorage.setItem('todoTrackerAutoPlaced', today);
            const n = this.tbAutoPlace(today);
            if (n > 0) this.notifSend(`placed|${today}`, `오늘 할일 ${n}개를 배치했어요`, '회의와 작업 불가 시간을 피해서 빈 시간에 넣었어요. 누르면 타임라인을 봐요.');
        }

        if (s.wrapOn && s.wrapDays.includes(now.getDay()) && inWindow(toMin(s.wrapTime))) {
            const left = (this.todos[today] || []).filter(t => !t.completed).length;
            this.notifSend(`wrap|${today}`, '오늘 마무리할 시간이에요',
                left ? `미완료 ${left}개를 정리하고 내일 할일을 적어요.` : '오늘 한 일을 돌아보고 내일 할일을 적어요.');
        }
    }

    notifHandleClick(id) {
        const [kind, date, todoId] = String(id).split('|');
        if (kind === 'slot') {
            this.currentDate = date;
            this.setDateInput();
            this.switchView('daily');
            this.render();
            if (todoId) this.tbStartFromTimeline(Number(todoId));
        } else if (kind === 'wrap') {
            this.openWrapModal();
        } else if (kind === 'placed') {
            this.currentDate = date;
            this.setDateInput();
            this.switchView('daily');
            this.render();
            this.tbScrollToNow?.();
        }
    }

    // ── 구글 캘린더 + 자동 배치 ──────────

    async calRefresh(fresh = false) {
        if (!this.cloud?.calEvents) return;
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const from = new Date(today.getTime() - 7 * 86400000);
        const to = new Date(today.getTime() + 15 * 86400000);
        try {
            const r = await this.cloud.calEvents(from.toISOString(), to.toISOString(), fresh);
            this.calConnected = r.connected;
            this.calSource = r.source || (r.connected ? 'ical' : null);
            this.calError = r.error || null;
            this.calStale = Boolean(r.stale);
            if (r.ok) { this.calEvents = r.events; if (!r.stale) this.calLoadedAt = Date.now(); }
            else if (!r.connected) this.calEvents = [];
        } catch (err) {
            this.calError = err.message;
        }
        this.calTried = true;
        this.calRenderStatus?.();
        if (this.currentView === 'daily') this.tbRenderBoard();
        this.notifTick();
    }

    // 그날 일정을 타임라인 범위로 잘라 {label, start, end, cal} 로
    calBlocksFor(date) {
        if (!this.calEvents?.length) return [];
        const dayStart = new Date(date + 'T00:00:00').getTime();
        const lo = this.TB_START * 60, hi = this.TB_END * 60;
        const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
        const out = [];
        for (const ev of this.calEvents) {
            const s = Math.round((new Date(ev.start).getTime() - dayStart) / 60000);
            const e = Math.round((new Date(ev.end).getTime() - dayStart) / 60000);
            const cs = Math.max(s, lo), ce = Math.min(e, hi);
            if (ce <= cs) continue;
            out.push({ label: ev.title, start: hhmm(cs), end: hhmm(ce), cal: true });
        }
        return out;
    }

    // 배치 안 된 미완료 할일을 목록 순서대로 빈 시간(30분 단위)에 넣는다. 넣은 개수를 돌려준다
    tbAutoPlace(date = this.currentDate) {
        const todayStr = this.formatDate(new Date());
        if (date < todayStr) return 0;
        const todos = this.todos[date] || [];
        const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
        const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
        const now = new Date();
        const nowMin = now.getHours() * 60 + now.getMinutes();
        let floor = toMin(this.notifSettings?.autoTime || '09:00');
        if (date === todayStr) floor = Math.max(floor, Math.ceil(nowMin / 30) * 30);
        const end = this.TB_END * 60;

        const blocked = this.tbGetTodayBlocked(date).map(b => [toMin(b.start), toMin(b.end)]);
        const busy = [];
        for (const t of todos) {
            if (t.scheduledAt) {
                for (const seg of this.tbGetSegments(t.scheduledAt, t.estimatedMinutes || 30, date)) busy.push([seg.startMin, seg.startMin + seg.durationMin]);
            } else if (t.running && date === todayStr) {
                const left = Math.max(15, (t.estimatedMinutes || 30) - Math.round((t.elapsedTime + (Date.now() - t.startTime)) / 60000));
                busy.push([nowMin, nowMin + left]);
                floor = Math.max(floor, Math.ceil((nowMin + left) / 30) * 30);
            }
        }
        const overlaps = (a, b) => a[0] < b[1] && b[0] < a[1];

        let placed = 0;
        for (const t of todos) {
            if (t.completed || t.running || t.scheduledAt) continue;
            const est = t.estimatedMinutes || 30;
            for (let s = floor; s + 1 <= end; s += 30) {
                if (blocked.some(b => s >= b[0] && s < b[1])) continue;
                const segs = this.tbGetSegments(hhmm(s), est, date);
                const last = segs[segs.length - 1];
                if (!last || last.startMin + last.durationMin > end) break;
                const ranges = segs.map(g => [g.startMin, g.startMin + g.durationMin]);
                if (ranges.some(r => busy.some(b => overlaps(r, b)))) continue;
                t.scheduledAt = hhmm(s);
                busy.push(...ranges);
                placed += 1;
                break;
            }
        }
        if (placed) { this.saveToLocalStorage(); this.render(); }
        return placed;
    }

    tbAutoPlaceClick() {
        const btn = document.getElementById('tbAutoPlaceBtn');
        const pending = (this.todos[this.currentDate] || []).filter(t => !t.completed && !t.running && !t.scheduledAt).length;
        let msg;
        if (this.currentDate < this.formatDate(new Date())) msg = '지난 날짜예요';
        else if (!pending) msg = '배치할 할일이 없어요';
        else {
            const n = this.tbAutoPlace(this.currentDate);
            msg = n ? `${n}개 배치했어요` : '빈 시간이 없어요';
        }
        if (!btn) return;
        clearTimeout(this.tbAutoPlaceMsgTimer);
        btn.textContent = msg;
        this.tbAutoPlaceMsgTimer = setTimeout(() => { btn.textContent = '자동 배치'; }, 2000);
    }

    initCalSettingsUI() {
        const $ = (id) => document.getElementById(id);
        const s = this.notifSettings;
        const save = () => this.notifSaveSettings();
        $('autoPlaceOn').checked = s.autoPlaceOn;
        $('autoPlaceTime').value = s.autoTime;
        $('autoPlaceOn').addEventListener('change', e => { s.autoPlaceOn = e.target.checked; save(); });
        $('autoPlaceTime').addEventListener('change', e => { if (e.target.value) { s.autoTime = e.target.value; save(); } });

        this.calRenderStatus = () => {
            const text = $('calStatusText');
            if (!text) return;
            const today = this.formatDate(new Date());
            const from = this.calSource === 'mac' ? '맥 캘린더' : 'iCal 주소';
            if (!this.calConnected) text.textContent = '연결 안 됨';
            else if (this.calSource === 'mac') text.textContent = this.calError ? this.calError : `${from} 연결됨 · 오늘 일정 ${this.calBlocksFor(today).length}개`;
            else if (this.calStale) text.textContent = `연결됨 · 오늘 일정 ${this.calBlocksFor(today).length}개 (마지막으로 받은 일정) · ${this.calError}`;
            else if (this.calError) text.textContent = `주소는 저장했어요. ${this.calError}`;
            else text.textContent = `연결됨 · 오늘 일정 ${this.calBlocksFor(today).length}개`;
            $('calDisconnectBtn').style.display = this.calConnected ? '' : 'none';
            $('calMacBtn').textContent = this.calSource === 'mac' ? '캘린더 다시 불러오기' : '맥 캘린더 연결';
            if (this.calSource !== 'mac') $('calMacList').innerHTML = '';
            $('calUrlInput').placeholder = this.calConnected ? '저장됨 · 바꾸려면 새 주소를 붙여넣어요' : 'https://calendar.google.com/calendar/ical/.../basic.ics';
        };
        $('calConnectBtn').addEventListener('click', async () => {
            const url = $('calUrlInput').value.trim();
            if (!url) { $('calStatusText').textContent = '주소를 붙여넣어요'; return; }
            $('calStatusText').textContent = '확인하는 중…';
            const r = await this.cloud.calConnect(url);
            if (!r.ok) { $('calStatusText').textContent = r.error; return; }
            $('calUrlInput').value = '';
            if (r.pending) {
                this.calConnected = true; this.calError = r.error; this.calStale = false; this.calTried = true;
                this.calRenderStatus();
                return;
            }
            await this.calRefresh(true);
        });
        const renderMacList = (calendars, selected) => {
            const box = $('calMacList');
            box.innerHTML = '';
            const sel = new Set(selected);
            calendars.forEach(c => {
                const label = document.createElement('label');
                label.className = 'notif-check cal-item';
                const cb = document.createElement('input');
                cb.type = 'checkbox';
                cb.checked = sel.has(c.id);
                cb.addEventListener('change', async () => {
                    cb.checked ? sel.add(c.id) : sel.delete(c.id);
                    await this.cloud.calSetCalendars([...sel]);
                    await this.calRefresh(true);
                });
                const name = document.createElement('span');
                name.textContent = `${c.title}`;
                const src = document.createElement('span');
                src.className = 'cal-src';
                src.textContent = c.source;
                label.append(cb, name, src);
                box.appendChild(label);
            });
        };
        this.calRenderMacList = async () => {
            if (this.calSource !== 'mac') return;
            const r = await this.cloud.calMacCalendars();
            if (r.ok) renderMacList(r.calendars, r.selected);
        };
        $('calMacBtn').addEventListener('click', async () => {
            $('calStatusText').textContent = '맥 캘린더 접근을 확인하는 중…';
            const r = await this.cloud.calMacConnect();
            if (!r.ok) { $('calStatusText').textContent = r.error; return; }
            renderMacList(r.calendars, r.selected);
            await this.calRefresh(true);
        });
        $('calDisconnectBtn').addEventListener('click', async () => {
            await this.cloud.calDisconnect();
            this.calEvents = [];
            await this.calRefresh();
        });
        this.calRenderStatus();
        this.cloud.calStatus().then(st => {
            this.calSource = st.connected ? st.source : null;
            this.calRenderStatus();
            this.calRenderMacList();
        });
    }

    initNotifSettingsUI() {
        const s = this.notifSettings;
        const $ = (id) => document.getElementById(id);
        const save = () => this.notifSaveSettings();
        $('notifWrapOn').checked = s.wrapOn;
        $('notifWrapTime').value = s.wrapTime;
        $('notifSlotOn').checked = s.slotOn;
        $('notifSlotLead').value = String(s.slotLead);
        $('notifWrapOn').addEventListener('change', e => { s.wrapOn = e.target.checked; save(); });
        $('notifWrapTime').addEventListener('change', e => { if (e.target.value) { s.wrapTime = e.target.value; save(); } });
        $('notifSlotOn').addEventListener('change', e => { s.slotOn = e.target.checked; save(); });
        $('notifSlotLead').addEventListener('change', e => { s.slotLead = Number(e.target.value); save(); });

        const days = $('notifWrapDays');
        ['일', '월', '화', '수', '목', '금', '토'].forEach((label, d) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'notif-day' + (s.wrapDays.includes(d) ? ' on' : '');
            b.textContent = label;
            b.addEventListener('click', () => {
                s.wrapDays = s.wrapDays.includes(d) ? s.wrapDays.filter(x => x !== d) : [...s.wrapDays, d].sort();
                b.classList.toggle('on', s.wrapDays.includes(d));
                save();
            });
            days.appendChild(b);
        });

        this.cloud.loginItem().then(r => {
            if (!r.supported) { $('notifLoginRow').style.display = 'none'; return; }
            $('notifLoginOn').checked = r.openAtLogin;
        }).catch(() => { $('notifLoginRow').style.display = 'none'; });
        $('notifLoginOn').addEventListener('change', e => {
            this.cloud.loginItem(e.target.checked).then(r => { e.target.checked = r.openAtLogin; });
        });

        $('notifTestSlot').addEventListener('click', () => {
            const today = this.formatDate(new Date());
            const t = (this.todos[today] || []).find(x => !x.completed && !x.running);
            this.notifSend(t ? `slot|${today}|${t.id}` : 'test', `${t?.scheduledAt || '지금'} · ${t ? this.truncate(t.text, 40) : '테스트 알림'}`,
                '시작할 시간이에요. 누르면 바로 시작해요.', true);
        });
        $('notifTestWrap').addEventListener('click', () => {
            this.notifSend(`wrap|${this.formatDate(new Date())}`, '오늘 마무리할 시간이에요', '미완료를 정리하고 내일 할일을 적어요.', true);
        });
    }

    // ── 오늘 마무리 화면 ──────────

    initWrapModal() {
        this.wrapModal = document.getElementById('wrapModal');
        if (!this.wrapModal) return;
        document.getElementById('wrapCloseBtn').addEventListener('click', () => this.closeWrapModal());
        document.getElementById('wrapSaveBtn').addEventListener('click', () => this.saveWrapModal());
        document.getElementById('wrapTomorrowAdd').addEventListener('click', () => this.wrapAddTomorrow());
        document.getElementById('wrapTomorrowInput').addEventListener('keydown', e => {
            if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); this.wrapAddTomorrow(); }
        });
        this.wrapModal.addEventListener('click', e => { if (e.target === this.wrapModal) this.closeWrapModal(); });
    }

    openWrapModal() {
        if (!this.wrapModal) return;
        const now = new Date();
        this.wrapToday = this.formatDate(now);
        const next = new Date(now); next.setDate(next.getDate() + 1);
        this.wrapTomorrow = this.formatDate(next);
        const todos = this.todos[this.wrapToday] || [];
        const pending = todos.filter(t => !t.completed);
        const doneCount = todos.length - pending.length;
        this.wrapChoices = {};
        pending.forEach(t => { this.wrapChoices[t.id] = 'tomorrow'; });

        document.getElementById('wrapSummary').textContent =
            `오늘 완료 ${doneCount}개 · 미완료 ${pending.length}개`;
        document.getElementById('wrapTomorrowDate').textContent = `${next.getMonth() + 1}월 ${next.getDate()}일`;
        document.getElementById('wrapReflection').value = '';
        document.getElementById('wrapTomorrowInput').value = '';
        this.renderWrapPending(pending);
        this.renderWrapTomorrow();
        const ce = this.claudeEntry(this.wrapToday);
        const wc = document.getElementById('wrapClaude');
        if (wc) {
            wc.style.display = ce && (ce.items || []).length ? '' : 'none';
            if (ce) this.fillClaudeList(document.getElementById('wrapClaudeLog'), ce);
        }
        this.wrapModal.classList.add('active');
    }

    closeWrapModal() {
        this.wrapModal?.classList.remove('active');
    }

    renderWrapPending(pending) {
        const list = document.getElementById('wrapPendingList');
        list.innerHTML = '';
        if (!pending.length) {
            list.innerHTML = '<div class="wrap-empty">미완료 할일이 없어요</div>';
            return;
        }
        const options = [['tomorrow', '내일로'], ['keep', '백로그'], ['delete', '삭제']];
        pending.forEach(t => {
            const row = document.createElement('div');
            row.className = 'wrap-item';
            const name = document.createElement('span');
            name.className = 'wrap-item-text';
            name.textContent = t.text;
            const seg = document.createElement('div');
            seg.className = 'wrap-seg';
            options.forEach(([val, label]) => {
                const b = document.createElement('button');
                b.type = 'button';
                b.textContent = label;
                b.className = this.wrapChoices[t.id] === val ? 'on' : '';
                b.addEventListener('click', () => {
                    this.wrapChoices[t.id] = val;
                    seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
                });
                seg.appendChild(b);
            });
            row.append(name, seg);
            list.appendChild(row);
        });
    }

    renderWrapTomorrow() {
        const list = document.getElementById('wrapTomorrowList');
        list.innerHTML = '';
        (this.todos[this.wrapTomorrow] || []).forEach(t => {
            const row = document.createElement('div');
            row.className = 'wrap-item';
            const name = document.createElement('span');
            name.className = 'wrap-item-text';
            name.textContent = t.text;
            const est = document.createElement('span');
            est.className = 'wrap-est';
            est.textContent = t.estimatedMinutes ? this.tbMinToStr(t.estimatedMinutes) : '';
            row.append(name, est);
            list.appendChild(row);
        });
    }

    wrapAddTomorrow() {
        const input = document.getElementById('wrapTomorrowInput');
        let text = input.value.trim();
        if (!text) return;
        const parsedMin = this.tbParseTime(text);
        const stripped = parsedMin > 0 ? this.tbStripTime(text) : text;
        if (stripped) text = stripped;
        const todo = {
            id: Date.now(), text, tags: this.autoAssignTagsFromText(text), memo: '',
            completed: false, startTime: null, elapsedTime: 0, running: false, onHold: false,
            holdHistory: [], estimatedMinutes: parsedMin > 0 ? parsedMin : this.tbSelectedMin,
        };
        if (!this.todos[this.wrapTomorrow]) this.todos[this.wrapTomorrow] = [];
        this.todos[this.wrapTomorrow].push(todo);
        this.saveToLocalStorage();
        input.value = '';
        this.renderWrapTomorrow();
    }

    saveWrapModal() {
        const today = this.wrapToday;
        const todos = this.todos[today] || [];
        for (const [idStr, choice] of Object.entries(this.wrapChoices || {})) {
            const id = Number(idStr);
            const idx = todos.findIndex(t => t.id === id);
            if (idx === -1 || choice === 'keep') continue;
            const todo = todos[idx];
            if (todo.running) {
                todo.elapsedTime += Date.now() - todo.startTime;
                todo.running = false;
                todo.startTime = null;
            }
            this.stopTimer(id);
            this.notifiedTasks.delete(id);
            todos.splice(idx, 1);
            if (choice === 'tomorrow') {
                todo.onHold = false;
                delete todo.scheduledAt; // 배치 시간은 그날 기준이라 내일 다시 정한다
                if (!todo.firstDate) todo.firstDate = today;
                if (!this.todos[this.wrapTomorrow]) this.todos[this.wrapTomorrow] = [];
                this.todos[this.wrapTomorrow].push(todo);
            }
        }
        this.saveToLocalStorage();

        const reflection = document.getElementById('wrapReflection').value.trim();
        if (reflection) {
            if (!this.diary[today]) this.diary[today] = [];
            this.diary[today].unshift({ id: Date.now(), text: reflection, time: new Date().toTimeString().slice(0, 5), source: 'wrap' });
            this.saveDiary();
            this.renderDiary();
            if (this.currentView === 'diary') this.renderDiaryFeed();
        }
        this.closeWrapModal();
        this.render();
    }

    requestNotificationPermission() {
        if ('Notification' in window && Notification.permission === 'default') {
            Notification.requestPermission();
        }
    }

    checkOverdueNotification(todo) {
        if (this.notifiedTasks.has(todo.id)) return;

        const elapsed = todo.elapsedTime + (Date.now() - todo.startTime);
        const limit = todo.estimatedMinutes ? todo.estimatedMinutes * 60000 : 3600000;
        if (elapsed < limit) return;

        this.notifiedTasks.add(todo.id);

        if (!('Notification' in window) || Notification.permission !== 'granted') return;

        const taskName = this.truncate(todo.text, 40);
        const title = todo.estimatedMinutes ? '예상 시간이 끝났어요' : '1시간이 지났어요';
        new Notification(title, {
            body: todo.estimatedMinutes
                ? `"${taskName}" 예상 ${this.tbMinToStr(todo.estimatedMinutes)}를 다 썼어요.`
                : `"${taskName}"을(를) 1시간 넘게 진행 중이에요.`,
            icon: '/favicon.svg',
            tag: `overdue-${todo.id}`
        });
    }

    restoreActiveState() {
        const todos = this.getCurrentDateTodos();
        todos.filter(t => t.running).forEach(todo => {
            this.runningTodoId = todo.id;
            this.runningTimers.set(todo.id, setInterval(() => this.updateTimer(todo.id), 1000));
        });
        this.updatePageTitle();
    }

    updatePageTitle() {
        const todos = this.getCurrentDateTodos();
        const runningCount = todos.filter(t => t.running).length;
        const onHoldTodo = todos.find(t => t.onHold);

        if (runningCount > 1) {
            document.title = `FOCUS ×${runningCount} — Mad Mode`;
        } else if (runningCount === 1) {
            document.title = 'FOCUS — Mad Mode';
        } else if (onHoldTodo) {
            document.title = 'ON HOLD — Mad Mode';
        } else {
            document.title = 'Mad Mode';
        }
    }

    initElements() {
        this.dateInput = document.getElementById('dateInput');
        this.prevDayBtn = document.getElementById('prevDay');
        this.nextDayBtn = document.getElementById('nextDay');
        this.todayBtn = document.getElementById('todayBtn');
        this.todoInput = document.getElementById('todoInput');
        this.addTodoBtn = document.getElementById('addTodoBtn');
        this.todoList = document.getElementById('todoList');
        this.statusItem = document.getElementById('statusItem');
        this.statusValue = document.getElementById('statusValue');
        this.statusSubtext = document.getElementById('statusSubtext');
        this.focusTime = document.getElementById('focusTime');
        this.holdRatio = document.getElementById('holdRatio');
        this.progressValue = document.getElementById('progressValue');
        this.focusScoreValue = document.getElementById('focusScoreValue');
        this.focusScoreMessage = document.getElementById('focusScoreMessage');
        this.completionBreakdown = document.getElementById('completionBreakdown');
        this.efficiencyBreakdown = document.getElementById('efficiencyBreakdown');
        this.flowBreakdown = document.getElementById('flowBreakdown');
        this.restartBreakdown = document.getElementById('restartBreakdown');
        this.holdModal = document.getElementById('holdModal');
        this.holdReasonPreset = document.getElementById('holdReasonPreset');
        this.holdReasonInput = document.getElementById('holdReasonInput');
        this.confirmHoldBtn = document.getElementById('confirmHoldBtn');
        this.cancelHoldBtn = document.getElementById('cancelHoldBtn');
        this.dailyTab = document.getElementById('dailyTab');
        this.weeklyTab = document.getElementById('weeklyTab');
        this.dailyView = document.getElementById('dailyView');
        this.weeklyView = document.getElementById('weeklyView');
        this.dateSelector = document.getElementById('dateSelector');
        // Hero elements
        this.heroSection = document.getElementById('heroSection') || document.querySelector('.hero-section');
        this.heroIdle = document.getElementById('heroIdle');
        this.heroSection = document.getElementById('heroSection');
        this.heroCountdown = document.getElementById('heroCountdown');
        this.heroCdFill = document.getElementById('heroCdFill');
        this.heroCdLabel = document.getElementById('heroCdLabel');
        this.heroActive = document.getElementById('heroActive');
        this.heroHoldState = document.getElementById('heroHoldState');
        this.heroTaskName = document.getElementById('heroTaskName');
        this.heroTimer = document.getElementById('heroTimer');
        this.heroHoldTaskName = document.getElementById('heroHoldTaskName');
        this.heroHoldReason = document.getElementById('heroHoldReason');
        this.heroHoldBtn = document.getElementById('heroHoldBtn');
        this.heroFinishBtn = document.getElementById('heroFinishBtn');
        this.heroResumeBtn = document.getElementById('heroResumeBtn');
        this.heroFinishHoldBtn = document.getElementById('heroFinishHoldBtn');
        // Backlog
        this.backlogList = document.getElementById('backlogList');
        // Edit modal
        this.editModal = document.getElementById('editModal');
        this.editTaskInput = document.getElementById('editTaskInput');
        this.editTaskDate = document.getElementById('editTaskDate');
        this.confirmEditBtn = document.getElementById('confirmEditBtn');
        this.cancelEditBtn = document.getElementById('cancelEditBtn');
        // Calendar
        this.calendarTab = document.getElementById('calendarTab');
        this.calendarView = document.getElementById('calendarView');
        this.diaryTab = document.getElementById('diaryTab');
        this.diaryView = document.getElementById('diaryView');
        this.diaryFab = document.getElementById('diaryFab');
        this.diaryModal = document.getElementById('diaryModal');
        this.diaryModalInput = document.getElementById('diaryModalInput');
        this.diaryModalSubmit = document.getElementById('diaryModalSubmit');
        this.diaryModalClose = document.getElementById('diaryModalClose');
        this.calPrevMonth = document.getElementById('calPrevMonth');
        this.calNextMonth = document.getElementById('calNextMonth');
        this.addHabitBtn = document.getElementById('addHabitBtn');
        this.habitModal = document.getElementById('habitModal');
        this.habitNameInput = document.getElementById('habitNameInput');
        this.habitStartDateInput = document.getElementById('habitStartDateInput');
        this.habitEndDateInput = document.getElementById('habitEndDateInput');
        this.confirmHabitBtn = document.getElementById('confirmHabitBtn');
        this.cancelHabitBtn = document.getElementById('cancelHabitBtn');
        this.stampModal = document.getElementById('stampModal');
        this.closeStampModal = document.getElementById('closeStampModal');
        // Tag management
        this.tagManageBtn = document.getElementById('tagManageBtn');
        this.tagManageModal = document.getElementById('tagManageModal');
        this.tagNameInput = document.getElementById('tagNameInput');
        this.tagColorSwatches = document.getElementById('tagColorSwatches');
        this.addTagBtn = document.getElementById('addTagBtn');
        this.tagManageList = document.getElementById('tagManageList');
        this.closeTagManageBtn = document.getElementById('closeTagManageBtn');
        this.tagSelectorContainer = document.getElementById('tagSelectorContainer');
        this.editTagContainer = document.getElementById('editTagContainer');
        this.editMemoInput = document.getElementById('editMemoInput');
        // Settings modal
        this.manualSyncBtn = document.getElementById('manualSyncBtn');
        this.settingsModal = document.getElementById('settingsModal');
        this.settingsBtn = document.getElementById('settingsBtn');
        this.syncDot = document.getElementById('syncDot');
        this.gistTokenInput = document.getElementById('gistTokenInput');
        this.gistIdInput = document.getElementById('gistIdInput');
        this.confirmSettingsBtn = document.getElementById('confirmSettingsBtn');
        this.disconnectGistBtn = document.getElementById('disconnectGistBtn');
        this.cancelSettingsBtn = document.getElementById('cancelSettingsBtn');
        this.syncStatusRow = document.getElementById('syncStatusRow');
        this.syncStatusText = document.getElementById('syncStatusText');
        this.addTodoSection = document.querySelector('.add-todo-section');
        this.streakSummaryEl = document.getElementById('streakSummary');
        // Timebox elements
        this.timeboxTab  = document.getElementById('timeboxTab');
        this.timeboxView = document.getElementById('timeboxView');
    }

    initEventListeners() {
        this.dateInput.addEventListener('change', (e) => {
            this.currentDate = e.target.value;
            this.render();
        });

        this.prevDayBtn.addEventListener('click', () => this.changeDate(-1));
        this.nextDayBtn.addEventListener('click', () => this.changeDate(1));
        this.todayBtn.addEventListener('click', () => {
            this.currentDate = this.formatDate(new Date());
            this.setDateInput();
            this.render();
        });

        this.addTodoBtn.addEventListener('click', () => this.addTodo());
        this.todoInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.addTodo();
        });

        this.confirmHoldBtn.addEventListener('click', () => this.confirmHold());
        this.cancelHoldBtn.addEventListener('click', () => this.cancelHold());
        this.holdModal.addEventListener('click', (e) => {
            if (e.target === this.holdModal) this.cancelHold();
        });

        this.holdReasonPreset.addEventListener('change', (e) => {
            if (e.target.value === '기타') {
                this.holdReasonInput.style.display = 'block';
                this.holdReasonInput.value = '';
                this.holdReasonInput.focus();
            } else {
                this.holdReasonInput.style.display = 'none';
                this.holdReasonInput.value = '';
            }
        });

        this.dailyTab.addEventListener('click', () => this.switchView('daily'));
        this.weeklyTab.addEventListener('click', () => this.switchView('weekly'));
        this.diaryTab.addEventListener('click', () => this.switchView('diary'));

        // 모바일 하단 탭바
        document.querySelectorAll('.mobile-tab-btn').forEach(btn => {
            btn.addEventListener('click', () => this.switchView(btn.dataset.view));
        });

        // 모바일 백로그 토글
        const backlogToggle = document.getElementById('backlogMobileToggle');
        if (backlogToggle) {
            backlogToggle.addEventListener('click', () => {
                document.getElementById('backlogSidebarInner').classList.toggle('open');
                document.getElementById('backlogMobileChevron').classList.toggle('open');
            });
        }

        this.confirmEditBtn.addEventListener('click', () => this.confirmEdit());
        this.cancelEditBtn.addEventListener('click', () => this.cancelEdit());
        this.editModal.addEventListener('click', (e) => {
            if (e.target === this.editModal) this.cancelEdit();
        });
        this.editTaskInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') this.confirmEdit();
            if (e.key === 'Escape') this.cancelEdit();
        });

        this.calendarTab.addEventListener('click', () => this.switchView('calendar'));
        this.calPrevMonth.addEventListener('click', () => {
            this.calendarMonth--;
            if (this.calendarMonth < 0) { this.calendarMonth = 11; this.calendarYear--; }
            this.renderCalendar();
        });
        this.calNextMonth.addEventListener('click', () => {
            this.calendarMonth++;
            if (this.calendarMonth > 11) { this.calendarMonth = 0; this.calendarYear++; }
            this.renderCalendar();
        });
        this.addHabitBtn.addEventListener('click', () => this.openHabitModal());
        this.confirmHabitBtn.addEventListener('click', () => this.confirmHabit());
        this.cancelHabitBtn.addEventListener('click', () => this.habitModal.classList.remove('active'));
        this.habitModal.addEventListener('click', (e) => {
            if (e.target === this.habitModal) this.habitModal.classList.remove('active');
        });
        this.closeStampModal.addEventListener('click', () => this.stampModal.classList.remove('active'));
        this.stampModal.addEventListener('click', (e) => {
            if (e.target === this.stampModal) this.stampModal.classList.remove('active');
        });
        this.tagManageBtn.addEventListener('click', () => this.openTagManageModal());
        this.closeTagManageBtn.addEventListener('click', () => this.tagManageModal.classList.remove('active'));
        this.tagManageModal.addEventListener('click', (e) => {
            if (e.target === this.tagManageModal) this.tagManageModal.classList.remove('active');
        });
        this.addTagBtn.addEventListener('click', () => this.addTag());
        this.tagNameInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.addTag();
        });
        this.manualSyncBtn.addEventListener('click', () => this.syncFromGist());
        this.settingsBtn.addEventListener('click', () => this.openSettingsModal());
        this.confirmSettingsBtn.addEventListener('click', () => this.saveGistSettings());
        this.disconnectGistBtn.addEventListener('click', () => this.disconnectGist());
        this.cancelSettingsBtn.addEventListener('click', () => this.settingsModal.classList.remove('active'));
        this.settingsModal.addEventListener('click', (e) => {
            if (e.target === this.settingsModal) this.settingsModal.classList.remove('active');
        });

        this.initFocusScreen();
        // Hero button listeners
        if (this.heroHoldBtn) {
            this.heroHoldBtn.addEventListener('click', () => {
                if (this.runningTodoId !== null) this.holdTodo(this.runningTodoId);
            });
        }
        if (this.heroFinishBtn) {
            this.heroFinishBtn.addEventListener('click', () => {
                if (this.runningTodoId !== null) this.finishTodo(this.runningTodoId);
            });
        }
        if (this.heroResumeBtn) {
            this.heroResumeBtn.addEventListener('click', () => {
                const onHoldTodo = this.getCurrentDateTodos().find(t => t.onHold);
                if (onHoldTodo) this.resumeTodo(onHoldTodo.id);
            });
        }
        if (this.heroFinishHoldBtn) {
            this.heroFinishHoldBtn.addEventListener('click', () => {
                const onHoldTodo = this.getCurrentDateTodos().find(t => t.onHold);
                if (onHoldTodo) this.finishTodo(onHoldTodo.id);
            });
        }

        this.diaryFab.addEventListener('click', () => this.openDiaryModal());
        document.getElementById('diaryFoldAdd')?.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.openDiaryModal();
        });
        this.tbInitBoardEvents();
        this.diaryModalClose.addEventListener('click', () => this.closeDiaryModal());
        this.diaryModalSubmit.addEventListener('click', () => this.submitDiaryModal());
        this.diaryModal.addEventListener('click', (e) => {
            if (e.target === this.diaryModal) this.closeDiaryModal();
        });
        this.diaryModalInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) this.submitDiaryModal();
            if (e.key === 'Escape') this.closeDiaryModal();
        });

        // Timebox tab
        this.timeboxTab?.addEventListener('click', () => this.switchView('timebox'));
    }

    switchView(view) {
        if (view === 'timebox') view = 'daily'; // 타임박스는 할일 화면에 통합됨
        this.currentView = view;
        this.dailyTab.classList.remove('active');
        this.weeklyTab.classList.remove('active');
        this.calendarTab.classList.remove('active');
        this.diaryTab.classList.remove('active');
        this.timeboxTab?.classList.remove('active');
        document.querySelectorAll('.mobile-tab-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.view === view);
        });
        this.dailyView.style.display = 'none';
        this.weeklyView.style.display = 'none';
        this.calendarView.style.display = 'none';
        this.diaryView.style.display = 'none';
        if (this.timeboxView) this.timeboxView.style.display = 'none';
        this.dateSelector.style.visibility = 'hidden';

        if (view === 'daily') {
            this.dailyTab.classList.add('active');
            this.dailyView.style.display = 'block';
            this.dateSelector.style.visibility = 'visible';
            this.tbRenderBoard();
            if (!this.tbScrolledOnce && this.tbIsToday()) { this.tbScrolledOnce = true; this.tbScrollToNow(); }
        } else if (view === 'weekly') {
            this.weeklyTab.classList.add('active');
            this.weeklyView.style.display = 'block';
            this.renderPortfolioWeekly();
        } else if (view === 'calendar') {
            this.calendarTab.classList.add('active');
            this.calendarView.style.display = 'block';
            this.renderCalendar();
        } else if (view === 'diary') {
            this.diaryTab.classList.add('active');
            this.diaryView.style.display = 'block';
            this.renderDiaryFeed();
        } else if (view === 'timebox') {
            this.timeboxTab?.classList.add('active');
            if (this.timeboxView) this.timeboxView.style.display = 'block';
            this.tbRender();
        }
    }

    formatDate(date) {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    setDateInput() {
        this.dateInput.value = this.currentDate;
    }

    changeDate(days) {
        const date = new Date(this.currentDate);
        date.setDate(date.getDate() + days);
        this.currentDate = this.formatDate(date);
        this.setDateInput();
        this.render();
    }

    loadFromLocalStorage() {
        const data = localStorage.getItem('todoTrackerData');
        return data ? JSON.parse(data) : {};
    }

    saveToLocalStorage() {
        localStorage.setItem('todoTrackerData', JSON.stringify(this.todos));
        this.taskHistoryCache = null;
        this.scheduleCloudSync();
    }

    truncate(text, max) {
        return text.length > max ? text.substring(0, max) + '...' : text;
    }

    loadTags() {
        const data = localStorage.getItem('todoTrackerTags');
        return data ? JSON.parse(data) : [];
    }

    saveTags() {
        localStorage.setItem('todoTrackerTags', JSON.stringify(this.tags));
        this.scheduleCloudSync();
    }

    loadHabits() {
        const data = localStorage.getItem('todoTrackerHabits');
        return data ? JSON.parse(data) : [];
    }

    saveHabits() {
        localStorage.setItem('todoTrackerHabits', JSON.stringify(this.habits));
        this.scheduleCloudSync();
    }

    loadDiary() {
        const data = localStorage.getItem('todoTrackerDiary');
        return data ? JSON.parse(data) : {};
    }

    saveDiary() {
        localStorage.setItem('todoTrackerDiary', JSON.stringify(this.diary));
        this.scheduleCloudSync();
    }

    getCurrentDateDiary() {
        return this.diaryOwn(this.currentDate);
    }

    // 매일생각에 보이는 기록(Claude 작업 요약은 할일 탭에 따로 보여준다)
    diaryOwn(date) {
        return (this.diary[date] || []).filter(e => e.source !== 'claude');
    }

    addDiaryEntry(text, source = 'manual') {
        if (!text.trim()) return;
        const entry = {
            id: Date.now(),
            text: text.trim(),
            time: new Date().toTimeString().slice(0, 5),
            source
        };
        if (!this.diary[this.currentDate]) this.diary[this.currentDate] = [];
        this.diary[this.currentDate].unshift(entry);
        this.saveDiary();
        this.renderDiary();
        if (this.currentView === 'diary') this.renderDiaryFeed();
        this.syncToGist();
    }

    deleteDiaryEntry(id, date = null) {
        const targetDate = date || this.currentDate;
        if (!this.diary[targetDate]) return;
        this.diary[targetDate] = this.diary[targetDate].filter(e => e.id !== id);
        this.saveDiary();
        this.renderDiary();
        if (this.currentView === 'diary') this.renderDiaryFeed();
        this.syncToGist();
    }

    openDiaryModal() {
        const d = new Date(this.currentDate + 'T00:00:00');
        const label = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
        document.getElementById('diaryModalTitle').textContent = label;
        this.diaryModal.classList.add('active');
        document.body.style.overflow = 'hidden';
        this.diaryModalInput.focus();
    }

    closeDiaryModal() {
        this.diaryModal.classList.remove('active');
        document.body.style.overflow = '';
        this.diaryModalInput.value = '';
    }

    submitDiaryModal() {
        const text = this.diaryModalInput.value.trim();
        if (!text) return;
        this.addDiaryEntry(text);
        this.closeDiaryModal();
    }

    renderDiaryFeed() {
        const feedEl = document.getElementById('diaryFeed');
        if (!feedEl) return;

        const dates = Object.keys(this.diary)
            .filter(d => this.diaryOwn(d).length > 0)
            .sort((a, b) => b.localeCompare(a));

        feedEl.innerHTML = '';

        const totalCount = dates.reduce((sum, d) => sum + this.diaryOwn(d).length, 0);
        const countEl = document.getElementById('diaryFeedCount');
        if (countEl) countEl.textContent = `${totalCount}개`;

        if (dates.length === 0) {
            feedEl.innerHTML = '<div class="diary-feed-empty">아직 기록이 없습니다<br><span>우측 하단 버튼을 눌러 첫 생각을 남겨보세요</span></div>';
            return;
        }

        const today = this.formatDate(new Date());
        const yesterday = this.formatDate(new Date(Date.now() - 86400000));
        dates.forEach(date => {
            const entries = this.diaryOwn(date).sort((a, b) => b.id - a.id);

            const group = document.createElement('div');
            group.className = 'diary-feed-group';

            const dateHeader = document.createElement('div');
            dateHeader.className = 'diary-feed-date';
            const d = new Date(date + 'T00:00:00');
            const DOW = ['일','월','화','수','목','금','토'];
            const label = `${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW[d.getDay()]})`;
            if (date === today) dateHeader.textContent = `오늘 · ${label}`;
            else if (date === yesterday) dateHeader.textContent = `어제 · ${label}`;
            else dateHeader.textContent = label;
            group.appendChild(dateHeader);

            entries.forEach(entry => {
                const card = document.createElement('div');
                card.className = 'diary-feed-card';

                const meta = document.createElement('div');
                meta.className = 'diary-feed-card-meta';

                const timeEl = document.createElement('span');
                timeEl.className = 'diary-feed-time';
                timeEl.textContent = entry.time;
                meta.appendChild(timeEl);

                const delBtn = document.createElement('button');
                delBtn.className = 'diary-delete-btn';
                delBtn.textContent = '✕';
                delBtn.onclick = () => this.deleteDiaryEntry(entry.id, date);

                const textEl = document.createElement('div');
                textEl.className = 'diary-feed-card-text';
                textEl.textContent = entry.text;

                card.appendChild(meta);
                card.appendChild(delBtn);
                card.appendChild(textEl);

                if (entry.source === 'imessage') {
                    const src = document.createElement('div');
                    src.className = 'diary-entry-source';
                    src.textContent = 'iMessage에서 등록';
                    card.appendChild(src);
                }

                group.appendChild(card);
            });

            feedEl.appendChild(group);
        });
    }

    renderDiary() {
        const entries = this.getCurrentDateDiary();
        const list = document.getElementById('diaryList');
        const countEl = document.getElementById('diaryCount');
        if (!list) return;

        countEl.textContent = entries.length > 0 ? `${entries.length}개` : '';

        list.innerHTML = '';
        if (entries.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'diary-empty';
            empty.textContent = '아직 기록이 없습니다';
            list.appendChild(empty);
            return;
        }

        entries.forEach(entry => {
            const el = document.createElement('div');
            el.className = 'diary-entry';

            const meta = document.createElement('div');
            meta.className = 'diary-entry-meta';

            const timeEl = document.createElement('span');
            timeEl.className = 'diary-entry-time';
            timeEl.textContent = entry.time;
            meta.appendChild(timeEl);

            if (entry.source === 'imessage') {
                const src = document.createElement('span');
                src.className = 'diary-entry-source';
                src.textContent = '💬 iMessage';
                meta.appendChild(src);
            }

            const textEl = document.createElement('div');
            textEl.className = 'diary-entry-text';
            textEl.textContent = entry.text;

            const delBtn = document.createElement('button');
            delBtn.className = 'diary-delete-btn';
            delBtn.textContent = '×';
            delBtn.onclick = () => this.deleteDiaryEntry(entry.id);

            el.appendChild(meta);
            el.appendChild(textEl);
            el.appendChild(delBtn);
            list.appendChild(el);
        });
    }

    // ── 캘린더 ────────────────────────────────────

    renderMotivationQuote() {
        const el = document.getElementById('motivationQuote');
        if (!el) return;
        // 날짜 기반 시드로 하루 동안 같은 문구 유지
        const today = this.formatDate(new Date());
        const seed = today.replace(/-/g, '') | 0;
        const quote = this.QUOTES[seed % this.QUOTES.length];
        el.innerHTML = `
            <div class="motivation-quote-text">${quote.text}</div>
            ${quote.author ? `<div class="motivation-quote-author">— ${quote.author}</div>` : ''}
        `;
    }

    renderCalendar() {
        this.renderMotivationQuote();
        const year = this.calendarYear;
        const month = this.calendarMonth;
        const monthNames = ['1월','2월','3월','4월','5월','6월','7월','8월','9월','10월','11월','12월'];
        document.getElementById('calMonthLabel').textContent = `${year}년 ${monthNames[month]}`;

        const firstDayOfWeek = new Date(year, month, 1).getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const today = this.formatDate(new Date());

        const monthStart = `${year}-${String(month + 1).padStart(2, '0')}-01`;
        const monthEnd = `${year}-${String(month + 1).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;
        const activeHabits = this.habits.filter(h => h.startDate <= monthEnd && h.endDate >= monthStart);

        const grid = document.getElementById('calendarGrid');
        grid.innerHTML = '';

        ['일','월','화','수','목','금','토'].forEach(d => {
            const h = document.createElement('div');
            h.className = 'cal-day-header';
            h.textContent = d;
            grid.appendChild(h);
        });

        for (let i = 0; i < firstDayOfWeek; i++) {
            const empty = document.createElement('div');
            empty.className = 'cal-cell empty';
            grid.appendChild(empty);
        }

        for (let day = 1; day <= daysInMonth; day++) {
            const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            const cell = document.createElement('div');
            cell.className = 'cal-cell';
            if (dateStr === today) cell.classList.add('today');

            const dayNum = document.createElement('div');
            dayNum.className = 'cal-day-num';
            dayNum.textContent = day;
            cell.appendChild(dayNum);

            const dayOfWeek = new Date(year, month, day).getDay();
            const dayHabits = activeHabits.filter(h =>
                h.startDate <= dateStr && h.endDate >= dateStr &&
                (!h.days || h.days.length === 0 || h.days.includes(dayOfWeek))
            );

            if (dayHabits.length > 0) {
                const stampsDiv = document.createElement('div');
                stampsDiv.className = 'cal-stamps';
                dayHabits.forEach(habit => {
                    const stamped = !!habit.stamps[dateStr];
                    const el = document.createElement('span');
                    el.className = `cal-stamp ${stamped ? 'stamped' : 'unstamped'}`;
                    el.textContent = habit.stamp;
                    el.title = habit.name;
                    el.style.setProperty('--habit-color', habit.color);
                    stampsDiv.appendChild(el);
                });
                cell.appendChild(stampsDiv);
                cell.style.cursor = 'pointer';
                cell.addEventListener('click', () => this.openStampModal(dateStr, dayHabits));
            }

            grid.appendChild(cell);
        }

        this.renderHabitLegend(activeHabits);
        this.renderStreakSummary(activeHabits);
    }

    renderStreakSummary(habits) {
        if (!this.streakSummaryEl) {
            this.streakSummaryEl = document.getElementById('streakSummary');
        }
        const el = this.streakSummaryEl;
        if (!el) return;

        if (!habits || habits.length === 0) {
            el.innerHTML = '';
            return;
        }

        const today = this.formatDate(new Date());
        const items = habits.map(h => {
            const streak = this.calcStreak(h);
            const totalDone = Object.keys(h.stamps || {}).length;
            const remaining = h.endDate >= today
                ? Math.round((new Date(h.endDate) - new Date(today)) / 86400000) + 1
                : 0;
            const todayDone = !!h.stamps[today];
            return { ...h, streak, totalDone, remaining, todayDone };
        }).sort((a, b) => b.streak - a.streak);

        // 진행 중 카운트를 사이드바 헤더에 반영
        const subEl = document.querySelector('.streak-sidebar-title');
        if (subEl) {
            const activeCount = items.filter(h => h.streak > 0).length;
            subEl.dataset.sub = activeCount > 0 ? `${activeCount}개 진행 중` : '';
        }

        el.innerHTML = `
            <div class="streak-dashboard">
                <div class="streak-cards-grid">
                    ${items.map(h => `
                        <div class="streak-card-v2 ${h.streak > 0 ? 'active' : 'inactive'}" style="--habit-color:${h.color}">
                            <div class="streak-card-top">
                                ${h.todayDone
                                    ? '<span class="streak-today-badge">오늘 완료</span>'
                                    : h.streak > 0
                                        ? '<span class="streak-burning-badge">이어가는 중</span>'
                                        : '<span class="streak-idle-badge">오늘 아직</span>'}
                            </div>
                            <div class="streak-card-number ${h.streak > 0 ? '' : 'zero'}">
                                ${h.streak > 0 ? h.stamp : '—'} ${h.streak}
                            </div>
                            <div class="streak-card-label">일 연속</div>
                            <div class="streak-card-name">${h.name}</div>
                            <div class="streak-card-meta">
                                <span>${h.totalDone}일 완료</span>
                                <span>D-${h.remaining}</span>
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>
        `;
    }



    renderHabitLegend(habits) {
        const legend = document.getElementById('habitLegend');
        if (!habits || habits.length === 0) {
            legend.innerHTML = '';
            return;
        }
        const today = this.formatDate(new Date());
        legend.innerHTML = habits.map(h => {
            const stamped = Object.keys(h.stamps || {}).length;
            const remaining = h.endDate >= today
                ? Math.round((new Date(h.endDate) - new Date(today)) / 86400000) + 1
                : 0;
            const streak = this.calcStreak(h);
            const streakBadge = streak > 0
                ? `<span class="streak-badge">🔥 ${streak}일 연속</span>`
                : '';
            return `
                <div class="habit-legend-item" style="--habit-color: ${h.color}">
                    <span class="habit-legend-stamp">${h.stamp}</span>
                    <span class="habit-legend-name">${h.name}</span>
                    ${streakBadge}
                    <span class="habit-legend-count">${stamped}일 완료 · D-${remaining}</span>
                    <button class="habit-delete-btn" data-habit-id="${h.id}" title="삭제">✕</button>
                </div>
            `;
        }).join('');
        legend.querySelectorAll('.habit-delete-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.deleteHabit(Number(btn.dataset.habitId));
            });
        });
    }

    openStampModal(dateStr, habits) {
        const [y, m, d] = dateStr.split('-').map(Number);
        document.getElementById('stampModalDate').textContent = `${y}년 ${m}월 ${d}일`;

        const container = document.getElementById('stampModalHabits');
        container.innerHTML = '';

        habits.forEach(habit => {
            const item = document.createElement('div');
            item.className = 'stamp-modal-item';

            const label = document.createElement('div');
            label.className = 'stamp-modal-label';
            label.innerHTML = `<span class="stamp-modal-emoji">${habit.stamp}</span><span>${habit.name}</span>`;

            const btn = document.createElement('button');
            const update = () => {
                const stamped = !!habit.stamps[dateStr];
                btn.className = `stamp-toggle-btn ${stamped ? 'stamped' : ''}`;
                btn.textContent = stamped ? '✓ 완료' : '스탬프 찍기';
                btn.style.setProperty('--habit-color', habit.color);
            };
            update();
            btn.addEventListener('click', () => {
                this.toggleStamp(habit.id, dateStr);
                update();
                this.renderCalendar();
            });

            item.appendChild(label);
            item.appendChild(btn);
            container.appendChild(item);
        });

        this.stampModal.classList.add('active');
    }

    toggleStamp(habitId, dateStr) {
        const habit = this.habits.find(h => h.id === habitId);
        if (!habit) return;
        if (habit.stamps[dateStr]) delete habit.stamps[dateStr];
        else habit.stamps[dateStr] = true;
        this.saveHabits();
    }

    openHabitModal() {
        this.habitNameInput.value = '';
        this.habitStartDateInput.value = this.formatDate(new Date());
        this.habitEndDateInput.value = '';
        this.pendingHabitStamp = this.STAMPS[0];
        this.pendingHabitColor = this.TAG_COLORS[2]; // green
        this.pendingHabitDays = [];
        this.renderDaySelector();
        this.renderStampPicker();
        this.renderHabitColorSwatches();
        this.habitModal.classList.add('active');
        this.habitNameInput.focus();
    }

    renderDaySelector() {
        const labels = ['일','월','화','수','목','금','토'];
        const container = document.getElementById('daySelector');
        container.style.setProperty('--habit-color', this.pendingHabitColor);
        container.innerHTML = labels.map((d, i) => `
            <button type="button" class="day-btn ${this.pendingHabitDays.includes(i) ? 'selected' : ''}" data-day="${i}">${d}</button>
        `).join('');
        container.querySelectorAll('.day-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const day = Number(btn.dataset.day);
                const idx = this.pendingHabitDays.indexOf(day);
                if (idx === -1) this.pendingHabitDays.push(day);
                else this.pendingHabitDays.splice(idx, 1);
                this.renderDaySelector();
            });
        });
    }

    renderStampPicker() {
        const picker = document.getElementById('stampPicker');
        picker.innerHTML = this.STAMPS.map(s => `
            <span class="stamp-option ${s === this.pendingHabitStamp ? 'selected' : ''}" data-stamp="${s}">${s}</span>
        `).join('');
        picker.querySelectorAll('.stamp-option').forEach(el => {
            el.addEventListener('click', () => {
                this.pendingHabitStamp = el.dataset.stamp;
                this.renderStampPicker();
            });
        });
    }

    renderColorSwatches(container, selectedColor, onSelect) {
        container.innerHTML = this.TAG_COLORS.map(color => `
            <span class="tag-color-swatch ${color === selectedColor ? 'selected' : ''}" data-color="${color}" style="background: ${color}"></span>
        `).join('');
        container.querySelectorAll('.tag-color-swatch').forEach(swatch => {
            swatch.addEventListener('click', () => onSelect(swatch.dataset.color));
        });
    }

    renderHabitColorSwatches() {
        this.renderColorSwatches(
            document.getElementById('habitColorSwatches'),
            this.pendingHabitColor,
            (color) => { this.pendingHabitColor = color; this.renderHabitColorSwatches(); this.renderDaySelector(); }
        );
    }

    confirmHabit() {
        const name = this.habitNameInput.value.trim();
        const startDate = this.habitStartDateInput.value;
        const endDate = this.habitEndDateInput.value;
        if (!name || !startDate || !endDate) {
            if (!name) this.habitNameInput.style.outline = '2px solid #FF6B6B';
            if (!startDate) this.habitStartDateInput.style.outline = '2px solid #FF6B6B';
            if (!endDate) this.habitEndDateInput.style.outline = '2px solid #FF6B6B';
            setTimeout(() => {
                this.habitNameInput.style.outline = '';
                this.habitStartDateInput.style.outline = '';
                this.habitEndDateInput.style.outline = '';
            }, 1200);
            return;
        }
        this.habits.push({
            id: Date.now(),
            name,
            endDate,
            startDate,
            stamp: this.pendingHabitStamp,
            color: this.pendingHabitColor,
            days: [...this.pendingHabitDays],
            stamps: {}
        });
        this.saveHabits();
        this.habitModal.classList.remove('active');
        this.renderCalendar();
    }

    deleteHabit(id) {
        this.habits = this.habits.filter(h => h.id !== id);
        this.saveHabits();
        this.renderCalendar();
    }

    getCurrentDateTodos() {
        if (!this.todos[this.currentDate]) {
            this.todos[this.currentDate] = [];
        }
        return this.todos[this.currentDate];
    }

    addTodo() {
        let text = this.todoInput.value.trim();
        if (!text) return;
        // "보고서 1h"처럼 쓰면 예상 시간으로 읽고, 없으면 선택한 칩 값을 쓴다
        const parsedMin = this.tbParseTime(text);
        const stripped = parsedMin > 0 ? this.tbStripTime(text) : text;
        if (stripped) text = stripped;
        const estimatedMinutes = parsedMin > 0 ? parsedMin : this.tbSelectedMin;

        const autoTagIds = this.autoAssignTagsFromText(text);
        const mergedTagIds = [...new Set([...this.selectedTagIds, ...autoTagIds])];

        const todo = {
            id: Date.now(),
            text: text,
            tags: mergedTagIds,
            memo: '',
            completed: false,
            startTime: null,
            elapsedTime: 0,
            running: false,
            onHold: false,
            holdHistory: [],
            estimatedMinutes
        };

        this.getCurrentDateTodos().push(todo);
        this.todoInput.value = '';
        this.selectedTagIds = [];
        this.renderAddTagSelector();
        this.saveToLocalStorage();
        this.render();
    }

    autoAssignTagsFromText(text) {
        const catIds = this.pfAutoClassifyMultiple(text);
        if (!catIds.length) return [];
        const categories = this.pfCategories();
        const tagIds = [];
        catIds.forEach((catId, i) => {
            const cat = categories.find(c => c.id === catId);
            if (!cat) return;
            let tag = this.tags.find(t => t.name.toLowerCase() === cat.label.toLowerCase());
            if (!tag) {
                tag = { id: Date.now() + i + 1, name: cat.label, color: cat.color };
                this.tags.push(tag);
                this.saveTags();
                this.renderTagChips();
            }
            tagIds.push(tag.id);
        });
        return tagIds;
    }

    // ── Feature 1: 태스크 기록 자동완성 ─────────────

    getTaskHistory(filter = '') {
        if (!this.taskHistoryCache) {
            const counts = {};
            Object.values(this.todos).forEach(dayTodos => {
                dayTodos.forEach(t => {
                    const key = t.text.trim();
                    if (key) counts[key] = (counts[key] || 0) + 1;
                });
            });
            this.taskHistoryCache = Object.entries(counts).sort((a, b) => b[1] - a[1]);
        }
        return this.taskHistoryCache
            .filter(([text]) => !filter || text.toLowerCase().includes(filter.toLowerCase()))
            .slice(0, 7)
            .map(([text]) => text);
    }

    initTaskHistoryAutocomplete() {
        const input = this.todoInput;
        const dropdown = document.getElementById('taskHistoryDropdown');
        if (!input || !dropdown) return;

        const show = (items) => {
            if (items.length === 0) { dropdown.style.display = 'none'; return; }
            dropdown.innerHTML = items.map(text =>
                `<div class="task-history-item">${text}</div>`
            ).join('');
            dropdown.style.display = 'block';
            dropdown.querySelectorAll('.task-history-item').forEach(el => {
                el.addEventListener('mousedown', (e) => {
                    e.preventDefault();
                    input.value = el.textContent;
                    dropdown.style.display = 'none';
                    input.focus();
                });
            });
        };

        input.addEventListener('input', () => {
            const val = input.value.trim();
            if (!val) { dropdown.style.display = 'none'; return; }
            show(this.getTaskHistory(val));
        });
        input.addEventListener('focus', () => {
            const val = input.value.trim();
            if (val) show(this.getTaskHistory(val));
        });
        input.addEventListener('blur', () => {
            setTimeout(() => { dropdown.style.display = 'none'; }, 150);
        });
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') dropdown.style.display = 'none';
        });
    }

    // ── Feature 2: 스트릭 계산 ────────────────────────

    calcStreak(habit) {
        const targetDays = habit.days && habit.days.length > 0 ? habit.days : null;
        let streak = 0;
        const today = new Date();

        for (let i = 0; i < 366; i++) {
            const d = new Date(today);
            d.setDate(d.getDate() - i);
            const dayOfWeek = d.getDay();
            const dateStr = this.formatDate(d);

            // Skip days not in target
            if (targetDays && !targetDays.includes(dayOfWeek)) continue;

            if (habit.stamps[dateStr]) {
                streak++;
            } else if (i === 0) {
                // Today is a target day but not stamped yet — don't penalize
                continue;
            } else {
                break;
            }
        }
        return streak;
    }

    // ── Feature 3: 태스크 메모 렌더 ──────────────────

    renderTodoMemo(todo) {
        const section = document.createElement('div');
        section.className = 'todo-memo-section';

        const toggle = document.createElement('button');
        toggle.className = `memo-toggle-btn${todo.memo ? ' has-memo' : ''}`;
        toggle.textContent = todo.memo ? '📝 메모' : '+ 메모';

        const area = document.createElement('div');
        area.className = 'memo-area';
        area.style.display = todo.memo ? 'block' : 'none';

        const textarea = document.createElement('textarea');
        textarea.className = 'memo-textarea';
        textarea.placeholder = '메모를 입력하세요...';
        textarea.value = todo.memo || '';
        textarea.addEventListener('input', () => {
            todo.memo = textarea.value;
            this.saveToLocalStorage();
            toggle.textContent = todo.memo ? '📝 메모' : '+ 메모';
            toggle.classList.toggle('has-memo', !!todo.memo);
        });

        toggle.addEventListener('click', () => {
            const visible = area.style.display !== 'none';
            area.style.display = visible ? 'none' : 'block';
            if (!visible) textarea.focus();
        });

        area.appendChild(textarea);
        section.appendChild(toggle);
        section.appendChild(area);
        return section;
    }

    initDropZone() {
        const zone = this.addTodoSection;
        if (!zone) return;

        zone.addEventListener('dragover', (e) => {
            e.preventDefault();
            zone.classList.add('drop-over');
        });
        zone.addEventListener('dragleave', () => {
            zone.classList.remove('drop-over');
        });
        zone.addEventListener('drop', (e) => {
            e.preventDefault();
            zone.classList.remove('drop-over');
            try {
                const { todoId, fromDate } = JSON.parse(e.dataTransfer.getData('text/plain'));
                this.moveBacklogTodo(todoId, fromDate, this.currentDate);
            } catch {}
        });
    }

    moveBacklogTodo(todoId, fromDate, toDate) {
        if (fromDate === toDate) return;
        const fromList = this.todos[fromDate];
        if (!fromList) return;
        const idx = fromList.findIndex(t => t.id === todoId);
        if (idx === -1) return;

        const [todo] = fromList.splice(idx, 1);
        if (toDate > fromDate) {
            if (!todo.firstDate) todo.firstDate = fromDate;
            delete todo.scheduledAt;
        }
        if (!this.todos[toDate]) this.todos[toDate] = [];
        this.todos[toDate].push(todo);

        this.saveToLocalStorage();
        this.render();
    }

    renderTagChips(container, selectedIds, onToggle, emptyHtml = '') {
        if (!container) return;
        if (this.tags.length === 0) {
            container.innerHTML = emptyHtml;
            return;
        }
        container.innerHTML = this.tags.map(tag => {
            const selected = selectedIds.includes(tag.id);
            return `<span class="tag-chip ${selected ? 'selected' : ''}" data-tag-id="${tag.id}" style="--tag-color: ${tag.color}">${tag.name}</span>`;
        }).join('');
        container.querySelectorAll('.tag-chip').forEach(chip => {
            chip.addEventListener('click', () => onToggle(Number(chip.dataset.tagId)));
        });
    }

    renderAddTagSelector() {
        this.renderTagChips(
            this.tagSelectorContainer,
            this.selectedTagIds,
            (tagId) => {
                const idx = this.selectedTagIds.indexOf(tagId);
                if (idx === -1) this.selectedTagIds.push(tagId);
                else this.selectedTagIds.splice(idx, 1);
                this.renderAddTagSelector();
            }
        );
    }

    renderEditTagSelector() {
        this.renderTagChips(
            this.editTagContainer,
            this.editSelectedTagIds,
            (tagId) => {
                const idx = this.editSelectedTagIds.indexOf(tagId);
                if (idx === -1) this.editSelectedTagIds.push(tagId);
                else this.editSelectedTagIds.splice(idx, 1);
                this.renderEditTagSelector();
            },
            '<span style="color: var(--text-faint); font-size: 12px;">등록된 태그 없음 — 🏷 버튼으로 추가하세요</span>'
        );
    }

    openTagManageModal() {
        this.tagNameInput.value = '';
        this.pendingTagColor = this.TAG_COLORS[0];
        this.renderTagColorSwatches();
        this.renderTagManageList();
        this.tagManageModal.classList.add('active');
        this.tagNameInput.focus();
    }

    renderTagColorSwatches() {
        this.renderColorSwatches(
            this.tagColorSwatches,
            this.pendingTagColor,
            (color) => { this.pendingTagColor = color; this.renderTagColorSwatches(); }
        );
    }

    renderTagManageList() {
        if (this.tags.length === 0) {
            this.tagManageList.innerHTML = '<div style="color: var(--text-faint); font-size: 13px; padding: 8px 0;">등록된 태그가 없습니다</div>';
            return;
        }
        this.tagManageList.innerHTML = this.tags.map(tag => `
            <div class="tag-manage-item">
                <span class="tag-chip" style="--tag-color: ${tag.color}">${tag.name}</span>
                <button class="tag-delete-btn" data-tag-id="${tag.id}">삭제</button>
            </div>
        `).join('');
        this.tagManageList.querySelectorAll('.tag-delete-btn').forEach(btn => {
            btn.addEventListener('click', () => this.deleteTag(Number(btn.dataset.tagId)));
        });
    }

    addTag() {
        const name = this.tagNameInput.value.trim();
        if (!name) return;
        if (this.tags.some(t => t.name === name)) {
            this.tagNameInput.style.outline = '2px solid #FF6B6B';
            setTimeout(() => this.tagNameInput.style.outline = '', 1200);
            return;
        }
        this.tags.push({ id: Date.now(), name, color: this.pendingTagColor });
        this.saveTags();
        this.tagNameInput.value = '';
        this.renderTagManageList();
        this.renderAddTagSelector();
    }

    deleteTag(id) {
        this.tags = this.tags.filter(t => t.id !== id);
        Object.values(this.todos).forEach(dayTodos => {
            dayTodos.forEach(todo => {
                if (todo.tags) todo.tags = todo.tags.filter(tagId => tagId !== id);
            });
        });
        this.selectedTagIds = this.selectedTagIds.filter(tagId => tagId !== id);
        this.editSelectedTagIds = this.editSelectedTagIds.filter(tagId => tagId !== id);
        this.saveTags();
        this.saveToLocalStorage();
        this.renderTagManageList();
        this.renderAddTagSelector();
        this.render();
    }

    deleteTodo(id) {
        const todos = this.getCurrentDateTodos();
        const index = todos.findIndex(t => t.id === id);
        if (index !== -1) {
            if (this.runningTimers.has(id)) {
                this.stopTask(id);
            }
            this.notifiedTasks.delete(id);
            todos.splice(index, 1);
            this.saveToLocalStorage();
            this.render();
        }
    }

    startTodo(id) {
        const todos = this.getCurrentDateTodos();
        const todo = todos.find(t => t.id === id);
        if (!todo || todo.running) return;

        todo.running = true;
        todo.startTime = Date.now();
        this.runningTodoId = id;
        this.runningTimers.set(id, setInterval(() => this.updateTimer(id), 1000));

        this.saveToLocalStorage();
        this.updatePageTitle();
        this.render();
    }

    stopTask(id) {
        const todos = this.getCurrentDateTodos();
        const todo = todos.find(t => t.id === id);
        if (todo && todo.running) {
            todo.elapsedTime += Date.now() - todo.startTime;
            todo.running = false;
            todo.startTime = null;
        }
        this.stopTimer(id);
    }

    holdTodo(id) {
        this.pendingHoldTodoId = id;
        this.holdReasonPreset.value = '정의 안됨';
        this.holdReasonInput.value = '';
        this.holdReasonInput.style.display = 'none';
        this.holdModal.classList.add('active');
        this.holdReasonPreset.focus();
    }

    confirmHold() {
        if (this.pendingHoldTodoId === null) return;

        let reason = this.holdReasonPreset.value;
        if (reason === '기타') {
            const customReason = this.holdReasonInput.value.trim();
            reason = customReason || '기타 (사유 미입력)';
        }

        const todos = this.getCurrentDateTodos();
        const todo = todos.find(t => t.id === this.pendingHoldTodoId);

        if (!todo) {
            this.cancelHold();
            return;
        }

        const elapsed = Date.now() - todo.startTime;
        todo.elapsedTime += elapsed;

        todo.holdHistory.push({
            reason: reason,
            timestamp: Date.now(),
            duration: 0,
            holdStartTime: Date.now()
        });

        todo.running = false;
        todo.onHold = true;
        todo.startTime = null;

        this.stopTimer(this.pendingHoldTodoId);
        this.saveToLocalStorage();
        this.cancelHold();
        this.updatePageTitle();
        this.render();
    }

    cancelHold() {
        this.pendingHoldTodoId = null;
        this.holdReasonPreset.value = '정의 안됨';
        this.holdReasonInput.value = '';
        this.holdReasonInput.style.display = 'none';
        this.holdModal.classList.remove('active');
    }

    openEditModal(id) {
        const todos = this.getCurrentDateTodos();
        const todo = todos.find(t => t.id === id);
        if (!todo) return;

        this.pendingEditTodoId = id;
        this.editTaskInput.value = todo.text;
        this.editTaskDate.value = this.currentDate;
        this.editSelectedTagIds = [...(todo.tags || [])];
        this.editMemoInput.value = todo.memo || '';
        this.renderEditTagSelector();
        this.editModal.classList.add('active');
        this.editTaskInput.focus();
        this.editTaskInput.select();
    }

    confirmEdit() {
        if (this.pendingEditTodoId === null) return;

        const newText = this.editTaskInput.value.trim();
        const newDate = this.editTaskDate.value;
        if (!newText) return;

        const todos = this.getCurrentDateTodos();
        const todoIndex = todos.findIndex(t => t.id === this.pendingEditTodoId);
        if (todoIndex === -1) { this.cancelEdit(); return; }

        const todo = todos[todoIndex];
        todo.text = newText;
        todo.tags = [...this.editSelectedTagIds];
        todo.memo = this.editMemoInput.value.trim();

        if (newDate && newDate !== this.currentDate) {
            if (this.runningTimers.has(todo.id)) {
                this.stopTask(todo.id);
            }
            todos.splice(todoIndex, 1);
            if (!this.todos[newDate]) {
                this.todos[newDate] = [];
            }
            this.todos[newDate].push(todo);
        }

        this.saveToLocalStorage();
        this.cancelEdit();
        this.render();
    }

    cancelEdit() {
        this.pendingEditTodoId = null;
        this.editModal.classList.remove('active');
    }

    // ── Gist 설정 모달 ──────────────────────────────

    openSettingsModal() {
        if (this.cloud) return this.openNotionSettings();
        this.gistTokenInput.value = this.gistToken ? '••••••••••••••••••••' : '';
        this.gistIdInput.value = this.gistId;
        this.syncStatusRow.style.display = 'none';
        this.settingsModal.classList.add('active');
        if (!this.gistToken) this.gistTokenInput.focus();
    }

    saveGistSettings() {
        const tokenVal = this.gistTokenInput.value.trim();
        const idVal = this.gistIdInput.value.trim();

        // 마스킹된 값이면 기존 토큰 유지
        if (tokenVal && !tokenVal.startsWith('•')) {
            this.gistToken = tokenVal;
            localStorage.setItem('gist_token', this.gistToken);
        }
        if (idVal) {
            this.gistId = idVal;
            localStorage.setItem('gist_id', this.gistId);
        }

        this.settingsModal.classList.remove('active');
        this.startSyncInterval();
        this.syncToGist();
    }

    disconnectGist() {
        this.gistToken = '';
        this.gistId = '';
        localStorage.removeItem('gist_token');
        localStorage.removeItem('gist_id');
        clearInterval(this.syncIntervalTimer);
        this.settingsModal.classList.remove('active');
        this.updateSyncDot('idle');
    }

    // ── 노션 동기화 (데스크톱 앱) ──────────────────────────

    async cloudInit() {
        if (this.settingsBtn) this.settingsBtn.title = '노션 동기화 설정';
        if (this.manualSyncBtn) this.manualSyncBtn.title = '지금 노션과 동기화';
        this.initNotionSettings();
        const st = await this.cloud.status();
        this.cloudConnected = st.connected;
        this.updateSyncDot();
        if (this.cloudConnected) await this.cloudSyncNow(true);
        this.carryReady = true;
        this.carryOverBacklog();
        this.claudeInboxPoll();
        setInterval(() => this.claudeInboxPoll(), 5 * 60 * 1000);
        window.addEventListener('focus', () => this.claudeInboxPoll());
        this.syncIntervalTimer = setInterval(() => this.cloudSyncNow(), 90 * 1000);
        window.addEventListener('focus', () => this.cloudSyncNow());
        this.cloud.onCommand?.((name) => this.runCommand(name));
        this.cloud.onFlushRequest(async () => {
            clearTimeout(this.cloudDebounce);
            if (this.cloudConnected) await this.cloudSyncNow();
            this.cloud.flushed();
        });
    }

    runCommand(name) {
        const views = { 'view-daily': 'daily', 'view-calendar': 'calendar', 'view-diary': 'diary', 'view-weekly': 'weekly' };
        if (views[name]) return this.switchView(views[name]);
        if (name === 'new-task') { this.switchView('daily'); this.todoInput.focus(); return; }
        if (name === 'new-thought') return this.openDiaryModal();
        if (name === 'prev-day') { this.switchView('daily'); return this.changeDate(-1); }
        if (name === 'next-day') { this.switchView('daily'); return this.changeDate(1); }
        if (name === 'today') { this.switchView('daily'); this.currentDate = this.formatDate(new Date()); this.setDateInput(); return this.render(); }
        if (name === 'sync') return this.cloudSyncNow(true);
        if (name === 'settings') return this.openSettingsModal();
        if (name === 'wrap-up') return this.openWrapModal();
        if (name === 'focus-screen') return this.toggleFocusScreen();
    }

    cloudSnapshot() {
        return {
            todos: this.todos, tags: this.tags, habits: this.habits, diary: this.diary,
            tbBlocked: this.tbBlocked, pfCatOverrides: this.pfCatOverrides,
        };
    }

    scheduleCloudSync() {
        if (!this.cloud || !this.cloudConnected || this.cloudApplying) return;
        clearTimeout(this.cloudDebounce);
        this.cloudDebounce = setTimeout(() => this.cloudSyncNow(), 2000);
    }

    cloudSyncNow(full = false) {
        if (!this.cloud || !this.cloudConnected) return Promise.resolve({ ok: false });
        if (this.cloudSyncing) {
            this.cloudPending = true;
            return this.cloudSyncPromise;
        }
        clearTimeout(this.cloudDebounce);
        this.cloudSyncing = true;
        this.updateSyncDot('syncing');
        this.cloudSyncPromise = (async () => {
            try {
                const snapshot = JSON.parse(JSON.stringify(this.cloudSnapshot()));
                const res = await this.cloud.sync(snapshot, { full });
                if (!res.ok) throw new Error(res.message);
                if (res.changes.length) this.cloudApplyChanges(res.changes);
                this.cloudLastError = null;
                this.updateSyncDot('synced');
                return res;
            } catch (err) {
                this.cloudLastError = err.message;
                this.updateSyncDot('error');
                if (this.syncDot) this.syncDot.title = `동기화 실패: ${err.message}`;
                return { ok: false, message: err.message };
            } finally {
                this.cloudSyncing = false;
                if (this.cloudPending) {
                    this.cloudPending = false;
                    setTimeout(() => this.cloudSyncNow(), 0);
                }
            }
        })();
        return this.cloudSyncPromise;
    }

    // 노션에서 온 변경을 반영하고 저장(이때는 다시 동기화를 걸지 않음)
    cloudApplyChanges(changes) {
        const data = this.cloudSnapshot();
        changes.forEach(c => TodoCloudApply.applyChange(data, c));
        this.todos = data.todos;
        this.tags = data.tags;
        this.habits = data.habits;
        this.diary = data.diary;
        this.tbBlocked = data.tbBlocked;
        this.pfCatOverrides = data.pfCatOverrides;
        this.cloudPersistAll();
        this.cloudRerender();
    }

    cloudPersistAll() {
        this.cloudApplying = true;
        try {
            this.saveToLocalStorage();
            this.saveTags();
            this.saveHabits();
            this.saveDiary();
            this.tbSaveBlocked();
            this.pfSaveOverrides();
        } finally {
            this.cloudApplying = false;
        }
    }

    cloudRerender() {
        this.renderAddTagSelector();
        this.render();
        this.renderDiary();
        this.switchView(this.currentView);
    }

    initNotionSettings() {
        this.notionModal = document.getElementById('notionSettingsModal');
        if (!this.notionModal) return;
        const $ = (id) => document.getElementById(id);
        $('notionCloseBtn').addEventListener('click', () => this.notionModal.classList.remove('active'));
        $('notionConnectBtn').addEventListener('click', () => this.connectNotion());
        $('notionDisconnectBtn').addEventListener('click', () => this.disconnectNotion());
        $('notionImportBtn').addEventListener('click', () => this.importJsonData());
    }

    showNotionStatus(msg, type = 'info') {
        const row = document.getElementById('notionStatusRow');
        const text = document.getElementById('notionStatusText');
        row.style.display = 'flex';
        text.textContent = msg;
        text.className = `sync-status-text ${type}`;
    }

    async openNotionSettings() {
        const st = await this.cloud.status();
        const tokenInput = document.getElementById('notionTokenInput');
        tokenInput.value = '';
        tokenInput.placeholder = st.hasToken ? '저장된 토큰 사용 중 (바꿀 때만 입력)' : 'ntn_...';
        document.getElementById('notionPageInput').value = st.pageId ? `https://www.notion.so/${st.pageId.replace(/-/g, '')}` : '';
        document.getElementById('notionDisconnectBtn').style.display = st.connected ? '' : 'none';
        document.getElementById('notionStatusRow').style.display = 'none';
        if (st.connected) {
            const err = this.cloudLastError ? ` · 마지막 동기화 실패: ${this.cloudLastError}` : '';
            this.showNotionStatus(`‘${st.pageTitle || '노션 페이지'}’에 연결됨${err}`, err ? 'error' : 'success');
        }
        this.notionModal.classList.add('active');
    }

    async connectNotion() {
        const token = document.getElementById('notionTokenInput').value.trim();
        const pageInput = document.getElementById('notionPageInput').value.trim();
        this.showNotionStatus('노션에 연결하는 중…');
        const res = await this.cloud.connect({ token, pageInput });
        if (!res.ok) return this.showNotionStatus(res.message, 'error');
        this.cloudConnected = true;
        document.getElementById('notionDisconnectBtn').style.display = '';
        this.showNotionStatus(`‘${res.title || '노션 페이지'}’에 연결했어요. 동기화하는 중…`);
        const sync = await this.cloudSyncNow(true);
        if (sync && sync.ok) {
            const s = sync.stats;
            this.showNotionStatus(`동기화 완료 · 올림 ${s.created + s.updated}개 · 받음 ${s.pulled}개`, 'success');
        } else {
            this.showNotionStatus(`동기화 실패: ${(sync && sync.message) || '알 수 없는 오류'}`, 'error');
        }
    }

    async disconnectNotion() {
        if (!confirm('노션 연결을 해제할까요? 앱 데이터는 이 기기에 그대로 남고, 노션 페이지도 지우지 않아요.')) return;
        await this.cloud.disconnect();
        this.cloudConnected = false;
        clearTimeout(this.cloudDebounce);
        this.updateSyncDot();
        this.notionModal.classList.remove('active');
    }

    // Gist 백업 JSON 등을 가져와 지금 데이터에 합친다(같은 날짜·같은 ID는 건너뜀)
    async importJsonData() {
        const res = await this.cloud.importJson();
        if (!res.ok) {
            if (!res.canceled) this.showNotionStatus(res.message, 'error');
            return;
        }
        const src = res.data && res.data.todos ? res.data : { todos: res.data };
        const count = { todo: 0, diary: 0, habit: 0, tag: 0 };
        const mergeDated = (target, source, key, prepend) => {
            for (const date of Object.keys(source || {})) {
                if (!Array.isArray(source[date])) continue;
                if (!target[date]) target[date] = [];
                const ids = new Set(target[date].map(x => x.id));
                for (const item of source[date]) {
                    if (ids.has(item.id)) continue;
                    if (prepend) target[date].unshift(item); else target[date].push(item);
                    count[key] += 1;
                }
            }
        };
        mergeDated(this.todos, src.todos, 'todo', false);
        mergeDated(this.diary, src.diary, 'diary', true);
        for (const h of src.habits || []) {
            if (!this.habits.some(x => x.id === h.id)) { this.habits.push(h); count.habit += 1; }
        }
        for (const t of src.tags || []) {
            if (!this.tags.some(x => x.id === t.id)) { this.tags.push(t); count.tag += 1; }
        }
        if (Array.isArray(src.tbBlocked) && !this.tbBlocked.length) this.tbBlocked = src.tbBlocked;
        this.cloudPersistAll();
        this.cloudRerender();
        this.showNotionStatus(`가져왔어요 · 할일 ${count.todo}개 · 생각 ${count.diary}개 · 습관 ${count.habit}개 · 태그 ${count.tag}개`, 'success');
        if (this.cloudConnected) {
            const sync = await this.cloudSyncNow();
            if (sync && sync.ok) this.showNotionStatus(`가져온 데이터를 노션에 올렸어요 · ${sync.stats.created + sync.stats.updated}개`, 'success');
            else this.showNotionStatus(`노션에 올리지 못했어요: ${(sync && sync.message) || ''}`, 'error');
        }
    }

    // ── Gist 동기화 ──────────────────────────────────

    updateSyncDot(state) {
        const dot = this.syncDot;
        if (!dot) return;
        dot.className = 'sync-dot';
        const label = document.getElementById('syncLabel');
        const connected = this.cloud ? this.cloudConnected : this.gistToken;
        if (label) {
            label.textContent = connected && state === 'error' ? '동기화 실패' : '';
            label.title = this.cloudLastError || '';
        }
        if (this.settingsBtn) {
            const target = this.cloud ? '노션' : 'Gist';
            const status = !connected ? '연결 안 됨'
                : state === 'syncing' ? '동기화 중'
                : state === 'error' ? `동기화 실패${this.cloudLastError ? `: ${this.cloudLastError}` : ''}`
                : state === 'synced' ? `마지막 동기화 ${new Date().toTimeString().slice(0, 5)}`
                : '연결됨';
            this.settingsBtn.title = `${target} 동기화 설정 · ${status}`;
        }
        if (!connected) return;
        if (state) dot.classList.add(state);
    }

    showSyncStatus(msg, type = 'info') {
        this.syncStatusRow.style.display = 'flex';
        this.syncStatusText.textContent = msg;
        this.syncStatusText.className = `sync-status-text ${type}`;
    }

    async syncFromGist() {
        if (this.cloud) return this.cloudSyncNow(true);
        if (!this.gistToken || !this.gistId) return;
        this.updateSyncDot('syncing');
        try {
            const res = await fetch(`https://api.github.com/gists/${this.gistId}`, {
                headers: {
                    'Authorization': `Bearer ${this.gistToken}`,
                    'Accept': 'application/vnd.github+json'
                }
            });
            if (!res.ok) throw new Error(`${res.status}`);
            const data = await res.json();
            const content = data.files['todo-tracker.json']?.content;
            if (content) {
                const parsed = JSON.parse(content);
                if (parsed.todos) {
                    // Merge: Gist에만 있는 항목(외부 추가)을 로컬에 반영
                    for (const date in parsed.todos) {
                        if (!this.todos[date]) {
                            this.todos[date] = parsed.todos[date];
                        } else {
                            const localIds = new Set(this.todos[date].map(t => t.id));
                            for (const todo of parsed.todos[date]) {
                                if (!localIds.has(todo.id)) this.todos[date].push(todo);
                            }
                        }
                    }
                    this.tags = parsed.tags || this.tags;
                    this.habits = parsed.habits || this.habits;
                    if (parsed.diary) {
                        for (const date in parsed.diary) {
                            if (!this.diary[date]) {
                                this.diary[date] = parsed.diary[date];
                            } else {
                                const localIds = new Set(this.diary[date].map(e => e.id));
                                for (const entry of parsed.diary[date]) {
                                    if (!localIds.has(entry.id)) this.diary[date].unshift(entry);
                                }
                            }
                        }
                    }
                } else {
                    this.todos = parsed;
                }
                this.saveTags();
                this.saveHabits();
                this.saveDiary();
                this.saveToLocalStorage();
                this.renderAddTagSelector();
                this.render();
                if (this.currentView === 'calendar') this.renderCalendar();
            }
            this.updateSyncDot('synced');
        } catch (err) {
            this.updateSyncDot('error');
        }
    }

    startSyncInterval() {
        if (this.cloud) return;
        clearInterval(this.syncIntervalTimer);
        if (!this.gistToken) return;
        this.syncIntervalTimer = setInterval(async () => {
            await this.syncFromGist();
            await this.syncToGist();
        }, this.SYNC_INTERVAL_MS);
    }

    async syncToGist() {
        if (this.cloud) return this.scheduleCloudSync();
        if (!this.gistToken) return;
        this.updateSyncDot('syncing');
        try {
            const content = JSON.stringify({ todos: this.todos, tags: this.tags, habits: this.habits, diary: this.diary }, null, 2);
            if (!this.gistId) {
                const res = await fetch('https://api.github.com/gists', {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${this.gistToken}`,
                        'Accept': 'application/vnd.github+json',
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        description: 'Mad Mode Todo Tracker',
                        public: false,
                        files: { 'todo-tracker.json': { content } }
                    })
                });
                if (!res.ok) throw new Error(`${res.status}`);
                const data = await res.json();
                this.gistId = data.id;
                localStorage.setItem('gist_id', this.gistId);
            } else {
                const res = await fetch(`https://api.github.com/gists/${this.gistId}`, {
                    method: 'PATCH',
                    headers: {
                        'Authorization': `Bearer ${this.gistToken}`,
                        'Accept': 'application/vnd.github+json',
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        files: { 'todo-tracker.json': { content } }
                    })
                });
                if (!res.ok) throw new Error(`${res.status}`);
            }
            this.updateSyncDot('synced');
        } catch (err) {
            this.updateSyncDot('error');
        }
    }

    // 페이지 닫힘/백그라운드 전환 시 keepalive fetch로 데이터 손실 방지
    syncToGistKeepAlive() {
        if (this.cloud) return;
        if (!this.gistToken || !this.gistId) return;
        const content = JSON.stringify({ todos: this.todos, tags: this.tags, habits: this.habits, diary: this.diary }, null, 2);
        try {
            fetch(`https://api.github.com/gists/${this.gistId}`, {
                method: 'PATCH',
                keepalive: true,
                headers: {
                    'Authorization': `Bearer ${this.gistToken}`,
                    'Accept': 'application/vnd.github+json',
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    files: { 'todo-tracker.json': { content } }
                })
            });
        } catch {}
    }

    resumeTodo(id) {
        const todos = this.getCurrentDateTodos();
        const todo = todos.find(t => t.id === id);
        if (!todo) return;

        if (todo.holdHistory.length > 0) {
            const lastHold = todo.holdHistory[todo.holdHistory.length - 1];
            lastHold.duration = Date.now() - lastHold.holdStartTime;
        }

        todo.onHold = false;
        todo.running = true;
        todo.startTime = Date.now();
        this.runningTodoId = id;
        this.runningTimers.set(id, setInterval(() => this.updateTimer(id), 1000));

        this.saveToLocalStorage();
        this.updatePageTitle();
        this.render();
    }

    finishTodo(id) {
        this.stopTask(id);

        const todos = this.getCurrentDateTodos();
        const todo = todos.find(t => t.id === id);
        if (!todo) return;

        if (todo.onHold && todo.holdHistory.length > 0) {
            const lastHold = todo.holdHistory[todo.holdHistory.length - 1];
            if (lastHold.duration === 0) {
                lastHold.duration = Date.now() - lastHold.holdStartTime;
            }
        }

        todo.completed = true;
        todo.onHold = false;
        this.notifiedTasks.delete(id);
        this.saveToLocalStorage();
        this.updatePageTitle();
        this.render();
    }

    stopTimer(id) {
        clearInterval(this.runningTimers.get(id));
        this.runningTimers.delete(id);
        if (this.runningTodoId === id) {
            this.runningTodoId = this.runningTimers.size > 0
                ? [...this.runningTimers.keys()].at(-1)
                : null;
        }
    }

    updateTimer(id) {
        const timerElement = document.querySelector(`[data-timer-id="${id}"]`);
        if (!timerElement) return;

        const todos = this.getCurrentDateTodos();
        const todo = todos.find(t => t.id === id);
        if (!todo) return;

        const elapsed = todo.elapsedTime + (Date.now() - todo.startTime);
        timerElement.textContent = this.formatTime(elapsed);

        // Also update hero timer
        if (this.heroTimer && this.runningTodoId === id) {
            this.heroTimer.textContent = this.formatTimerDisplay(elapsed);
            this.updateHeroCountdown(todo, elapsed);
        }

        this.checkOverdueNotification(todo);
    }

    // 예상 시간이 있으면 남은 시간·진행바, 넘기면 초과 시간을 보여준다
    updateHeroCountdown(todo, elapsed) {
        if (!this.heroCountdown) return;
        const total = (todo.estimatedMinutes || 0) * 60000;
        if (!total) { this.heroCountdown.style.display = 'none'; return; }
        this.heroCountdown.style.display = '';
        const remain = total - elapsed;
        const over = remain < 0;
        this.heroCountdown.classList.toggle('over', over);
        this.heroCdFill.style.width = `${Math.min(100, Math.max(0, elapsed / total * 100))}%`;
        const fmt = (ms) => {
            const sec = Math.floor(Math.abs(ms) / 1000);
            const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), r = sec % 60;
            const pad = (n) => String(n).padStart(2, '0');
            return h ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
        };
        this.heroCdLabel.textContent = over
            ? `예상 ${this.tbMinToStr(todo.estimatedMinutes)} · ${fmt(remain)} 초과`
            : `예상 ${this.tbMinToStr(todo.estimatedMinutes)} · ${fmt(remain)} 남음`;
    }

    formatTimerDisplay(ms) {
        const totalSec = Math.floor(ms / 1000);
        const h = Math.floor(totalSec / 3600);
        const m = Math.floor((totalSec % 3600) / 60);
        const s = totalSec % 60;
        const pad = n => String(n).padStart(2, '0');
        return `${pad(h)}:${pad(m)}:${pad(s)}`;
    }

    formatTime(ms) {
        const seconds = Math.floor(ms / 1000);
        const minutes = Math.floor(seconds / 60);
        const hours = Math.floor(minutes / 60);

        if (hours > 0) {
            return `${hours}h ${minutes % 60}m ${seconds % 60}s`;
        } else if (minutes > 0) {
            return `${minutes}m ${seconds % 60}s`;
        } else {
            return `${seconds}s`;
        }
    }

    calculateStats() {
        const todos = this.getCurrentDateTodos();
        const total = todos.length;
        const completed = todos.filter(t => t.completed).length;
        const completionRate = total > 0 ? Math.round((completed / total) * 100) : 0;

        const totalTime = todos.reduce((sum, todo) => {
            let time = todo.elapsedTime;
            if (todo.running && todo.startTime) {
                time += Date.now() - todo.startTime;
            }
            const holdTime = (todo.holdHistory || []).reduce((holdSum, hold) => {
                return holdSum + (hold.duration || 0);
            }, 0);
            return sum + time + holdTime;
        }, 0);

        return {
            completionRate,
            totalTime,
            completed,
            total
        };
    }

    calculateFocusScore() {
        const todos = this.getCurrentDateTodos();
        const total = todos.length;

        if (total === 0) {
            return {
                score: 0,
                breakdown: {
                    completion: 0,
                    efficiency: 0,
                    flow: 0,
                    restart: 0
                },
                message: '아직 태스크가 없습니다'
            };
        }

        const completed = todos.filter(t => t.completed).length;
        const completionRate = completed / total;

        let totalFocusSeconds = 0;
        let totalHoldSeconds = 0;
        let totalHoldCount = 0;
        let allRestartDelays = [];

        todos.forEach(todo => {
            let focusTime = todo.elapsedTime;
            if (todo.running && todo.startTime) {
                focusTime += Date.now() - todo.startTime;
            }
            totalFocusSeconds += focusTime / 1000;

            const holdHistory = todo.holdHistory || [];
            totalHoldCount += holdHistory.length;

            holdHistory.forEach(hold => {
                let holdDuration = hold.duration || 0;
                if (todo.onHold && holdHistory.indexOf(hold) === holdHistory.length - 1) {
                    holdDuration = Date.now() - hold.holdStartTime;
                }
                totalHoldSeconds += holdDuration / 1000;
                allRestartDelays.push(holdDuration / 1000);
            });
        });

        const focusRatio = (totalFocusSeconds + totalHoldSeconds) > 0
            ? totalFocusSeconds / (totalFocusSeconds + totalHoldSeconds)
            : 0;

        const avgHoldPerTask = totalHoldCount / total;

        const avgRestartMinutes = allRestartDelays.length > 0
            ? (allRestartDelays.reduce((sum, d) => sum + d, 0) / allRestartDelays.length) / 60
            : 0;

        const completionScore = Math.round(completionRate * 40);
        const focusEfficiencyScore = Math.round(focusRatio * 30);
        const flowScore = Math.round(Math.max(0, 20 - avgHoldPerTask * 5));
        const restartScore = Math.round(Math.max(0, 10 - avgRestartMinutes / 3));

        const totalScore = Math.min(100, Math.max(0,
            completionScore + focusEfficiencyScore + flowScore + restartScore
        ));

        let message = '';
        const holdRatio = (totalFocusSeconds + totalHoldSeconds) > 0
            ? totalHoldSeconds / (totalFocusSeconds + totalHoldSeconds)
            : 0;

        if (completionRate < 0.5) {
            message = '태스크를 더 완료해보세요';
        } else if (holdRatio > 0.3 || totalHoldCount > total * 2) {
            message = 'Hold가 자주 발생하네요';
        } else if (avgRestartMinutes > 15) {
            message = 'Hold 후 복귀가 느려요';
        } else {
            if (totalScore >= 80) {
                message = '집중 상태 매우 좋음';
            } else if (totalScore >= 60) {
                message = '좋은 흐름이에요!';
            } else if (totalScore >= 40) {
                message = '조금 더 집중해봐요';
            } else {
                message = '집중이 많이 흐트러졌어요';
            }
        }

        return {
            score: totalScore,
            breakdown: {
                completion: completionScore,
                efficiency: focusEfficiencyScore,
                flow: flowScore,
                restart: restartScore
            },
            message: message
        };
    }

    updateStats() {
        const todos = this.getCurrentDateTodos();

        const runningTodo = todos.find(t => t.running);
        const onHoldTodo = todos.find(t => t.onHold);
        const activeTodo = runningTodo || onHoldTodo;

        this.statusItem.classList.remove('active', 'on-hold');

        if (activeTodo) {
            if (activeTodo.running) {
                this.statusItem.classList.add('active');
                this.statusValue.textContent = this.truncate(activeTodo.text, 25);
                this.statusSubtext.textContent = 'FOCUS';
            } else if (activeTodo.onHold) {
                this.statusItem.classList.add('on-hold');
                const taskName = this.truncate(activeTodo.text, 25);

                const lastHold = activeTodo.holdHistory[activeTodo.holdHistory.length - 1];
                const holdDuration = Date.now() - lastHold.holdStartTime;
                const holdTimeText = this.formatTime(holdDuration);

                this.statusValue.textContent = taskName;
                this.statusSubtext.textContent = `HOLD (${lastHold.reason}, ${holdTimeText})`;
            }
        } else {
            const completedToday = todos.filter(t => t.completed).length;
            if (completedToday > 0 && todos.length === completedToday) {
                this.statusValue.textContent = '모든 작업 완료';
                this.statusSubtext.textContent = 'COMPLETED';
            } else {
                this.statusValue.textContent = '대기 중';
                this.statusSubtext.textContent = 'IDLE';
            }
        }

        if (!this.focusTime) { this.updateHero(); return; } // 상단 요약 영역 제거됨

        let totalFocusTime = 0;
        let totalHoldTime = 0;

        todos.forEach(todo => {
            let focusTime = todo.elapsedTime;
            if (todo.running && todo.startTime) {
                focusTime += Date.now() - todo.startTime;
            }
            totalFocusTime += focusTime;

            const holdTime = (todo.holdHistory || []).reduce((sum, hold) => {
                let duration = hold.duration || 0;
                if (todo.onHold && todo.holdHistory.indexOf(hold) === todo.holdHistory.length - 1) {
                    duration = Date.now() - hold.holdStartTime;
                }
                return sum + duration;
            }, 0);
            totalHoldTime += holdTime;
        });

        this.focusTime.textContent = this.formatTime(totalFocusTime);

        const totalWorkTime = totalFocusTime + totalHoldTime;
        const holdRatioValue = totalWorkTime > 0 ? Math.round((totalHoldTime / totalWorkTime) * 100) : 0;
        this.holdRatio.textContent = `${holdRatioValue}%`;

        const stats = this.calculateStats();
        this.progressValue.textContent = `${stats.completionRate}%`;

        const focusScore = this.calculateFocusScore();
        this.focusScoreValue.textContent = focusScore.score;
        this.focusScoreMessage.textContent = focusScore.message;
        this.completionBreakdown.textContent = `${focusScore.breakdown.completion}/40`;
        this.efficiencyBreakdown.textContent = `${focusScore.breakdown.efficiency}/30`;
        this.flowBreakdown.textContent = `${focusScore.breakdown.flow}/20`;
        this.restartBreakdown.textContent = `${focusScore.breakdown.restart}/10`;

        this.updateHero();
    }

    // ── 집중 화면(전체화면 타이머) ─────────────────────────────────────────
    initFocusScreen() {
        this.fsEl = document.getElementById('focusScreen');
        if (!this.fsEl) return;
        this.fsInterval = null;
        document.getElementById('heroFullBtn')?.addEventListener('click', () => this.openFocusScreen());
        document.getElementById('fsCloseBtn').addEventListener('click', () => this.closeFocusScreen());
        // 홀드·완료는 사유 입력 등 다른 창이 뜰 수 있어 집중 화면을 먼저 닫는다
        document.getElementById('fsHoldBtn').addEventListener('click', () => {
            const id = this.runningTodoId;
            this.closeFocusScreen();
            if (id !== null) this.holdTodo(id);
        });
        document.getElementById('fsFinishBtn').addEventListener('click', () => {
            const t = this.fsCurrent();
            this.closeFocusScreen();
            if (t) this.finishTodo(t.id);
        });
        document.getElementById('fsResumeBtn').addEventListener('click', () => {
            const t = this.fsCurrent();
            if (t && t.onHold) this.resumeTodo(t.id);
            this.renderFocusScreen();
        });
        document.addEventListener('keydown', (e) => {
            if (e.target.matches?.('input,textarea,select,[contenteditable]')) return;
            if (e.metaKey || e.ctrlKey || e.altKey) return;
            if (e.key === 'Escape' && this.fsOpen) { e.preventDefault(); this.closeFocusScreen(); }
            else if ((e.key === 'f' || e.key === 'F') && !document.querySelector('.modal.active')) this.toggleFocusScreen();
        });
        // 브라우저·앱 전체화면을 Esc 등으로 빠져나오면 집중 화면도 닫는다
        document.addEventListener('fullscreenchange', () => {
            if (!document.fullscreenElement && this.fsOpen && this.fsUsedNative) this.closeFocusScreen();
        });
    }

    fsCurrent() {
        const todos = this.getCurrentDateTodos();
        const running = todos.filter(t => t.running);
        return running.find(t => t.id === this.runningTodoId) || running[0] || todos.find(t => t.onHold) || null;
    }

    toggleFocusScreen() { this.fsOpen ? this.closeFocusScreen() : this.openFocusScreen(); }

    openFocusScreen() {
        if (!this.fsEl || this.fsOpen) return;
        this.fsOpen = true;
        this.fsUsedNative = false;
        this.fsEl.classList.add('active');
        this.fsEl.setAttribute('aria-hidden', 'false');
        this.renderFocusScreen();
        clearInterval(this.fsInterval);
        this.fsInterval = setInterval(() => this.renderFocusScreen(), 1000);
        const el = document.documentElement;
        if (el.requestFullscreen && !document.fullscreenElement) {
            el.requestFullscreen().then(() => { this.fsUsedNative = true; }).catch(() => {});
        }
    }

    closeFocusScreen() {
        if (!this.fsOpen) return;
        this.fsOpen = false;
        clearInterval(this.fsInterval);
        this.fsInterval = null;
        this.fsEl.classList.remove('active');
        this.fsEl.setAttribute('aria-hidden', 'true');
        if (document.fullscreenElement && this.fsUsedNative) document.exitFullscreen().catch(() => {});
        this.fsUsedNative = false;
    }

    renderFocusScreen() {
        if (!this.fsOpen) return;
        const $ = (id) => document.getElementById(id);
        const t = this.fsCurrent();
        const pad = (n) => String(n).padStart(2, '0');
        const fmt = (ms) => {
            const sec = Math.floor(Math.abs(ms) / 1000);
            const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), r = sec % 60;
            return h ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
        };
        const state = !t ? 'idle' : t.running ? 'run' : 'hold';
        this.fsEl.dataset.state = state;
        $('fsHoldBtn').style.display = state === 'run' ? '' : 'none';
        $('fsResumeBtn').style.display = state === 'hold' ? '' : 'none';
        $('fsFinishBtn').style.display = state === 'idle' ? 'none' : '';
        if (!t) {
            $('fsBadge').textContent = '대기';
            $('fsTimer').textContent = '00:00';
            $('fsTask').textContent = '진행 중인 할일이 없어요';
            $('fsSub').textContent = '할일을 시작하면 여기에 타이머가 떠요';
            $('fsLiquid').style.height = '100%';
            $('fsBar').style.width = '0%';
            this.fsEl.classList.remove('over');
            return;
        }
        const elapsed = t.elapsedTime + (t.running && t.startTime ? Date.now() - t.startTime : 0);
        const total = (t.estimatedMinutes || 0) * 60000;
        const over = total > 0 && elapsed > total;
        this.fsEl.classList.toggle('over', over);
        $('fsTask').textContent = t.text;
        if (total) {
            const remain = total - elapsed;
            $('fsTimer').textContent = (over ? '+' : '') + fmt(remain);
            $('fsSub').textContent = over
                ? `예상 ${this.tbMinToStr(t.estimatedMinutes)}보다 길어지고 있어요`
                : `예상 ${this.tbMinToStr(t.estimatedMinutes)} · ${fmt(elapsed)} 지남`;
            const ratio = Math.min(1, Math.max(0, elapsed / total));
            $('fsLiquid').style.height = `${(1 - ratio) * 100}%`;
            $('fsBar').style.width = `${ratio * 100}%`;
        } else {
            $('fsTimer').textContent = fmt(elapsed);
            $('fsSub').textContent = '예상 시간 없이 진행 중';
            $('fsLiquid').style.height = '100%';
            $('fsBar').style.width = '0%';
        }
        $('fsBadge').textContent = state === 'hold' ? '홀드 중' : over ? '시간 초과' : '집중 중';
    }

    updateHero() {
        if (this.fsOpen) this.renderFocusScreen();
        if (!this.heroIdle) return;

        const todos = this.getCurrentDateTodos();
        const runningTodos = todos.filter(t => t.running);
        const onHoldTodo = todos.find(t => t.onHold);

        this.heroIdle.style.display = 'none';
        this.heroActive.style.display = 'none';
        this.heroHoldState.style.display = 'none';
        if (this.heroSection) {
            this.heroSection.classList.toggle('idle', runningTodos.length === 0 && !onHoldTodo);
            this.heroSection.classList.toggle('state-hold', runningTodos.length === 0 && !!onHoldTodo);
        }

        if (runningTodos.length > 0) {
            this.heroActive.style.display = 'flex';
            const primary = runningTodos.find(t => t.id === this.runningTodoId) || runningTodos[0];
            this.heroTaskName.textContent = runningTodos.length > 1
                ? `${primary.text} 외 ${runningTodos.length - 1}개`
                : primary.text;
            const elapsed = primary.elapsedTime + (Date.now() - primary.startTime);
            this.heroTimer.textContent = this.formatTimerDisplay(elapsed);
            this.updateHeroCountdown(primary, elapsed);
        } else if (onHoldTodo) {
            this.heroHoldState.style.display = 'flex';
            this.heroHoldTaskName.textContent = onHoldTodo.text;
            const lastHold = onHoldTodo.holdHistory[onHoldTodo.holdHistory.length - 1];
            this.heroHoldReason.textContent = lastHold ? lastHold.reason : '-';
        } else {
            this.heroIdle.style.display = 'flex';
        }
    }

    renderBacklog() {
        if (!this.backlogList) return;

        const today = this.formatDate(new Date());
        const allDates = Object.keys(this.todos)
            .filter(date => date < today)
            .sort((a, b) => b.localeCompare(a));

        const backlogItems = [];
        allDates.forEach(date => {
            (this.todos[date] || [])
                .filter(t => !t.completed)
                .forEach(t => backlogItems.push({ id: t.id, text: t.text, date }));
        });

        // 모바일 배지 업데이트
        const badge = document.getElementById('backlogMobileBadge');
        if (badge) {
            badge.textContent = backlogItems.length;
            badge.classList.toggle('visible', backlogItems.length > 0);
        }

        if (backlogItems.length === 0) {
            this.backlogList.innerHTML = '<div class="backlog-empty">밀린 할일이 없어요</div>';
            return;
        }

        this.backlogList.innerHTML = backlogItems.map(item => {
            const [, month, day] = item.date.split('-').map(Number);
            const dateLabel = `${month}월 ${day}일`;
            return `
                <div class="backlog-item" data-date="${item.date}" data-todo-id="${item.id}" draggable="true" style="cursor:pointer;">
                    <div class="backlog-item-date">${dateLabel}</div>
                    <div class="backlog-item-text">${item.text}</div>
                </div>
            `;
        }).join('');

        this.backlogList.onclick = (e) => {
            const el = e.target.closest('.backlog-item');
            if (!el) return;
            this.currentDate = el.dataset.date;
            this.setDateInput();
            this.render();
        };
        this.backlogList.ondragstart = (e) => {
            const el = e.target.closest('.backlog-item');
            if (!el) return;
            e.dataTransfer.setData('text/plain', JSON.stringify({
                todoId: Number(el.dataset.todoId),
                fromDate: el.dataset.date
            }));
            el.classList.add('dragging');
        };
        this.backlogList.ondragend = (e) => {
            const el = e.target.closest('.backlog-item');
            if (el) el.classList.remove('dragging');
        };
    }

    renderTodoItem(todo) {
        const div = document.createElement('div');
        div.className = `todo-item ${todo.completed ? 'completed' : ''} ${todo.running ? 'running' : ''} ${todo.onHold ? 'on-hold' : ''} ${this.tbPlacingId === todo.id ? 'placing' : ''}`;
        div.dataset.id = todo.id;
        if (!todo.completed) {
            // 타임라인으로 끌어서 배치
            div.draggable = true;
            div.addEventListener('dragstart', (e) => {
                if (e.target.closest('input,textarea,button')) return;
                this.tbDragId = todo.id;
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', String(todo.id));
                setTimeout(() => div.classList.add('dragging'), 0);
            });
            div.addEventListener('dragend', () => div.classList.remove('dragging'));
        }
        if (!todo.completed && !todo.running && !todo.onHold && todo.tags && todo.tags.length > 0) {
            const firstTag = this.tags.find(t => t.id === todo.tags[0]);
            if (firstTag) div.style.borderLeftColor = firstTag.color;
        }

        const header = document.createElement('div');
        header.className = 'todo-header';

        const textWrapper = document.createElement('div');
        textWrapper.style.display = 'flex';
        textWrapper.style.alignItems = 'center';
        textWrapper.style.flex = '1';

        const text = document.createElement('div');
        text.className = 'todo-text';
        text.textContent = todo.text;
        textWrapper.appendChild(text);

        const carried = this.carryDays(todo, this.currentDate);
        if (carried > 0) {
            const cb = document.createElement('span');
            cb.className = 'carry-badge' + (carried >= 3 ? ' long' : '');
            cb.textContent = `밀림 ${carried}일`;
            cb.title = `${todo.firstDate.slice(5).replace('-', '/')}에 만든 할일`;
            textWrapper.appendChild(cb);
        }

        if (todo.onHold) {
            const holdStatus = document.createElement('span');
            holdStatus.className = 'hold-status';
            holdStatus.textContent = '홀드 중';
            textWrapper.appendChild(holdStatus);
        }

        const editBtn = document.createElement('button');
        editBtn.className = 'edit-btn';
        editBtn.textContent = '수정';
        editBtn.onclick = () => this.openEditModal(todo.id);

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'delete-btn';
        deleteBtn.textContent = '삭제';
        deleteBtn.onclick = () => this.deleteTodo(todo.id);

        header.appendChild(textWrapper);
        if (!todo.completed) {
            const estBadge = document.createElement('span');
            estBadge.className = 'tb-schedule-badge est' + (todo.estimatedMinutes ? '' : ' unscheduled');
            estBadge.textContent = todo.estimatedMinutes ? this.tbMinToStr(todo.estimatedMinutes) : '예상 시간';
            estBadge.title = '예상 시간 바꾸기';
            estBadge.onclick = e => { e.stopPropagation(); this.tbShowEstPicker(estBadge, todo.id); };
            header.appendChild(estBadge);

            const tbBadge = document.createElement('span');
            tbBadge.className = 'tb-schedule-badge' + (todo.scheduledAt ? '' : ' unscheduled') + (this.tbPlacingId === todo.id ? ' active' : '');
            tbBadge.textContent = todo.scheduledAt ? todo.scheduledAt : '배치';
            tbBadge.title = todo.scheduledAt ? '타임라인에서 다시 배치' : '타임라인에 배치 (끌어다 놓아도 돼요)';
            tbBadge.onclick = e => { e.stopPropagation(); this.tbStartPlacingFromDaily(todo.id); };
            header.appendChild(tbBadge);
        }
        header.appendChild(editBtn);
        header.appendChild(deleteBtn);

        const controls = document.createElement('div');
        controls.className = 'todo-controls';

        if (!todo.completed) {
            if (todo.onHold) {
                const resumeBtn = document.createElement('button');
                resumeBtn.className = 'resume-btn';
                resumeBtn.textContent = '재개';
                resumeBtn.disabled = false;
                resumeBtn.onclick = () => this.resumeTodo(todo.id);
                controls.appendChild(resumeBtn);
            } else if (!todo.running) {
                const startBtn = document.createElement('button');
                startBtn.className = 'start-btn';
                startBtn.textContent = '시작';
                startBtn.disabled = false;
                startBtn.onclick = () => this.startTodo(todo.id);
                controls.appendChild(startBtn);
            } else {
                const timer = document.createElement('div');
                timer.className = 'timer-display';
                timer.setAttribute('data-timer-id', todo.id);
                const elapsed = todo.elapsedTime + (Date.now() - todo.startTime);
                timer.textContent = this.formatTime(elapsed);
                controls.appendChild(timer);

                const holdBtn = document.createElement('button');
                holdBtn.className = 'hold-btn';
                holdBtn.textContent = '홀드';
                holdBtn.onclick = () => this.holdTodo(todo.id);
                controls.appendChild(holdBtn);
            }

            const finishBtn = document.createElement('button');
            finishBtn.className = 'finish-btn';
            finishBtn.textContent = '완료';
            finishBtn.disabled = (!todo.running && !todo.onHold);
            finishBtn.onclick = () => this.finishTodo(todo.id);
            controls.appendChild(finishBtn);
        } else {
            const elapsed = document.createElement('div');
            elapsed.className = 'elapsed-time';
            elapsed.textContent = `완료 — ${this.formatTime(todo.elapsedTime)}`;
            controls.appendChild(elapsed);
        }

        div.appendChild(header);
        div.appendChild(controls);

        if (todo.running || todo.onHold || todo.completed) {
            div.appendChild(this.renderTaskStats(todo));
        }

        if (todo.holdHistory && todo.holdHistory.length > 0) {
            div.appendChild(this.renderHoldHistory(todo));
        }

        div.appendChild(this.renderTodoMemo(todo));

        return div;
    }

    renderTaskStats(todo) {
        const statsDiv = document.createElement('div');
        statsDiv.className = 'task-stats';

        let focusTime = todo.elapsedTime;
        if (todo.running && todo.startTime) {
            focusTime += Date.now() - todo.startTime;
        }

        const totalHoldTime = (todo.holdHistory || []).reduce((sum, hold) => {
            let duration = hold.duration || 0;
            if (todo.onHold && todo.holdHistory.indexOf(hold) === todo.holdHistory.length - 1) {
                duration = Date.now() - hold.holdStartTime;
            }
            return sum + duration;
        }, 0);

        const holdCount = (todo.holdHistory || []).length;

        const focusTimeItem = document.createElement('div');
        focusTimeItem.className = 'task-stat-item';
        focusTimeItem.innerHTML = `
            <div class="task-stat-label">집중 시간</div>
            <div class="task-stat-value">${this.formatTime(focusTime)}</div>
        `;

        const holdTimeItem = document.createElement('div');
        holdTimeItem.className = 'task-stat-item';
        holdTimeItem.innerHTML = `
            <div class="task-stat-label">홀드 시간</div>
            <div class="task-stat-value">${this.formatTime(totalHoldTime)}</div>
        `;

        const holdCountItem = document.createElement('div');
        holdCountItem.className = 'task-stat-item';
        holdCountItem.innerHTML = `
            <div class="task-stat-label">홀드 횟수</div>
            <div class="task-stat-value">${holdCount}</div>
        `;

        statsDiv.appendChild(focusTimeItem);
        statsDiv.appendChild(holdTimeItem);
        statsDiv.appendChild(holdCountItem);

        return statsDiv;
    }

    renderHoldHistory(todo) {
        const historyDiv = document.createElement('div');
        historyDiv.className = 'hold-history';

        const title = document.createElement('div');
        title.className = 'hold-history-title';
        const toggleIcon = document.createElement('span');
        toggleIcon.className = 'toggle-icon';
        toggleIcon.textContent = '▼';
        title.appendChild(toggleIcon);
        title.appendChild(document.createTextNode(` 홀드 기록 (${todo.holdHistory.length})`));

        const list = document.createElement('div');
        list.className = 'hold-history-list';
        list.style.display = 'none';

        let isExpanded = false;
        title.onclick = () => {
            isExpanded = !isExpanded;
            list.style.display = isExpanded ? 'flex' : 'none';
            toggleIcon.textContent = isExpanded ? '▲' : '▼';
        };

        todo.holdHistory.forEach((hold, index) => {
            const item = document.createElement('div');
            item.className = 'hold-history-item';

            const reason = document.createElement('div');
            reason.className = 'hold-reason';
            reason.textContent = `${index + 1}. ${hold.reason}`;

            const duration = document.createElement('div');
            duration.className = 'hold-duration';
            const date = new Date(hold.timestamp);
            duration.textContent = `${date.toLocaleTimeString()} — 홀드 시간: ${this.formatTime(hold.duration)}`;

            item.appendChild(reason);
            item.appendChild(duration);
            list.appendChild(item);
        });

        historyDiv.appendChild(title);
        historyDiv.appendChild(list);

        return historyDiv;
    }

    render() {
        const todos = this.getCurrentDateTodos();
        this.todoList.innerHTML = '';
        this.renderClaudeLog();

        if (todos.length === 0) {
            const emptyState = document.createElement('div');
            emptyState.className = 'empty-state';
            emptyState.innerHTML = '<h3>태스크 없음</h3><p>아래에서 태스크를 추가하세요.</p>';
            this.todoList.appendChild(emptyState);
        } else {
            const sorted = [...todos].sort((a, b) => {
                if (a.completed === b.completed) return 0;
                return a.completed ? 1 : -1;
            });
            sorted.forEach(todo => {
                this.todoList.appendChild(this.renderTodoItem(todo));
            });
        }

        this.updateStats();
        this.renderBacklog();
        this.renderDiary();
        this.tbRenderBoard();
    }

    renderTbDailySummary() {
        const bar = document.getElementById('tbDailySummaryBar'); // 통합 후에는 없음
        if (!bar) return;
        const todos = this.getCurrentDateTodos();
        const active = todos.filter(t => !t.completed);
        if (!active.length) { bar.innerHTML = ''; return; }
        const scheduled   = active.filter(t => t.scheduledAt);
        const unscheduled = active.filter(t => !t.scheduledAt);
        const scheduledMin = scheduled.reduce((s,t) => s+(t.estimatedMinutes||0), 0);
        const totalMin     = active.reduce((s,t)   => s+(t.estimatedMinutes||0), 0);
        const pct = totalMin > 0 ? Math.min(scheduledMin / totalMin * 100, 100) : 0;
        bar.innerHTML = `<div class="tb-daily-summ-inner">
            <span class="tb-daily-summ-label">타임박스</span>
            <div class="tb-daily-summ-gauge"><div class="tb-daily-summ-fill" style="width:${pct}%"></div></div>
            <span class="tb-daily-summ-stat">${this.tbMinToStr(scheduledMin) || '0m'} 배치</span>
            ${unscheduled.length
                ? `<button class="tb-daily-summ-link" id="tbGoTimebox">미배치 ${unscheduled.length}개 →</button>`
                : `<span class="tb-daily-summ-all">모두 배치됨 ✓</span>`}
        </div>`;
        document.getElementById('tbGoTimebox')?.addEventListener('click', () => {
            this.tbCurrentDate = this.currentDate;
            this.switchView('timebox');
        });
    }

    tbStartPlacingFromDaily(todoId) {
        this.tbCurrentDate = this.currentDate;
        this.tbPlacingId   = this.tbPlacingId === todoId ? null : todoId;
        this.render();
        if (this.tbPlacingId && this.tbIsToday()) this.tbScrollToNow();
    }

    getWeekDates() {
        const today = new Date();
        const currentDay = today.getDay();
        const monday = new Date(today);
        monday.setDate(today.getDate() - (currentDay === 0 ? 6 : currentDay - 1));

        const weekDates = [];
        for (let i = 0; i < 7; i++) {
            const date = new Date(monday);
            date.setDate(monday.getDate() + i);
            weekDates.push(this.formatDate(date));
        }
        return weekDates;
    }

    calculateDailyScore(date) {
        const originalDate = this.currentDate;
        this.currentDate = date;
        const score = this.calculateFocusScore();
        this.currentDate = originalDate;
        return score.score;
    }

    /* ============================================================
       PORTFOLIO (주별 탭) — PO 업무 분류 & 렌더링
       ============================================================ */

    pfGetWeekDates() {
        const d = new Date();
        d.setDate(d.getDate() + this.pfWeekOffset * 7);
        const day = d.getDay();
        const mon = new Date(d);
        mon.setDate(d.getDate() - ((day + 6) % 7));
        return Array.from({ length: 7 }, (_, i) => {
            const dt = new Date(mon);
            dt.setDate(mon.getDate() + i);
            return this.formatDate(dt);
        });
    }

    pfAutoClassify(name) {
        const n = (name || '').toLowerCase();
        const prefixMap = {
            '요청': 'stakeholder', '작업공유': 'stakeholder', '회의': 'stakeholder',
            '미팅': 'stakeholder', '싱크': 'stakeholder', '공유': 'stakeholder',
            '보고': 'stakeholder', '리마인드': 'stakeholder',
            '리서치': 'discovery', '분석': 'discovery',
            '기획': 'delivery', '검토': 'delivery',
            '운영': 'operations', '대응': 'operations', '배포': 'operations',
        };
        const prefixMatch = name.match(/^\[(.+?)\]/);
        if (prefixMatch && prefixMap[prefixMatch[1]]) return prefixMap[prefixMatch[1]];

        const kwMap = [
            { cat: 'stakeholder', words: ['공유', '싱크', '협의', '발표', '보고', '회의', '미팅', '리마인드'] },
            { cat: 'discovery',   words: ['보고서', '로그 분석', '데이터 분석', '지표', '수치', '리서치', '인터뷰', '탐색', '설문', '전환율', '경쟁사', 'abt'] },
            { cat: 'planning',    words: ['로드맵', '우선순위', '계획', 'okr', '분기', '전략', '백로그'] },
            { cat: 'operations',  words: ['이슈', '대응', '운영', 'cs', '처리', '모니터링', '트래킹', '배포', '노출', '릴리즈'] },
            { cat: 'learning',    words: ['스터디', '교육', '세미나', '학습', '회고', '강의'] },
            { cat: 'delivery',    words: ['작성', '확인', '스펙', 'prd', 'ubl', '기획서', '초안', '최종본', '로직', '검수', '피드백', '문서', 'qa', '와이어', '정리', '수정', '검토', '보완', '작업', '정의'] },
        ];
        for (const { cat, words } of kwMap) {
            if (words.some(w => n.includes(w))) return cat;
        }
        return 'other';
    }

    pfGetCategory(todoId, taskName) {
        return this.pfCatOverrides[todoId] || this.pfAutoClassify(taskName);
    }

    pfAutoClassifyMultiple(name) {
        const n = (name || '').toLowerCase();
        const results = new Set();
        const prefixMap = {
            '요청': 'stakeholder', '작업공유': 'stakeholder', '회의': 'stakeholder',
            '미팅': 'stakeholder', '싱크': 'stakeholder', '공유': 'stakeholder',
            '보고': 'stakeholder', '리마인드': 'stakeholder',
            '리서치': 'discovery', '분석': 'discovery',
            '기획': 'delivery', '검토': 'delivery',
            '운영': 'operations', '대응': 'operations', '배포': 'operations',
        };
        const prefixMatch = name.match(/^\[(.+?)\]/);
        if (prefixMatch && prefixMap[prefixMatch[1]]) results.add(prefixMap[prefixMatch[1]]);

        const kwMap = [
            { cat: 'stakeholder', words: ['공유', '싱크', '협의', '발표', '보고', '회의', '미팅', '리마인드'] },
            { cat: 'discovery',   words: ['보고서', '로그 분석', '데이터 분석', '지표', '수치', '리서치', '인터뷰', '탐색', '설문', '전환율', '경쟁사', 'abt'] },
            { cat: 'planning',    words: ['로드맵', '우선순위', '계획', 'okr', '분기', '전략', '백로그'] },
            { cat: 'operations',  words: ['이슈', '대응', '운영', 'cs', '처리', '모니터링', '트래킹', '배포', '노출', '릴리즈'] },
            { cat: 'learning',    words: ['스터디', '교육', '세미나', '학습', '회고', '강의'] },
            { cat: 'delivery',    words: ['작성', '확인', '스펙', 'prd', 'ubl', '기획서', '초안', '최종본', '로직', '검수', '피드백', '문서', 'qa', '와이어', '정리', '수정', '검토', '보완', '작업', '정의'] },
        ];
        for (const { cat, words } of kwMap) {
            if (words.some(w => n.includes(w))) results.add(cat);
        }
        return [...results];
    }

    pfSaveOverrides() {
        localStorage.setItem('pfCatOverrides', JSON.stringify(this.pfCatOverrides));
        this.scheduleCloudSync();
    }

    pfGetWeekData(weekDates) {
        const PF_CATS = this.pfCategories();
        const catMs = {};
        PF_CATS.forEach(c => { catMs[c.id] = 0; });
        catMs['other'] = 0;
        const tasks = [];

        weekDates.forEach(date => {
            (this.todos[date] || []).forEach(todo => {
                const cat = this.pfGetCategory(todo.id, todo.text);
                catMs[cat] = (catMs[cat] || 0) + (todo.elapsedTime || 0);
                const lastHold = (todo.holdHistory || []).slice(-1)[0];
                tasks.push({
                    id: todo.id, name: todo.text, cat,
                    done: !!todo.completed, date,
                    reason: !todo.completed ? (lastHold ? lastHold.reason : '미착수') : null,
                    completedDate: todo.completed ? date.slice(5).replace('-', '/') : null,
                });
            });
        });

        const total = Object.values(catMs).reduce((s, v) => s + v, 0);
        const pct = {};
        PF_CATS.forEach(c => { pct[c.id] = total > 0 ? Math.round((catMs[c.id] / total) * 100) : 0; });
        pct['other'] = total > 0 ? Math.round(((catMs['other'] || 0) / total) * 100) : 0;
        return { pct, tasks };
    }

    pfGetAllTimeData() {
        const PF_CATS = this.pfCategories();
        const catMs = {};
        PF_CATS.forEach(c => { catMs[c.id] = 0; });
        catMs['other'] = 0;
        Object.values(this.todos).forEach(dayTodos => {
            (dayTodos || []).forEach(todo => {
                const cat = this.pfGetCategory(todo.id, todo.text);
                catMs[cat] = (catMs[cat] || 0) + (todo.elapsedTime || 0);
            });
        });
        const total = Object.values(catMs).reduce((s, v) => s + v, 0);
        const pct = {};
        PF_CATS.forEach(c => { pct[c.id] = total > 0 ? Math.round((catMs[c.id] / total) * 100) : 0; });
        return pct;
    }

    pfCategories() {
        return [
            { id: 'delivery',     label: 'Delivery',     emoji: '⚙️',  color: '#7CD992',  dim: 'rgba(124,217,146,0.80)' },
            { id: 'stakeholder',  label: 'Stakeholder',  emoji: '💬',  color: '#F59B23',  dim: 'rgba(245,155,35,0.80)' },
            { id: 'planning',     label: 'Planning',     emoji: '🗺️',  color: '#BB8FCE',  dim: 'rgba(187,143,206,0.80)' },
            { id: 'discovery',    label: 'Discovery',    emoji: '🔍',  color: '#45B7D1',  dim: 'rgba(69,183,209,0.80)' },
            { id: 'operations',   label: 'Operations',   emoji: '⚡',  color: '#F8A5C2',  dim: 'rgba(248,165,194,0.80)' },
            { id: 'learning',     label: 'Learning',     emoji: '📚',  color: '#78E8C0',  dim: 'rgba(120,232,192,0.80)' },
        ];
    }

    pfCatInfo(id) {
        return this.pfCategories().find(c => c.id === id)
            || { id: 'other', label: '기타', emoji: '•', color: '#6A6A6A', dim: 'rgba(106,106,106,0.80)' };
    }

    renderPortfolioWeekly() {
        const weekDates = this.pfGetWeekDates();
        const weekData  = this.pfGetWeekData(weekDates);
        const allData   = this.pfGetAllTimeData();

        // Period label
        const fmt = d => `${parseInt(d.slice(5, 7))}월 ${parseInt(d.slice(8, 10))}일`;
        document.getElementById('pfPeriodLabel').textContent = `${fmt(weekDates[0])} — ${fmt(weekDates[6])}`;

        this.pfRenderCharts(weekData.pct, allData);
        this.pfRenderLegend(weekData.pct);
        this.pfRenderSummary(weekData.pct, allData);
        this.pfRenderInsights(weekData.pct, allData);
        this.pfRenderTaskList(weekData.tasks);
        this.pfBindButtons(weekDates, weekData.tasks);
    }

    pfRenderCharts(weekPct, allPct) {
        const cats = this.pfCategories();
        const weekVals = cats.map(c => weekPct[c.id] || 0);
        const allVals  = cats.map(c => allPct[c.id]  || 0);

        if (this.pfDonutChart) this.pfDonutChart.destroy();
        const ctx1 = document.getElementById('pfDonutChart');
        if (!ctx1) return;
        if (window.Chart) Chart.defaults.font.family = getComputedStyle(document.documentElement).getPropertyValue('--mono').trim() || 'monospace';
        this.pfDonutChart = new Chart(ctx1, {
            type: 'doughnut',
            data: {
                labels: cats.map(c => c.label),
                datasets: [{ data: weekVals, backgroundColor: cats.map(c => c.dim), borderColor: '#121212', borderWidth: 3, hoverOffset: 6 }]
            },
            options: {
                cutout: '68%',
                plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ` ${ctx.label}: ${ctx.parsed}%` }, backgroundColor: '#2a2a2a', bodyColor: '#B3B3B3', padding: 10, cornerRadius: 8 } },
                animation: { duration: 400 }
            }
        });
        const maxCat = cats.reduce((m, c) => (weekPct[c.id] || 0) > (weekPct[m.id] || 0) ? c : m, cats[0]);
        const donutVal = document.getElementById('pfDonutValue');
        const donutLbl = document.getElementById('pfDonutLabel');
        if (donutVal) { donutVal.textContent = `${weekPct[maxCat.id] || 0}%`; donutVal.style.color = maxCat.color; }
        if (donutLbl) donutLbl.textContent = maxCat.label;

        if (this.pfBarChart) this.pfBarChart.destroy();
        const ctx2 = document.getElementById('pfBarChart');
        if (!ctx2) return;
        this.pfBarChart = new Chart(ctx2, {
            type: 'bar',
            data: {
                labels: cats.map(c => c.label),
                datasets: [
                    { label: '이번 주', data: weekVals, backgroundColor: cats.map(c => c.dim), borderRadius: 4, borderSkipped: false },
                    { label: '전체 누적 평균', data: allVals, backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 4, borderSkipped: false }
                ]
            },
            options: {
                indexAxis: 'y',
                scales: {
                    x: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#6A6A6A', font: { size: 11 }, callback: v => v + '%' }, max: 80 },
                    y: { grid: { display: false }, ticks: { color: '#B3B3B3', font: { size: 12, weight: '600' } } }
                },
                plugins: {
                    legend: { labels: { color: '#B3B3B3', font: { size: 11 }, boxWidth: 10, padding: 16 } },
                    tooltip: { callbacks: { label: ctx => ` ${ctx.dataset.label}: ${ctx.parsed.x}%` }, backgroundColor: '#2a2a2a', bodyColor: '#B3B3B3', padding: 10, cornerRadius: 8 }
                },
                animation: { duration: 400 }
            }
        });
    }

    pfRenderLegend(weekPct) {
        const el = document.getElementById('pfCatLegend');
        if (!el) return;
        el.innerHTML = this.pfCategories().map(c =>
            `<div class="pf-cat-pill"><span style="font-size:12px">${c.emoji}</span>${c.label}<span style="color:var(--text-faint);font-weight:400;margin-left:3px;">${weekPct[c.id] || 0}%</span></div>`
        ).join('');
    }

    pfRenderSummary(weekPct, allPct) {
        const cats = this.pfCategories();
        const topCat   = cats.reduce((m, c) => (weekPct[c.id] || 0) > (weekPct[m.id] || 0) ? c : m, cats[0]);
        const lowCat   = cats.reduce((m, c) => (weekPct[c.id] || 0) < (weekPct[m.id] || 0) ? c : m, cats[0]);
        const topPct   = weekPct[topCat.id] || 0;
        const allTopPct = allPct[topCat.id] || 0;

        const hl = document.getElementById('pfHeadline');
        const sub = document.getElementById('pfSub');
        if (cats.every(c => !weekPct[c.id])) {
            if (hl) hl.innerHTML = '이 기간에 완료한 할일이 없어요.';
            if (sub) sub.textContent = '할일을 완료하면 업무 유형별 비중이 여기에 쌓여요.';
            return;
        }
        if (hl)  hl.innerHTML = `<span style="color:${topCat.color}">${topCat.label} 중심</span>의 한 주.<br>${topCat.label}에 ${topPct}% 집중했습니다.`;
        if (sub) {
            const diff = topPct - allTopPct;
            sub.textContent = `${lowCat.label} 비중이 누적 평균 대비 낮은 주였습니다. ${topCat.label}은 전체 평균 대비 ${diff >= 0 ? '+' : ''}${diff}%p.`;
        }
    }

    pfRenderInsights(weekPct, allPct) {
        const cats = this.pfCategories();
        const topCat  = cats.reduce((m, c) => (weekPct[c.id] || 0) > (weekPct[m.id] || 0) ? c : m, cats[0]);
        const lowCat  = cats.reduce((m, c) => (weekPct[c.id] || 0) < (weekPct[m.id] || 0) ? c : m, cats[0]);
        const delivPct = weekPct['delivery'] || 0;
        const allDeliv = allPct['delivery']  || 0;
        const delta    = delivPct - allDeliv;
        const el = document.getElementById('pfInsightRow');
        if (!el) return;
        if (cats.every(c => !weekPct[c.id])) { el.innerHTML = ''; return; }
        el.innerHTML = `
            <div class="pf-insight-card">
                <div class="pf-insight-label">주요 업무</div>
                <div class="pf-insight-value" style="color:${topCat.color}">${topCat.label}</div>
                <div class="pf-insight-delta pf-delta-neutral">${weekPct[topCat.id] || 0}% 집중</div>
            </div>
            <div class="pf-insight-card">
                <div class="pf-insight-label">Delivery vs 평균</div>
                <div class="pf-insight-value">${delivPct}%</div>
                <div class="pf-insight-delta ${delta >= 0 ? 'pf-delta-up' : 'pf-delta-down'}">누적 평균 대비 ${delta >= 0 ? '+' : ''}${delta}%p</div>
            </div>
            <div class="pf-insight-card">
                <div class="pf-insight-label">가장 적은 업무</div>
                <div class="pf-insight-value" style="color:${lowCat.color}">${lowCat.label}</div>
                <div class="pf-insight-delta pf-delta-down">${weekPct[lowCat.id] || 0}% — 보강 필요</div>
            </div>`;
    }

    pfRenderTaskList(tasks) {
        const filtered = this.pfFilter === 'missed' ? tasks.filter(t => !t.done) : tasks;
        const missedCount = tasks.filter(t => !t.done).length;
        const lbl = document.getElementById('pfMissedLabel');
        if (lbl) lbl.textContent = `미완료 ${missedCount}건`;

        const cats = this.pfCategories();
        const grouped = {};
        filtered.forEach(t => {
            const cat = this.pfCatOverrides[t.id] || t.cat;
            if (!grouped[cat]) grouped[cat] = [];
            grouped[cat].push({ ...t, cat });
        });

        const el = document.getElementById('pfTaskGroups');
        if (!el) return;
        el.innerHTML = cats
            .filter(c => grouped[c.id])
            .map(c => {
                const list = grouped[c.id];
                const done = list.filter(t => t.done).length;
                const rows = list.map((t) => {
                    const rightEl = t.done
                        ? `<span class="pf-task-date">${t.completedDate} 완료</span>`
                        : `<span class="pf-task-reason">${t.reason || '미착수'}</span>`;
                    return `<div class="pf-task-item">
                        <span class="pf-status-dot ${t.done ? 'pf-dot-done' : 'pf-dot-hold'}"></span>
                        <span class="pf-task-name ${t.done ? 'pf-done' : ''}">${t.name}</span>
                        ${rightEl}
                        ${this.pfBadgeHTML(t.id, t.cat)}
                    </div>`;
                }).join('');
                return `<div class="pf-task-group">
                    <div class="pf-task-group-header">
                        <span style="font-size:14px;line-height:1">${c.emoji}</span>
                        <span class="pf-task-group-name" style="color:${c.color}">${c.label}</span>
                        <span class="pf-task-group-count">${done}/${list.length} 완료</span>
                    </div>
                    ${rows}
                </div>`;
            }).join('');
    }

    pfBadgeHTML(todoId, catId) {
        const c = this.pfCatInfo(catId);
        const dropdownItems = this.pfCategories().map(cat =>
            `<div class="pf-cat-dropdown-item" onclick="window._pfApp.pfChangeCategory('${todoId}','${cat.id}')">
                <span style="width:8px;height:8px;border-radius:50%;background:${cat.color};display:inline-block"></span>${cat.label}
            </div>`
        ).join('');
        return `<div class="pf-cat-badge-wrap">
            <button class="pf-cat-badge pf-cat-${c.id}" onclick="window._pfApp.pfToggleDropdown('${todoId}')" id="pfbadge-${todoId}">
                ${c.label} <span style="font-size:8px;opacity:.7">▾</span>
            </button>
            <div class="pf-cat-dropdown" id="pfdd-${todoId}">${dropdownItems}</div>
        </div>`;
    }

    pfToggleDropdown(todoId) {
        document.querySelectorAll('.pf-cat-dropdown').forEach(d => {
            if (d.id !== `pfdd-${todoId}`) d.classList.remove('pf-open');
        });
        const dd = document.getElementById(`pfdd-${todoId}`);
        if (dd) dd.classList.toggle('pf-open');
    }

    pfChangeCategory(todoId, newCatId) {
        this.pfCatOverrides[todoId] = newCatId;
        this.pfSaveOverrides();
        const dd = document.getElementById(`pfdd-${todoId}`);
        if (dd) dd.classList.remove('pf-open');
        const badge = document.getElementById(`pfbadge-${todoId}`);
        if (badge) {
            const c = this.pfCatInfo(newCatId);
            badge.className = `pf-cat-badge pf-cat-${c.id}`;
            badge.innerHTML = `${c.label} <span style="font-size:8px;opacity:.7">▾</span>`;
        }
    }

    pfBindButtons(weekDates, tasks) {
        window._pfApp = this;

        // Close dropdowns on outside click
        document.addEventListener('click', e => {
            if (!e.target.closest('.pf-cat-badge-wrap')) {
                document.querySelectorAll('.pf-cat-dropdown').forEach(d => d.classList.remove('pf-open'));
            }
        }, { passive: true });

        const bind = (id, fn) => { const el = document.getElementById(id); if (el) { const clone = el.cloneNode(true); el.parentNode.replaceChild(clone, el); clone.addEventListener('click', fn); } };

        bind('pfPrevWeek', () => { this.pfWeekOffset--; this.renderPortfolioWeekly(); });
        bind('pfNextWeek', () => { this.pfWeekOffset++; this.renderPortfolioWeekly(); });
        bind('pfThisWeek', () => { this.pfWeekOffset = 0; this.renderPortfolioWeekly(); });

        bind('pfToggleWeek', () => {
            this.pfPeriod = 'week';
            document.getElementById('pfToggleWeek')?.classList.add('pf-toggle-active');
            document.getElementById('pfToggleAll')?.classList.remove('pf-toggle-active');
            this.pfRenderCharts(this.pfGetWeekData(weekDates).pct, this.pfGetAllTimeData());
        });
        bind('pfToggleAll', () => {
            this.pfPeriod = 'all';
            document.getElementById('pfToggleAll')?.classList.add('pf-toggle-active');
            document.getElementById('pfToggleWeek')?.classList.remove('pf-toggle-active');
            const allPct = this.pfGetAllTimeData();
            this.pfRenderCharts(allPct, allPct);
            this.pfRenderLegend(allPct);
        });

        bind('pfFilterAll', () => {
            this.pfFilter = 'all';
            document.getElementById('pfFilterAll')?.classList.add('pf-toggle-active');
            document.getElementById('pfFilterMissed')?.classList.remove('pf-toggle-active');
            this.pfRenderTaskList(tasks);
        });
        bind('pfFilterMissed', () => {
            this.pfFilter = 'missed';
            document.getElementById('pfFilterMissed')?.classList.add('pf-toggle-active');
            document.getElementById('pfFilterAll')?.classList.remove('pf-toggle-active');
            this.pfRenderTaskList(tasks);
        });
    }

    // ── Timebox ────────────────────────────────────────────────────────────────

    TB_START = 6; TB_END = 23; TB_SLOT_PX = 44;
    TB_CATS = {
        delivery:    '#7CD992', stakeholder: '#3B82F6',
        planning:    '#F59B23', discovery:   '#A855F7',
        operations:  '#E84040', learning:    '#06B6D4',
    };

    tbGetTasks()  { this.tbCurrentDate = this.currentDate; return this.todos[this.tbCurrentDate] || []; }
    tbIsToday()   { return this.tbCurrentDate === this.formatDate(new Date()); }
    tbIsPast()    { return this.tbCurrentDate < this.formatDate(new Date()); }
    tbIsFuture()  { return this.tbCurrentDate > this.formatDate(new Date()); }

    tbSave() { this.saveToLocalStorage(); this.syncToGist(); }

    tbMinToStr(m) {
        if (!m) return '?';
        if (m < 60) return `${m}m`;
        const h = Math.floor(m/60), r = m%60;
        return r ? `${h}h ${r}m` : `${h}h`;
    }
    tbCatColor(key) { return this.TB_CATS[key] || '#7CD992'; }
    tbHexAlpha(hex, a) {
        const r=parseInt(hex.slice(1,3),16), g=parseInt(hex.slice(3,5),16), b=parseInt(hex.slice(5,7),16);
        return `rgba(${r},${g},${b},${a})`;
    }
    tbSlotToTime(idx) {
        const t = this.TB_START*60 + idx*30;
        return `${String(Math.floor(t/60)).padStart(2,'0')}:${String(t%60).padStart(2,'0')}`;
    }
    tbTimeToSlot(str) {
        const [h,m] = str.split(':').map(Number);
        return (h - this.TB_START)*2 + (m >= 30 ? 1 : 0);
    }
    tbEstToPx(est) { return Math.max((est/30)*this.TB_SLOT_PX, this.TB_SLOT_PX*0.6); }
    tbParseTime(text) {
        let m = 0;
        const hm = text.match(/(\d+)\s*h/i), mm = text.match(/(\d+)\s*m(?!o)/i);
        if (hm) m += parseInt(hm[1])*60;
        if (mm) m += parseInt(mm[1]);
        return m;
    }
    tbStripTime(text) {
        return text.replace(/\d+\s*h\s*\d*\s*m?|\d+\s*m(?!o)/gi,'').replace(/\s+/g,' ').trim();
    }

    // ── Render entry ──────────────────────────────────────────────────────────
    // 할일 화면과 통합: 목록과 타임라인을 함께 다시 그린다
    tbRender() { this.render(); }

    tbRenderBoard() {
        if (!document.getElementById('tbTlGrid')) return;
        this.tbCurrentDate = this.currentDate;
        this.tbUpdateCapacity();
        this.tbRenderTimeline();
        this.tbUpdatePlacingUI();
    }

    tbInitBoardEvents() {
        document.getElementById('tbAvailInput')?.addEventListener('change', e => {
            this.tbAvailH = Math.max(1, Math.min(16, parseInt(e.target.value)||8));
            e.target.value = this.tbAvailH;
            this.tbUpdateCapacity();
        });
        document.getElementById('tbChips')?.addEventListener('click', e => {
            const chip = e.target.closest('.tb-chip');
            if (!chip) return;
            document.querySelectorAll('#tbChips .tb-chip').forEach(c => c.classList.remove('tb-chip-sel'));
            chip.classList.add('tb-chip-sel');
            this.tbSelectedMin = parseInt(chip.dataset.m);
        });
        document.getElementById('tbPlacingCancel')?.addEventListener('click', () => this.tbCancelPlacing());
        document.addEventListener('keydown', e => {
            if (e.key === 'Escape' && this.tbPlacingId) this.tbCancelPlacing();
        });
        this.tbInitSettingsModal();
    }

    // ── Date nav ──────────────────────────────────────────────────────────────
    tbGoToDate(key) {
        if (this.tbPlacingId) this.tbCancelPlacing();
        this.tbCurrentDate = key;
        this.tbRender();
        if (this.tbIsToday()) this.tbScrollToNow();
        else document.getElementById('tbTlScroll')?.scrollTo({ top: 0, behavior: 'smooth' });
    }

    tbUpdateDateNav() {
        const d = new Date(this.tbCurrentDate + 'T00:00:00');
        const DOW = ['일','월','화','수','목','금','토'];
        const label = `${d.getFullYear()}.${String(d.getMonth()+1).padStart(2,'0')}.${String(d.getDate()).padStart(2,'0')} (${DOW[d.getDay()]})`;
        const el = document.getElementById('tbDateLabel');
        if (el) el.textContent = label;
        const todayBtn = document.getElementById('tbTodayBtn');
        if (todayBtn) todayBtn.style.visibility = this.tbIsToday() ? 'hidden' : 'visible';

        const banner = document.getElementById('tbDateModeBanner');
        if (banner) {
            banner.className = 'tb-date-mode-banner';
            if (this.tbIsPast())   { banner.classList.add('past');   banner.textContent = '📂 과거 기록'; }
            if (this.tbIsFuture()) { banner.classList.add('future'); banner.textContent = '📅 미래 계획'; }
        }
    }

    tbScrollToNow() {
        const now = new Date();
        const h = now.getHours(), m = now.getMinutes();
        if (h < this.TB_START || h >= this.TB_END) return;
        const topPx = ((h - this.TB_START)*60 + m)/30 * this.TB_SLOT_PX;
        setTimeout(() => {
            const el = document.getElementById('tbTlScroll');
            if (!el) return;
            el.scrollTo({ top: Math.max(0, topPx - el.clientHeight / 2), behavior: 'smooth' });
        }, 80);
    }

    // ── Calendar popup ────────────────────────────────────────────────────────
    tbOpenCalPopup() {
        const d = new Date(this.tbCurrentDate + 'T00:00:00');
        this.tbCalYear = d.getFullYear(); this.tbCalMonth = d.getMonth();
        this.tbRenderCalPopup();
        document.getElementById('tbCalPopup')?.classList.add('open');
    }
    tbCloseCalPopup() { document.getElementById('tbCalPopup')?.classList.remove('open'); }

    tbRenderCalPopup() {
        const today = this.formatDate(new Date());
        const lbl = document.getElementById('tbCalMonth');
        if (lbl) lbl.textContent = `${this.tbCalYear}.${String(this.tbCalMonth+1).padStart(2,'0')}`;
        const grid = document.getElementById('tbCalGrid');
        if (!grid) return;
        const DOWS = ['일','월','화','수','목','금','토'];
        let html = DOWS.map(d => `<div class="tb-cal-dow">${d}</div>`).join('');
        const first = new Date(this.tbCalYear, this.tbCalMonth, 1).getDay();
        const days  = new Date(this.tbCalYear, this.tbCalMonth+1, 0).getDate();
        for (let i=0; i<first; i++) html += `<div class="tb-cal-empty"></div>`;
        for (let d=1; d<=days; d++) {
            const key = `${this.tbCalYear}-${String(this.tbCalMonth+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
            const sel  = key === this.tbCurrentDate;
            const isT  = key === today;
            const has  = this.todos[key]?.length > 0;
            let cls = 'tb-cal-day';
            if (sel) cls += ' tb-cal-selected';
            else if (isT) cls += ' tb-cal-today';
            if (has) cls += ' tb-cal-has-data';
            html += `<div class="${cls}" data-key="${key}">${d}</div>`;
        }
        grid.innerHTML = html;
        grid.querySelectorAll('[data-key]').forEach(el => {
            el.addEventListener('click', () => { this.tbGoToDate(el.dataset.key); this.tbCloseCalPopup(); });
        });
    }

    tbInitCalEvents() {
        const wrap = document.getElementById('tbDateLabelWrap');
        if (!wrap || wrap._tbBound) return;
        wrap._tbBound = true;
        wrap.addEventListener('click', e => {
            if (e.target.closest('.tb-cal-popup')) return;
            const popup = document.getElementById('tbCalPopup');
            popup?.classList.contains('open') ? this.tbCloseCalPopup() : this.tbOpenCalPopup();
        });
        document.getElementById('tbCalPrev')?.addEventListener('click', e => {
            e.stopPropagation();
            this.tbCalMonth--; if (this.tbCalMonth < 0) { this.tbCalMonth = 11; this.tbCalYear--; }
            this.tbRenderCalPopup();
        });
        document.getElementById('tbCalNext')?.addEventListener('click', e => {
            e.stopPropagation();
            this.tbCalMonth++; if (this.tbCalMonth > 11) { this.tbCalMonth = 0; this.tbCalYear++; }
            this.tbRenderCalPopup();
        });
        document.getElementById('tbPrevDay')?.addEventListener('click', () => {
            const d = new Date(this.tbCurrentDate + 'T00:00:00'); d.setDate(d.getDate()-1);
            this.tbGoToDate(this.formatDate(d));
        });
        document.getElementById('tbNextDay')?.addEventListener('click', () => {
            const d = new Date(this.tbCurrentDate + 'T00:00:00'); d.setDate(d.getDate()+1);
            this.tbGoToDate(this.formatDate(d));
        });
        document.getElementById('tbTodayBtn')?.addEventListener('click', () => {
            this.tbGoToDate(this.formatDate(new Date()));
        });
        document.getElementById('tbAvailInput')?.addEventListener('change', e => {
            this.tbAvailH = Math.max(1, Math.min(16, parseInt(e.target.value)||8));
            e.target.value = this.tbAvailH;
            this.tbUpdateCapacity();
        });
        document.getElementById('tbChips')?.addEventListener('click', e => {
            const chip = e.target.closest('.tb-chip');
            if (!chip) return;
            document.querySelectorAll('.tb-chip').forEach(c => c.classList.remove('tb-chip-sel'));
            chip.classList.add('tb-chip-sel');
            this.tbSelectedMin = parseInt(chip.dataset.m);
        });
        document.getElementById('tbAddBtn')?.addEventListener('click', () => this.tbAddTask());
        document.getElementById('tbTaskInput')?.addEventListener('keydown', e => {
            if (e.key === 'Enter') this.tbAddTask();
        });
        document.getElementById('tbPlacingCancel')?.addEventListener('click', () => this.tbCancelPlacing());
        document.addEventListener('keydown', e => {
            if (this.currentView !== 'timebox') return;
            if (e.key === 'Escape') {
                if (this.tbPlacingId) this.tbCancelPlacing();
                else this.tbCloseCalPopup();
            }
            if (!e.target.matches('input,textarea')) {
                if (e.key === 'ArrowLeft') { const d=new Date(this.tbCurrentDate+'T00:00:00'); d.setDate(d.getDate()-1); this.tbGoToDate(this.formatDate(d)); }
                if (e.key === 'ArrowRight') { const d=new Date(this.tbCurrentDate+'T00:00:00'); d.setDate(d.getDate()+1); this.tbGoToDate(this.formatDate(d)); }
            }
        }, { once: false });
        document.addEventListener('click', e => {
            if (!e.target.closest('#tbDateLabelWrap')) this.tbCloseCalPopup();
        });
        this.tbInitSettingsModal();
    }

    // ── Capacity ──────────────────────────────────────────────────────────────
    tbUpdateCapacity() {
        const tasks = this.tbGetTasks().filter(t => !t.completed);
        const total = tasks.reduce((s,t) => s+(t.estimatedMinutes||0), 0);
        const avail = this.tbAvailH * 60;
        const pct   = total / avail;
        const capEl = document.getElementById('tbCapTotal');
        if (capEl) capEl.innerHTML = `${total ? this.tbMinToStr(total) : '0m'} <span class="tb-muted">/ ${this.tbAvailH}h</span>`;
        const pctEl = document.getElementById('tbCapPct');
        if (pctEl) pctEl.textContent = Math.round(pct*100) + '%';
        const fill = document.getElementById('tbCapFill');
        if (fill) { fill.style.width = Math.min(pct*100,100)+'%'; fill.classList.toggle('over', total > avail); }
        document.getElementById('tbCapWarn')?.classList.toggle('show', total > avail);
    }

    // ── Task list ─────────────────────────────────────────────────────────────
    tbRenderList() {
        if (!document.getElementById('tbTaskScroll')) return; // 통합 후에는 목록을 할일 화면이 그린다
        this.tbInitCalEvents();
        const tasks = this.tbGetTasks();
        const scheduled   = tasks.filter(t => t.scheduledAt);
        const unscheduled = tasks.filter(t => !t.scheduledAt);
        let html = '';

        if (unscheduled.length > 0) {
            html += `<div class="tb-section-hdr">미배치 <span class="tb-section-count">${unscheduled.length}</span></div>`;
            html += unscheduled.map(t => this.tbTaskHTML(t)).join('');
        }
        if (scheduled.length > 0) {
            html += `<div class="tb-section-hdr">배치됨 <span class="tb-section-count">${scheduled.length}</span></div>`;
            html += [...scheduled].sort((a,b) => a.scheduledAt.localeCompare(b.scheduledAt)).map(t => this.tbTaskHTML(t)).join('');
        }
        if (tasks.length === 0) {
            html = `<div style="padding:28px 14px;text-align:center;color:var(--text-faint);font-size:12px;">${this.tbIsFuture()?'미래 계획을 추가하세요':'태스크를 추가하세요'}</div>`;
        }

        // Backlog (오늘·미래만)
        if (!this.tbIsPast()) {
            const backlog = this.tbGetBacklog();
            if (backlog.length > 0) {
                html += `<div class="tb-section-hdr" style="margin-top:6px;border-top:1px solid var(--border);padding-top:10px;">백로그 <span class="tb-section-count">${backlog.length}</span><span style="font-size:10px;color:var(--text-faint);font-weight:400;margin-left:4px;">미완료 이월</span></div>`;
                html += backlog.map(b => this.tbBacklogHTML(b)).join('');
            }
        }

        const scroll = document.getElementById('tbTaskScroll');
        if (scroll) { scroll.innerHTML = html; this.tbBindListEvents(); }
    }

    tbTaskHTML(t) {
        const color = this.tbCatColor(t.pfCategory || 'delivery');
        const isPlacing = this.tbPlacingId === t.id;
        const timeBadge = t.scheduledAt ? `<span class="tb-badge tb-badge-time">${t.scheduledAt}</span>` : '';
        const estLabel  = t.estimatedMinutes ? this.tbMinToStr(t.estimatedMinutes) : '?';
        const estBadge  = `<span class="tb-badge tb-badge-est tb-badge-est-edit${!t.estimatedMinutes?' tb-badge-est-empty':''}" data-edit-est="${t.id}" title="클릭하여 시간 수정">${estLabel}</span>`;
        const placeIcon = t.scheduledAt ? '↔' : '▶';
        return `<div class="tb-task-item${isPlacing?' tb-placing-hl':''}" draggable="true" data-id="${t.id}">
          <div class="tb-task-check${t.completed?' done':''}" data-check="${t.id}"></div>
          <div class="tb-cat-dot" style="background:${color}"></div>
          <span class="tb-task-text${t.completed?' done':''}" title="${t.text}">${t.text}</span>
          <div class="tb-badges">${timeBadge}${estBadge}</div>
          <button class="tb-place-btn${isPlacing?' active':''}" data-place="${t.id}">${placeIcon}</button>
          <button class="tb-del-btn" data-del="${t.id}">×</button>
        </div>`;
    }

    tbBacklogHTML(b) {
        const color = this.tbCatColor(b.pfCategory || 'delivery');
        const d = new Date(b.fromDate + 'T00:00:00');
        const ds = `${String(d.getMonth()+1).padStart(2,'0')}/${String(d.getDate()).padStart(2,'0')}`;
        return `<div class="tb-backlog-item" data-bl-id="${b.id}" data-bl-date="${b.fromDate}">
          <div class="tb-cat-dot" style="background:${color}"></div>
          <span class="tb-backlog-date">${ds}</span>
          <span class="tb-backlog-text" title="${b.text}">${b.text}</span>
          ${b.estimatedMinutes ? `<span class="tb-backlog-est">${this.tbMinToStr(b.estimatedMinutes)}</span>` : ''}
          <button class="tb-backlog-add" data-bl-id="${b.id}" data-bl-date="${b.fromDate}">+</button>
        </div>`;
    }

    tbGetBacklog() {
        const result = [];
        Object.keys(this.todos).sort().forEach(key => {
            if (key >= this.tbCurrentDate) return;
            (this.todos[key] || []).filter(t => !t.completed).forEach(t => {
                result.push({ ...t, fromDate: key });
            });
        });
        return result.sort((a,b) => b.fromDate.localeCompare(a.fromDate));
    }

    tbBindListEvents() {
        document.querySelectorAll('[data-check]').forEach(el => {
            if (!el.closest('#timeboxView')) return;
            el.addEventListener('click', e => {
                const t = this.tbGetTasks().find(x => x.id === +e.currentTarget.dataset.check);
                if (t) { t.completed = !t.completed; this.tbSave(); this.tbRender(); }
            });
        });
        document.querySelectorAll('[data-del]').forEach(el => {
            if (!el.closest('#timeboxView')) return;
            el.addEventListener('click', e => {
                const id = +e.currentTarget.dataset.del;
                if (this.todos[this.tbCurrentDate])
                    this.todos[this.tbCurrentDate] = this.todos[this.tbCurrentDate].filter(x => x.id !== id);
                if (this.tbPlacingId === id) this.tbCancelPlacing();
                this.tbSave(); this.tbRender();
            });
        });
        document.querySelectorAll('[data-place]').forEach(el => {
            if (!el.closest('#timeboxView')) return;
            el.addEventListener('click', e => {
                const id = +e.currentTarget.dataset.place;
                if (this.tbPlacingId === id) { this.tbCancelPlacing(); return; }
                this.tbPlacingId = id;
                this.tbUpdatePlacingUI();
                this.tbRenderTimeline();
            });
        });
        document.querySelectorAll('.tb-task-item[data-id]').forEach(el => {
            el.addEventListener('dragstart', e => {
                this.tbDragId = +el.dataset.id;
                e.dataTransfer.effectAllowed = 'move';
                setTimeout(() => el.classList.add('tb-dragging'), 0);
            });
            el.addEventListener('dragend', () => el.classList.remove('tb-dragging'));
        });
        document.querySelectorAll('[data-edit-est]').forEach(el => {
            if (!el.closest('#timeboxView')) return;
            el.addEventListener('click', e => {
                e.stopPropagation();
                this.tbShowEstPicker(el, +el.dataset.editEst);
            });
        });
        document.querySelectorAll('.tb-backlog-add').forEach(btn => {
            btn.addEventListener('click', e => {
                e.stopPropagation();
                const id   = +btn.dataset.blId;
                const date = btn.dataset.blDate;
                if (!this.todos[date]) return;
                const idx = this.todos[date].findIndex(x => x.id === id);
                if (idx === -1) return;
                const [task] = this.todos[date].splice(idx, 1);
                task.scheduledAt = null;
                if (!this.todos[this.tbCurrentDate]) this.todos[this.tbCurrentDate] = [];
                this.todos[this.tbCurrentDate].push(task);
                this.tbSave(); this.tbRender();
            });
        });
    }

    // ── Blocked times ─────────────────────────────────────────────────────────
    tbSaveBlocked() { localStorage.setItem('tbBlocked', JSON.stringify(this.tbBlocked)); this.scheduleCloudSync(); }

    tbTimeToMin(str) { const [h,m] = str.split(':').map(Number); return h*60+m; }

    // 고정 작업 불가 시간 + 구글 캘린더 일정
    tbGetTodayBlocked(date = this.tbCurrentDate) {
        const dow = new Date(date + 'T00:00:00').getDay();
        return [...this.tbBlocked.filter(b => b.days.includes(dow)), ...this.calBlocksFor(date)];
    }

    tbGetSegments(startTimeStr, durationMin, date = this.tbCurrentDate) {
        const sorted = this.tbGetTodayBlocked(date)
            .map(b => ({ s: this.tbTimeToMin(b.start), e: this.tbTimeToMin(b.end) }))
            .sort((a,b) => a.s - b.s);
        let cur = this.tbTimeToMin(startTimeStr), rem = durationMin;
        const segs = [];
        for (const b of sorted) {
            if (rem <= 0) break;
            if (b.e <= cur) continue;
            if (b.s > cur) { const w = Math.min(b.s - cur, rem); segs.push({ startMin: cur, durationMin: w }); rem -= w; cur += w; }
            if (cur >= b.s && cur < b.e) cur = b.e;
        }
        if (rem > 0) segs.push({ startMin: cur, durationMin: rem });
        return segs;
    }

    tbFormatDays(days) {
        const s = [...days].sort((a,b) => a-b);
        if (s.length === 7) return '매일';
        if (s.length === 5 && [1,2,3,4,5].every(d => s.includes(d))) return '평일';
        if (s.length === 2 && s.includes(0) && s.includes(6)) return '주말';
        return s.map(d => ['일','월','화','수','목','금','토'][d]).join('·');
    }

    tbRenderBlockedList() {
        const el = document.getElementById('tbBlockedList');
        if (!el) return;
        if (!this.tbBlocked.length) {
            el.innerHTML = `<div class="tb-blocked-empty">설정된 작업 불가 시간이 없습니다</div>`;
            return;
        }
        el.innerHTML = this.tbBlocked.map(b => `
            <div class="tb-blocked-item">
                <div class="tb-bl-dot"></div>
                <div class="tb-bl-info">
                    <div class="tb-bl-name">${b.label}</div>
                    <div class="tb-bl-meta">
                        <span>${b.start} – ${b.end}</span>
                        <span class="tb-bl-days-tag">${this.tbFormatDays(b.days)}</span>
                    </div>
                </div>
                <button class="tb-bl-del-btn" data-blid="${b.id}">×</button>
            </div>`).join('');
        el.querySelectorAll('[data-blid]').forEach(btn => {
            btn.addEventListener('click', () => {
                this.tbBlocked = this.tbBlocked.filter(b => b.id !== +btn.dataset.blid);
                this.tbSaveBlocked();
                this.tbRenderBlockedList();
                this.tbRenderTimeline();
            });
        });
    }

    tbInitSettingsModal() {
        const overlay = document.getElementById('tbSettingsOverlay');
        if (!overlay || overlay._tbBound) return;
        overlay._tbBound = true;

        document.getElementById('tbSettingsBtn')?.addEventListener('click', () => {
            overlay.classList.add('open');
            this.tbRenderBlockedList();
        });
        document.getElementById('tbSettingsClose')?.addEventListener('click', () => overlay.classList.remove('open'));
        overlay.addEventListener('click', e => { if (e.target === overlay) overlay.classList.remove('open'); });

        document.getElementById('tbDayToggles')?.addEventListener('click', e => {
            const btn = e.target.closest('.tb-day-toggle');
            if (btn) btn.classList.toggle('tb-day-on');
        });
        document.querySelector('.tb-day-presets')?.addEventListener('click', e => {
            const btn = e.target.closest('.tb-day-preset');
            if (!btn) return;
            const preset = btn.dataset.preset;
            document.querySelectorAll('.tb-day-toggle').forEach(t => {
                const d = +t.dataset.dow;
                t.classList.toggle('tb-day-on',
                    preset === 'all' ? true :
                    preset === 'weekday' ? d >= 1 && d <= 5 :
                    d === 0 || d === 6
                );
            });
        });

        document.getElementById('tbBlSaveBtn')?.addEventListener('click', () => {
            const label = document.getElementById('tbBlLabel')?.value.trim() || '작업 불가';
            const start = document.getElementById('tbBlStart')?.value;
            const end   = document.getElementById('tbBlEnd')?.value;
            const days  = [...document.querySelectorAll('.tb-day-toggle.tb-day-on')].map(t => +t.dataset.dow);
            if (!start || !end || this.tbTimeToMin(end) <= this.tbTimeToMin(start)) { alert('종료 시간은 시작 시간보다 늦어야 합니다'); return; }
            if (!days.length) { alert('적용할 요일을 하나 이상 선택해주세요'); return; }
            this.tbBlocked.push({ id: Date.now(), label, start, end, days });
            this.tbSaveBlocked();
            if (document.getElementById('tbBlLabel')) document.getElementById('tbBlLabel').value = '';
            this.tbRenderBlockedList();
            this.tbRenderTimeline();
        });

        document.getElementById('tbBlResetBtn')?.addEventListener('click', () => {
            if (document.getElementById('tbBlLabel')) document.getElementById('tbBlLabel').value = '';
            if (document.getElementById('tbBlStart')) document.getElementById('tbBlStart').value = '12:00';
            if (document.getElementById('tbBlEnd'))   document.getElementById('tbBlEnd').value   = '13:00';
            document.querySelectorAll('.tb-day-toggle').forEach(t => {
                const d = +t.dataset.dow;
                t.classList.toggle('tb-day-on', d >= 1 && d <= 5);
            });
        });
    }

    tbShowEstPicker(badge, id) {
        document.querySelector('.tb-est-picker')?.remove();
        const t = this.tbGetTasks().find(x => x.id === id);
        if (!t) return;

        const OPTIONS = [
            { m: 15, label: '15m' }, { m: 30, label: '30m' }, { m: 45, label: '45m' },
            { m: 60, label: '1h' },  { m: 90, label: '1.5h' }, { m: 120, label: '2h' },
            { m: 180, label: '3h' }, { m: 240, label: '4h' },
        ];
        const picker = document.createElement('div');
        picker.className = 'tb-est-picker';
        picker.innerHTML = OPTIONS.map(o =>
            `<span class="tb-est-opt${t.estimatedMinutes === o.m ? ' sel' : ''}" data-m="${o.m}">${o.label}</span>`
        ).join('');
        document.body.appendChild(picker);

        const rect = badge.getBoundingClientRect();
        picker.style.top  = `${rect.bottom + 4}px`;
        picker.style.left = `${rect.left}px`;
        requestAnimationFrame(() => {
            const pr = picker.getBoundingClientRect();
            if (pr.right > window.innerWidth - 8) picker.style.left = `${window.innerWidth - pr.width - 8}px`;
        });

        picker.querySelectorAll('[data-m]').forEach(opt => {
            opt.addEventListener('click', e => {
                e.stopPropagation();
                t.estimatedMinutes = +opt.dataset.m;
                this.tbSave(); this.tbRender();
                picker.remove();
            });
        });

        const close = e => {
            if (!picker.contains(e.target)) { picker.remove(); document.removeEventListener('click', close, true); }
        };
        setTimeout(() => document.addEventListener('click', close, true), 0);
    }

    // ── Placing mode ──────────────────────────────────────────────────────────
    tbUpdatePlacingUI() {
        const show = this.tbPlacingId !== null;
        document.getElementById('tbPlacingHint')?.classList.toggle('show', show);
        document.getElementById('tbPlacingCancel')?.classList.toggle('show', show);
    }
    tbCancelPlacing() {
        this.tbPlacingId = null;
        this.render();
    }

    // ── Timeline ──────────────────────────────────────────────────────────────
    tbRenderTimeline() {
        const grid  = document.getElementById('tbTlGrid');
        if (!grid) return;
        const tasks = this.tbGetTasks();
        const SLOTS = (this.TB_END - this.TB_START) * 2;
        const now   = new Date();

        let html = '';
        for (let i=0; i<SLOTS; i++) {
            const time   = this.tbSlotToTime(i);
            const isHour = i%2===0;
            let slotCls  = 'tb-tl-slot' + (isHour?' hour':'');
            if (this.tbPlacingId) slotCls += ' place-ready';
            if (this.tbIsPast()) {
                slotCls += ' passed';
            } else if (this.tbIsToday()) {
                const sh = this.TB_START + Math.floor(i/2), sm = i%2===0 ? 0 : 30;
                if (sh < now.getHours() || (sh===now.getHours() && sm < now.getMinutes()))
                    slotCls += ' passed';
            }
            html += `<div class="tb-tl-label">${isHour?time:''}</div>
                     <div class="${slotCls}" data-slot="${i}" data-time="${time}"></div>`;
        }
        grid.innerHTML = html;
        grid.style.position = 'relative';

        // Slot events
        grid.querySelectorAll('.tb-tl-slot').forEach(slot => {
            slot.addEventListener('click', () => {
                if (!this.tbPlacingId) return;
                const t = this.tbGetTasks().find(x => x.id === this.tbPlacingId);
                if (t) { t.scheduledAt = slot.dataset.time; this.tbSave(); this.tbCancelPlacing(); this.tbRender(); }
            });
            slot.addEventListener('dragover', e => { e.preventDefault(); slot.classList.add('drag-over'); });
            slot.addEventListener('dragleave', () => slot.classList.remove('drag-over'));
            slot.addEventListener('drop', e => {
                e.preventDefault(); slot.classList.remove('drag-over');
                if (this.tbDragId !== null) {
                    const t = this.tbGetTasks().find(x => x.id === this.tbDragId);
                    if (t) { t.scheduledAt = slot.dataset.time; this.tbSave(); this.tbRender(); }
                    this.tbDragId = null;
                }
            });
        });

        // Blocked time overlays
        this.tbGetTodayBlocked().forEach(b => {
            const startPx = (this.tbTimeToMin(b.start) - this.TB_START*60) / 30 * this.TB_SLOT_PX;
            const hPx     = (this.tbTimeToMin(b.end) - this.tbTimeToMin(b.start)) / 30 * this.TB_SLOT_PX;
            const overlay = document.createElement('div');
            overlay.className = 'tb-blocked-overlay' + (b.cal ? ' cal' : '');
            overlay.style.cssText = `top:${startPx}px;height:${hPx}px;left:calc(48px + 4px);right:4px;position:absolute;`;
            const lbl = document.createElement('span');
            lbl.className = 'tb-blocked-overlay-lbl';
            lbl.textContent = b.cal ? `${b.start} ${b.label}` : b.label;
            overlay.appendChild(lbl);
            if (b.cal) overlay.title = `${b.start}–${b.end} ${b.label}`;
            grid.appendChild(overlay);
        });

        // Task blocks (split around blocked periods)
        const scheduled = tasks.filter(t => t.scheduledAt);
        if (scheduled.length === 0 && !this.tbPlacingId) {
            const hint = document.createElement('div');
            hint.className = 'tb-empty-hint';
            hint.innerHTML = this.tbIsPast()
                ? '<strong>이 날은 타임박스 기록이 없어요</strong>'
                : '<strong>타임라인이 비어있어요</strong>▶ 버튼을 누르거나 드래그해서 배치하세요';
            grid.appendChild(hint);
        }

        scheduled.forEach(t => {
            const color   = this.tbCatColor(t.pfCategory || 'delivery');
            const segs    = this.tbGetSegments(t.scheduledAt, t.estimatedMinutes || 30);
            const isMulti = segs.length > 1;
            const effectiveEndMin = segs.length ? segs[segs.length-1].startMin + segs[segs.length-1].durationMin : 0;
            const effectiveEndStr = `${String(Math.floor(effectiveEndMin/60)).padStart(2,'0')}:${String(effectiveEndMin%60).padStart(2,'0')}`;

            segs.forEach((seg, idx) => {
                const isFirst  = idx === 0;
                const isLast   = idx === segs.length - 1;
                const topPx    = (seg.startMin - this.TB_START*60) / 30 * this.TB_SLOT_PX;
                const hPx      = Math.max(seg.durationMin / 30 * this.TB_SLOT_PX, this.TB_SLOT_PX * 0.6);
                let splitCls   = isMulti ? (isFirst ? ' tb-block-split-top' : ' tb-block-split-bottom') : '';

                const block = document.createElement('div');
                block.className = `tb-block${t.completed?' done':''}${t.running?' pomo-running':''}${t.onHold?' on-hold':''}${splitCls}`;
                block.style.cssText = `top:${topPx}px;height:${hPx}px;background:${this.tbHexAlpha(color,t.completed?0.08:0.15)};border-left-color:${color};color:${color};left:calc(48px + 4px);right:4px;position:absolute;`;

                if (isFirst) {
                    block.dataset.id = t.id;
                    block.draggable  = true;
                    block.innerHTML  = `<div class="tb-block-name">${t.completed?'✓ ':''}${t.text}</div>
                      <div class="tb-block-meta">${t.scheduledAt} · ${this.tbMinToStr(t.estimatedMinutes||30)}</div>
                      ${!isLast ? '<div class="tb-block-continues">→ 작업 불가 시간 후 이어짐</div>' : ''}
                      <button class="tb-block-rm" data-id="${t.id}">×</button>
                      ${!t.completed && !t.running ? `<button class="tb-block-play" data-id="${t.id}" title="${t.onHold ? '재개' : '시작'}">▶</button>` : ''}`;

                    block.addEventListener('click', e => {
                        if (e.target.classList.contains('tb-block-rm')) return;
                        grid.querySelectorAll('.tb-block').forEach(b => b.classList.remove('selected'));
                        block.classList.add('selected');
                        const item = document.querySelector(`#todoList .todo-item[data-id="${t.id}"]`);
                        if (item) {
                            item.classList.add('flash');
                            item.scrollIntoView({ block:'nearest', behavior:'smooth' });
                            setTimeout(() => item.classList.remove('flash'), 1200);
                        }
                    });
                    block.addEventListener('dragstart', e => {
                        this.tbDragId = t.id;
                        e.dataTransfer.effectAllowed = 'move';
                        setTimeout(() => block.classList.add('dragging'), 0);
                    });
                    block.addEventListener('dragend', () => block.classList.remove('dragging'));
                    block.querySelector('.tb-block-rm').addEventListener('click', e => {
                        e.stopPropagation();
                        const task = this.tbGetTasks().find(x => x.id === +e.currentTarget.dataset.id);
                        if (task) { task.scheduledAt = null; this.tbSave(); this.tbRender(); }
                    });
                    const playBtn = block.querySelector('.tb-block-play');
                    if (playBtn) {
                        playBtn.addEventListener('click', e => {
                            e.stopPropagation();
                            this.tbStartFromTimeline(+e.currentTarget.dataset.id);
                        });
                    }
                } else {
                    block.innerHTML = `<div class="tb-block-continues">← 이어서 · ${this.tbMinToStr(seg.durationMin)}</div>
                      <div class="tb-block-meta">${effectiveEndStr} 완료 예정</div>`;
                }
                grid.appendChild(block);
            });
        });

        if (this.tbIsToday()) this.tbDrawNowLine(grid);
    }

    tbDrawNowLine(grid) {
        const now = new Date();
        const h = now.getHours(), m = now.getMinutes();
        if (h < this.TB_START || h >= this.TB_END) return;
        const topPx   = ((h - this.TB_START)*60 + m)/30 * this.TB_SLOT_PX;
        const slotTop = Math.floor(topPx / this.TB_SLOT_PX) * this.TB_SLOT_PX;
        const timeStr = `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`;

        const highlight = document.createElement('div');
        highlight.className = 'tb-now-slot-highlight';
        highlight.style.cssText = `top:${slotTop}px;height:${this.TB_SLOT_PX}px;`;
        grid.appendChild(highlight);

        const line = document.createElement('div');
        line.className = 'tb-now-line';
        line.style.cssText = `top:${topPx}px;left:48px;position:absolute;`;
        line.innerHTML = `<span class="tb-now-time">${timeStr}</span>`;
        grid.appendChild(line);
    }

    // ── 타이머 (할일 집중 타이머로 통합) ─────────────────────────────────────────
    tbStartFromTimeline(id) {
        const t = this.getCurrentDateTodos().find(x => x.id === id);
        if (!t || t.completed || t.running) return;
        if (t.onHold) this.resumeTodo(id); else this.startTodo(id);
    }

    // 이전 뽀모도로 위젯(사용 안 함)
    tbPomoStart(taskId) {
        if (this.tbPomoTaskId) this.tbPomoStop(true);
        const task = this.tbGetTasks().find(t => t.id === taskId);
        if (!task) return;
        this.tbPomoTaskId  = taskId;
        this.tbPomoTotal   = (task.estimatedMinutes || 30) * 60;
        this.tbPomoRemain  = this.tbPomoTotal;
        this.tbPomoPaused  = false;
        clearInterval(this.tbPomoInterval);
        this.tbPomoInterval = setInterval(() => this.tbPomoTick(), 1000);
        this.tbPomoRenderWidget();
        document.getElementById('tbPomoWidget').classList.add('visible');
        this.tbRenderTimeline();
    }

    tbPomoTick() {
        if (this.tbPomoPaused) return;
        this.tbPomoRemain--;
        this.tbPomoRenderWidget();
        if (this.tbPomoRemain <= 0) {
            clearInterval(this.tbPomoInterval);
            this.tbPomoConfirmStop();
        }
    }

    tbPomoTogglePause() {
        this.tbPomoPaused = !this.tbPomoPaused;
        const btn = document.getElementById('tbPomoPauseBtn');
        if (btn) btn.textContent = this.tbPomoPaused ? '▶ 재개' : '⏸ 일시정지';
    }

    tbPomoRenderWidget() {
        const task = this.tbPomoTaskId ? this.tbGetTasks().find(t => t.id === this.tbPomoTaskId) : null;
        const nameEl  = document.getElementById('tbPomoTaskName');
        const timerEl = document.getElementById('tbPomoTimer');
        const barEl   = document.getElementById('tbPomoBar');
        if (nameEl && task) nameEl.textContent = task.text;
        if (timerEl) {
            const h = Math.floor(this.tbPomoRemain / 3600);
            const m = Math.floor((this.tbPomoRemain % 3600) / 60);
            const s = this.tbPomoRemain % 60;
            timerEl.textContent = `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
        }
        if (barEl) barEl.style.width = (this.tbPomoTotal > 0 ? this.tbPomoRemain / this.tbPomoTotal * 100 : 0) + '%';
    }

    tbPomoConfirmStop() {
        this.tbPomoPaused = true;
        const btn = document.getElementById('tbPomoPauseBtn');
        if (btn) btn.textContent = '⏸ 일시정지';
        const task = this.tbPomoTaskId ? this.tbGetTasks().find(t => t.id === this.tbPomoTaskId) : null;
        const subEl = document.getElementById('tbPomoConfirmSub');
        if (subEl && task) subEl.textContent = task.text;
        document.getElementById('tbPomoConfirm').classList.add('visible');
    }

    tbPomoDismissConfirm() {
        document.getElementById('tbPomoConfirm').classList.remove('visible');
        this.tbPomoPaused = false;
        const btn = document.getElementById('tbPomoPauseBtn');
        if (btn) btn.textContent = '⏸ 일시정지';
    }

    tbPomoComplete() {
        document.getElementById('tbPomoConfirm').classList.remove('visible');
        const taskId = this.tbPomoTaskId;
        this.tbPomoStop(true);
        if (taskId) {
            const task = this.tbGetTasks().find(t => t.id === taskId);
            if (task) { task.completed = true; this.tbSave(); this.tbRender(); }
        }
    }

    tbPomoStop(silent) {
        clearInterval(this.tbPomoInterval);
        this.tbPomoInterval = null;
        this.tbPomoTaskId   = null;
        this.tbPomoRemain   = 0;
        this.tbPomoTotal    = 0;
        this.tbPomoPaused   = false;
        document.getElementById('tbPomoWidget').classList.remove('visible');
        if (!silent) this.tbRenderTimeline();
    }

    // ── Add task ──────────────────────────────────────────────────────────────
    tbAddTask() {
        const input = document.getElementById('tbTaskInput');
        if (!input) return;
        let text = input.value.trim();
        if (!text) return;
        const parsed = this.tbParseTime(text);
        const est = parsed > 0 ? parsed : this.tbSelectedMin;
        if (parsed > 0) text = this.tbStripTime(text);
        if (!text) return;
        if (!this.todos[this.tbCurrentDate]) this.todos[this.tbCurrentDate] = [];
        const id = Date.now();
        this.todos[this.tbCurrentDate].push({
            id, text, completed: false, date: this.tbCurrentDate,
            tags: [], priority: 0, pfCategory: 'delivery',
            estimatedMinutes: est, scheduledAt: null,
        });
        input.value = '';
        this.tbSave();
        this.tbRender();
    }
}

document.addEventListener('DOMContentLoaded', () => {
    window.app = new TodoTracker();
});
