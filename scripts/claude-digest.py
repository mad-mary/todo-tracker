#!/usr/bin/env python3
"""Claude Code 대화 기록에서 하루치 작업을 뽑고, 요약을 todo-tracker 받은함에 넣는다.

사용법:
  python3 -I claude-digest.py extract [--date YYYY-MM-DD]
      그날(로컬 시간) 내가 보낸 메시지를 프로젝트별로 묶어 JSON으로 출력한다.
  python3 -I claude-digest.py write --date YYYY-MM-DD < summary.json
      summary.json: {"items": [{"project": "...", "summary": "..."}]}
      검사 후 ~/Library/Application Support/todo-tracker/inbox/claude-<날짜>.json 에 저장한다.
  python3 -I claude-digest.py missing [--days 3]
      최근 며칠 중 아직 요약이 없는 날짜와 오늘을 출력한다.
"""
import argparse
import datetime as dt
import json
import os
import re
import sys
from pathlib import Path

PROJECTS = Path.home() / '.claude' / 'projects'
APP_DIR = Path.home() / 'Library' / 'Application Support' / 'todo-tracker'
INBOX = APP_DIR / 'inbox'
DIGEST_MARK = '[todo-tracker-claude-digest]'  # 예약 작업 자신의 세션은 뺀다

MAX_PROMPTS_PER_PROJECT = 60
MAX_PROMPT_CHARS = 400


def local_date(ts):
    try:
        t = dt.datetime.fromisoformat(ts.replace('Z', '+00:00'))
    except (ValueError, AttributeError):
        return None
    return t.astimezone().date().isoformat()


def text_of(content):
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return '\n'.join(b.get('text', '') for b in content if isinstance(b, dict) and b.get('type') == 'text')
    return ''


def clean(text):
    # 시스템이 붙인 태그 블록과 붙여넣은 큰 덩어리는 빼고 사람이 쓴 문장만 남긴다
    text = re.sub(r'<(system-reminder|command-[a-z-]+|local-command-[a-z-]+|pasted_content[^>]*)>.*?</\1[^>]*>', ' ', text, flags=re.S)
    text = re.sub(r'<[^>]+>', ' ', text)
    text = re.sub(r'\s+', ' ', text).strip()
    return text[:MAX_PROMPT_CHARS]


def extract(day):
    projects = {}
    seen = set()  # 곁가지(btw) 세션은 원래 대화를 그대로 이어받아 같은 메시지가 반복된다
    for f in PROJECTS.glob('*/*.jsonl'):
        try:
            if dt.date.fromtimestamp(f.stat().st_mtime).isoformat() < day:
                continue
        except OSError:
            continue
        title, prompts, cwd, skip = None, [], None, False
        try:
            lines = f.open(encoding='utf-8', errors='replace')
        except OSError:
            continue
        with lines:
            for line in lines:
                try:
                    o = json.loads(line)
                except ValueError:
                    continue
                t = o.get('type')
                if t == 'custom-title' and o.get('customTitle'):
                    title = o['customTitle']
                if t != 'user' or o.get('isSidechain') or o.get('isMeta') or o.get('isCompactSummary'):
                    continue
                if local_date(o.get('timestamp', '')) != day:
                    continue
                raw = text_of((o.get('message') or {}).get('content'))
                if DIGEST_MARK in raw:
                    skip = True
                    break
                msg = clean(raw)
                if not msg or msg in seen:
                    continue
                seen.add(msg)
                cwd = o.get('cwd') or cwd
                prompts.append(msg)
        if skip or not prompts:
            continue
        name = os.path.basename((cwd or '').rstrip('/')) or f.parent.name
        p = projects.setdefault(name, {'project': name, 'sessions': []})
        p['sessions'].append({'title': title, 'prompts': prompts[:MAX_PROMPTS_PER_PROJECT]})
    return {'date': day, 'projects': sorted(projects.values(), key=lambda p: p['project'])}


def write(day, data):
    items = data.get('items') if isinstance(data, dict) else None
    if not isinstance(items, list):
        sys.exit('items 배열이 필요해요')
    out = []
    for it in items[:20]:
        if not isinstance(it, dict):
            continue
        project = str(it.get('project', '')).strip()[:60]
        summary = str(it.get('summary', '')).strip()[:500]
        if project and summary:
            out.append({'project': project, 'summary': summary})
    INBOX.mkdir(parents=True, exist_ok=True)
    payload = {'date': day, 'generatedAt': dt.datetime.now().astimezone().isoformat(timespec='seconds'), 'items': out}
    target = INBOX / f'claude-{day}.json'
    tmp = target.with_suffix('.tmp')
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding='utf-8')
    os.replace(tmp, target)
    print(f'saved {target} ({len(out)} items)')


def missing(days):
    today = dt.date.today()
    done = INBOX / 'done'
    res = []
    for i in range(days - 1, -1, -1):
        d = (today - dt.timedelta(days=i)).isoformat()
        name = f'claude-{d}.json'
        # 오늘은 저녁 실행 때마다 새로 정리한다(앱이 같은 날짜 요약을 덮어쓴다)
        if i == 0 or (not (INBOX / name).exists() and not (done / name).exists()):
            res.append(d)
    print('\n'.join(res))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['extract', 'write', 'missing'])
    ap.add_argument('--date', default=dt.date.today().isoformat())
    ap.add_argument('--days', type=int, default=3)
    a = ap.parse_args()
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', a.date):
        sys.exit('날짜 형식은 YYYY-MM-DD')
    if a.cmd == 'extract':
        json.dump(extract(a.date), sys.stdout, ensure_ascii=False, indent=1)
    elif a.cmd == 'write':
        write(a.date, json.load(sys.stdin))
    else:
        missing(a.days)


if __name__ == '__main__':
    main()
