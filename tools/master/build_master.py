#!/usr/bin/env python3
"""Build master.html for Zama OS from live todo + task data."""
import json, re, html, datetime, sys, os

DETAILS = "/tmp/zdata/details.jsonl"
TASKS = "/tmp/zdata/tasks.json"
CHILDREN = "/tmp/zdata/children.json"
REBUILD = "todo-01M8X6EDBE52S54KFW1R1WST9H"
OUT = "/workspace/zamaos-site/master.local.html"
OVR = "/workspace/zamaos-site/overrides.json"
SNAP = "/workspace/zamaos-site/snapshots/history.jsonl"
CHHODA_H = 17 * 24      # 17 din se zyada - "khula" nahi, "chhoda hua"
ALERT_H = 30 * 24       # 30 din paar - parent ko batana hai
ALERT_FILE = "/workspace/zamaos-site/chhode-30.json"

def load():
    rows = []
    with open(DETAILS) as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    tasks = json.load(open(TASKS))
    kids = []
    if os.path.exists(CHILDREN):
        kids = json.load(open(CHILDREN)).get('todos', [])
    return rows, tasks, kids

def parse_render(r):
    out = {}
    m = re.search(r'<title>(.*?)</title>', r, re.S)
    out['title'] = html.unescape(m.group(1).strip()) if m else ''
    m = re.search(r'<description>\s*(.*?)\s*</description>', r, re.S)
    out['desc'] = html.unescape(m.group(1).strip()) if m else ''
    m = re.search(r'<linked_tasks>(.*?)</linked_tasks>', r, re.S)
    out['linked'] = re.findall(r'<task[^>]*id="([^"]+)"', m.group(1)) if m else []
    m = re.search(r'since="([^"]+)"', r)
    out['since'] = m.group(1) if m else ''
    m = re.search(r'<blocked_by>(.*?)</blocked_by>', r, re.S)
    out['blocked'] = re.findall(r'id="([^"]+)"', m.group(1)) if m else []
    ups = re.findall(r'<update at="([^"]+)"[^>]*>(.*?)</update>', r, re.S)
    out['updates'] = [(a, html.unescape(b).strip()) for a, b in ups]
    return out

def clean_update(text):
    # drop a leading "26 Dec 01:10 - " style stamp
    t = re.sub(r'^\d{1,2}\s+[A-Z][a-z]{2}\s+\d{1,2}:\d{2}\s*[-–]\s*', '', text)
    t = re.sub(r'\s+', ' ', t).strip()
    return t

CUE = re.compile(r'\b(agla|agle|next|baaki|baki|bacha|bachi|pending|karna hai|karni hai|karna baaki|chahiye|dena hai|bhejna hai|banana hai|karna hoga|tay karna)\b', re.I)

def next_step(ups, limit=150):
    for _at, txt in ups[:3]:
        for sent in re.split(r'(?<=[.!?])\s+', txt):
            if CUE.search(sent):
                s = re.sub(r'\s+', ' ', sent).strip()
                if len(s) > limit:
                    s = s[:limit].rsplit(' ', 1)[0] + '...'
                return s
    return ''

def first_sentence(text, limit=170):
    t = re.sub(r'\s+', ' ', text).strip()
    if not t:
        return ''
    parts = re.split(r'(?<=[.!?])\s+', t)
    s = parts[0] if parts else t
    if len(s) < 40 and len(parts) > 1:
        s = s + ' ' + parts[1]
    if len(s) > limit:
        s = s[:limit].rsplit(' ', 1)[0] + '...'
    return s

IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30))

def parse_stamp(stamp):
    # stamp like "Friday, December 25, 2026, 10:12:53 PM IST"
    try:
        base = re.sub(r'\s*IST$', '', stamp).strip()
        return datetime.datetime.strptime(base, "%A, %B %d, %Y, %I:%M:%S %p").replace(tzinfo=IST)
    except Exception:
        return None

def age_hours(stamp):
    """Asli ab ke hisaab se ghante. Pehle yahan 26 Dec ki fixed date thi - is liye har umar galat aati thi."""
    dt = parse_stamp(stamp) if stamp else None
    if not dt:
        return None
    return (datetime.datetime.now(IST) - dt).total_seconds() / 3600.0

def days_old(stamp):
    h = age_hours(stamp)
    return None if h is None else int(h // 24)

def main():
    rows, tasks, kids = load()
    kid_ids = {k['id'] for k in kids}
    ovr = json.load(open(OVR)) if os.path.exists(OVR) else {}
    # agent -> todo ids
    todo_agent = {}
    agents = []
    for a in tasks.get('task_agents', []):
        name = a.get('name') or a.get('task', '')[:40]
        linked = [t['id'] for t in a.get('linked_todos', [])]
        agents.append({
            'id': a['agent_id'],
            'name': name,
            'todos': linked,
            'last_active': a.get('last_active') or '',
            'wake': (a.get('wake_schedules') or [{}])[0].get('next_fire_at', '') if a.get('wake_schedules') else '',
            'platform': bool(a.get('platform_owned')),
        })
        for tid in linked:
            todo_agent.setdefault(tid, name)

    # Apna hi agent id bhi "live" hai - tasks list sirf sibling agents dikhati hai, is liye
    # Master ka apna todo warna "agent nahi hai" jaisa dikhne lagta hai.
    OWN_AGENT = 'agent-01MAQBD2D8SKC2FHY0ZFJMC69E'
    live_ids = {a['id'] for a in agents} | {OWN_AGENT}
    agent_name = {a['id']: a['name'] for a in agents}
    works = []
    kid_meta = {k['id']: k for k in kids}
    for r in rows:
        if r['id'] in kid_ids and r['id'] != REBUILD:
            continue
        p = parse_render(r['render'])
        ups = [(a, clean_update(b)) for a, b in p['updates']]
        last_at, last_txt = (ups[0] if ups else ('', ''))
        # Sirf wo note jo khud flag ke baare me hai (jaise "dashboard ne pakda ki 18 din se koi nahi")
        # kaam nahi hai. Aisa note umar reset nahi kar sakta - warna flag lagate hi kaam "taza" dikhne lagta hai.
        # Link/record ki marammat bhi kaam nahi hai - "link galat tha" se umar reset nahi honi chahiye.
        NOTE_ONLY = re.compile(r'dashboard ne pakda|Master dashboard|kisi ke paas nahi hai|record purana hai|link galat|link theek|sahi agent se juda|galat agent se juda', re.I)
        work_ups = [(a, t) for a, t in ups if not NOTE_ONLY.search(t)]
        work_at, work_txt = (work_ups[0] if work_ups else ('', ''))
        # agent ka naam pehle todo ke apne linked_tasks se - wo todo ka apna record hai.
        # tasks list ke linked_todos purane ho sakte hain (Idea engine par wahi galti hui thi).
        # SAARE linked agents - ek hi dikhana nudge adhura kar deta hai (Ahkam scripts par 3 jude hain).
        # linked_tasks me aisa agent ho jo ab maujood hi nahi - to us todo ko "agent chup" kehna jhooth hai.
        orphan = bool(p['linked']) and not [i for i in p['linked'] if i in live_ids]
        linked_agents = [agent_name[i] for i in p['linked'] if i in agent_name]
        agent = ' + '.join(dict.fromkeys(linked_agents)) or todo_agent.get(r['id'], '')
        # umar kaam ke aakhri asli update se - note-only update se nahi
        stamp = work_at or p.get('since', '')
        age = days_old(stamp) if stamp else None
        ageh = age_hours(stamp) if stamp else None
        stale = (age is None or age >= 28)
        forced = ovr.get(r['id'], {}).get('state', '')
        purana_haal = bool(ageh is None or ageh > 48)   # 48 ghante se koi asli update nahi
        ov0 = ovr.get(r['id'], {})
        if forced:
            state = forced
        elif ov0.get('pause'):
            # usne khud pause kiya (record me uska order likha hai) - ye "khula" nahi
            state = 'paused'
        elif re.search(r'jawab|haan|bolo|batao|poochh|faisla chahiye|tap chahiye', (ov0.get('chahiye') or ''), re.I) and purana_haal:
            # agent laga hua bhi ho, par agar agla step uska jawab hai aur haal 48h se purana hai,
            # to kaam chal nahi raha - uska jawab aana hai.
            state = 'jawab'
        elif agent and not purana_haal:
            # "chal raha" ka matlab: agent laga hua hai AUR aakhri haal 48 ghante se naya hai
            state = 'chal raha'
        elif agent and purana_haal:
            # agent zinda hai par YE todo 48 ghante se chup. Ilaaj owner par depend karta hai:
            # owner=agent -> us agent ko yaad dilao; owner=user -> uska kaam hai; owner=world -> bahar ka jawab.
            if r['owner'] == 'user':
                state = 'uske_paas'
            elif r['owner'] == 'world':
                state = 'bahar'
            else:
                state = 'chup'
        elif p['blocked']:
            # atka = record me kisi doosre kaam ka intezar likha hai (blocked_by). Purana hona atka nahi hai.
            state = 'atka'
        elif re.search(r'jawab|haan|bolo|batao|poochh|faisla chahiye|tap chahiye', (ov0.get('chahiye') or ''), re.I):
            # uska jawab aana hai - ye humara kaam nahi, uska jawab hai
            state = 'jawab'
        else:
            state = 'khula'
        if orphan:
            state = 'no_agent'
        who = 'agent nahi hai - slot ka intezaar' if orphan else (agent or ('Owner' if r['owner'] == 'user' else 'Master'))
        haal = first_sentence(last_txt, 150) if last_txt else ''
        step = next_step(ups)
        if step and haal and step[:55] == haal[:55]:
            step = ''
        # Jawab wale kaam par "aakhri update" ki umar jhooth bolti hai: agent roz note likhta hai,
        # par uska sawal hafton purana hota hai. Sawaal ki umar = sabse purana lagataar update
        # jisme sawal zinda hai (jawab milne ka zikr aane par ruk jao). Ye record ke waqt se banti hai.
        ASK = re.compile(r'jawab|tap|consent|allow|faisla|poochh|poocha|haan chahiye|bolo', re.I)
        ANS = re.compile(r'(tap|jawab|allow|consent|faisla|sign.?in)\s*(?:to\s*)?(ho gaya|mil gaya|aa gaya|kar diya)', re.I)
        sawal_at = ''
        if state == 'jawab':
            for a2, t2 in ups:
                if ANS.search(t2):
                    break
                if ASK.search(t2):
                    sawal_at = a2
        sawal_ageh = age_hours(sawal_at) if sawal_at else None
        ov = ovr.get(r['id'], {})
        kyun = ov.get('kyun', '')
        grp = ov.get('group', '')
        chahiye = ov.get('chahiye', '')
        if ov.get('step'):
            step = ov['step']
        elif not step and chahiye:
            step = chahiye
        # "chal raha" ka sakht matlab: aakhri haal 48 ghante se purana ho to wo purana haal hai
        purana_haal = bool(ageh is None or ageh > 48)

        # "Taiyar, live nahi" - wo kaam jo ban chuka hai par user ke saamne nahi gaya.
        # Ye record ke apne alfaaz se banta hai (ban gaya + test/bhejna/live baaki), apne andaaze se nahi.
        # "taiyar hai" akela jhooth bolta hai ("jawab taiyar hai"). Isliye taiyar ke saath cheez ka naam chahiye.
        BUILT = re.compile(r'ban (?:gayi|gaya|chuki|chuka)|(?:app|apk|site|video|build|page|pdf|game|shorts?|reel|fix|patch|guide)\s+(?:\w+\s+){0,2}taiyar|\btaiyar:|build ho (?:gaya|gayi)|apk ban|live ho gaya|deploy ho gaya', re.I)
        NOTLIVE = re.compile(r'test baaki|install baaki|phone par test|bhejna baaki|live nahi|deploy nahi hua|push nahi|abhi bheja nahi|nahi bheja|abhi live nahi|ship nahi|user ko dena baaki|saamne nahi|kabhi chala nahi|test karna baaki|test hona baaki|phone par kabhi', re.I)
        tail = ' '.join([t for _, t in ups[:2]] + [step or '', haal or ''])
        ready_nl = bool(BUILT.search(tail)) and bool(NOTLIVE.search(tail)) and state not in ('band', 'ruka', 'paused')
        # Kya rok raha hai - chaar hi jawab hain: mera deploy, uska haan, phone test, ya main bhool gaya.
        rok = ''
        if ready_nl:
            if re.search(r'deploy nahi hua|push nahi|deploy baaki|cap', tail, re.I):
                rok = 'mera deploy'
            elif re.search(r'haan ka intezaar|jawab nahi aaya|uske haan|uska jawab', tail, re.I):
                rok = 'uska haan'
            elif re.search(r'phone par|kabhi chala nahi|test baaki|test hona baaki', tail, re.I):
                rok = 'phone test'
            else:
                rok = 'pata nahi - record me nahi likha'
        works.append({
            'id': r['id'],
            'ready_nl': ready_nl,
            'rok': ov.get('rok', '') or rok,
            'plan': (lambda m: m.group(1) if m else '')(re.search(r'agla check\s+(\d{1,2}\s+\w+)', (step or '') + ' ' + (haal or ''), re.I)),
            'ageh': None if ageh is None else round(ageh, 1),
            'purana_haal': purana_haal,
            'agent_chup': bool(agent) and purana_haal,
            'note_only': bool(ups and not work_ups),
            'title': p['title'] or r['title'],
            'state': state,
            'who': who,
            'haal': haal,
            'kyun': kyun,
            'group': grp,
            'chahiye': chahiye,
            'note': ov.get('note', ''),
            'step': step,
            'stale': stale,
            'last': last_at,
            'age': age,
            'owner': r['owner'],
            'blocked': bool(p['blocked']),
            'has_agent': bool(agent),
            'agent_ids': [i for i in p['linked'] if i in agent_name],
            '_work_at': work_at,
            'sawal_ageh': None if sawal_ageh is None else round(sawal_ageh, 1),
        })

    # Har agent ka aakhri asli kaam (kisi bhi todo par) - chup ko do hisson me baantne ke liye:
    # "agent chal raha hai par ye todo update nahi hua" (record ki bimari) vs "agent bhi chup" (asli ruk).
    agent_last = {}
    for w in works:
        if not w['_work_at']:
            continue
        t = parse_stamp(w['_work_at'])
        for aid in w['agent_ids']:
            if t and (aid not in agent_last or t > agent_last[aid]):
                agent_last[aid] = t
    now_dt = datetime.datetime.now(IST)
    for w in works:
        if w['state'] not in ('chup', 'uske_paas', 'bahar'):
            continue
        live = [aid for aid in w['agent_ids'] if aid in agent_last
                and (now_dt - agent_last[aid]).total_seconds() < 24 * 3600]
        w['agent_live'] = bool(live)
        w['agent_live_name'] = ', '.join(agent_name.get(a, a) for a in live)
        w['agent_last_h'] = None if not w['agent_ids'] or not any(a in agent_last for a in w['agent_ids']) else round(
            min((now_dt - agent_last[a]).total_seconds() / 3600 for a in w['agent_ids'] if a in agent_last), 1)
        w['chup_kind'] = ('record' if live else ('stall' if w['agent_ids'] else 'no_agent'))

    # sort: chal raha first, then atka, then khula; inside, freshest first
    order = {'chal raha': 0, 'chup': 1, 'uske_paas': 2, 'bahar': 3, 'atka': 4, 'jawab': 5, 'paused': 6, 'ruka': 7, 'band': 8, 'khula': 9}
    works.sort(key=lambda w: (order[w['state']], w['age'] if w['age'] is not None else 999))

    # attach children list to the rebuild card
    for w in works:
        if w['id'] == REBUILD:
            w['kids'] = [{'title': kid_meta[k]['title'], 'state': 'chal raha' if todo_agent.get(k) else 'khula'} for k in kid_ids if k in kid_meta]
    counts = {k: sum(1 for w in works if w['state'] == k) for k in order}
    counts['purana_haal'] = counts['chup'] + counts['uske_paas'] + counts['bahar']
    counts['ready_nl'] = sum(1 for w in works if w['ready_nl'])
    # har state ka apna sakht matlab - aur har state me purane haal wale alag
    counts['chal_purana'] = counts['purana_haal']
    counts['khula_purana'] = sum(1 for w in works if w['state'] == 'khula' and w['purana_haal'])
    counts['atka_purana'] = sum(1 for w in works if w['state'] == 'atka' and w['purana_haal'])
    counts['koi_agent_nahi'] = sum(1 for w in works if w['state'] == 'khula')
    counts['paused'] = sum(1 for w in works if w['state'] == 'paused')
    counts['jawab'] = sum(1 for w in works if w['state'] == 'jawab')
    # --- delta vs the snapshot closest to 24h ago (fallback: oldest) ---
    import time as _t
    now = datetime.datetime.utcnow()
    os.makedirs(os.path.dirname(SNAP), exist_ok=True)
    hist = []
    if os.path.exists(SNAP):
        for line in open(SNAP):
            line = line.strip()
            if line:
                try: hist.append(json.loads(line))
                except Exception: pass
    prev = None
    best = None
    for h in hist:
        try: ts = datetime.datetime.fromisoformat(h['ts'])
        except Exception: continue
        age_h = (now - ts).total_seconds() / 3600.0
        d = abs(age_h - 24)
        if best is None or d < best:
            best, prev = d, h
    cur = {w['id']: {'s': w['state'], 't': w['title']} for w in works}
    delta = {'since': '', 'naye': [], 'badle': [], 'band_pade': []}
    if prev:
        delta['since'] = prev['ts']
        old = prev['works']
        delta['naye'] = [cur[i]['t'] for i in cur if i not in old]
        for i in cur:
            if i in old and old[i]['s'] != cur[i]['s']:
                delta['badle'].append({'t': cur[i]['t'], 'from': old[i]['s'], 'to': cur[i]['s']})
        delta['band_pade'] = [w['title'] for w in works if w['state'] in ('atka', 'ruka', 'band')]
    hist.append({'ts': now.isoformat(timespec='seconds'), 'works': cur})
    with open(SNAP, 'w') as f:
        for h in hist[-200:]:
            f.write(json.dumps(h, ensure_ascii=False) + '\n')

    data = {
        'delta': delta,
        'generated': datetime.datetime.utcnow().replace(tzinfo=datetime.timezone.utc).astimezone(datetime.timezone(datetime.timedelta(hours=5, minutes=30))).strftime('%d %b %Y, %I:%M %p IST').lstrip('0'),
        'counts': {'total': len(works), 'agents': len(agents), 'kids': len(kid_ids), **counts},
        'works': works,
        'agents': sorted(agents, key=lambda a: -len(a['todos'])),
    }
    payload = json.dumps(data, ensure_ascii=False)

    page = PAGE.replace('__DATA__', payload)
    page = page.replace('__TOTAL__', str(len(works)))
    page = page.replace('__RUN__', str(counts['chal raha']))
    page = page.replace('__STUCK__', str(counts['atka']))
    page = page.replace('__OPEN__', str(counts['khula']))
    page = page.replace('__AGENTS__', str(len(agents)))
    page = page.replace('__KIDS__', str(len(kid_ids)))
    page = page.replace('__OLD__', str(counts['purana_haal']))
    page = page.replace('__OLDRUN__', str(counts['chal_purana']))
    page = page.replace('__CHUP__', str(counts['chup']))
    page = page.replace('__USKE__', str(counts['uske_paas']))
    page = page.replace('__BAHAR__', str(counts['bahar']))
    page = page.replace('__READY__', str(counts['ready_nl']))
    page = page.replace('__PAUSED__', str(counts['paused']))
    page = page.replace('__JAWAB__', str(counts['jawab']))
    page = page.replace('__RUKA__', str(counts['ruka']))
    page = page.replace('__BAND__', str(counts['band']))
    page = page.replace('__OLDOPEN__', str(counts['khula_purana']))
    # 30 din paar karne wale chhode hue kaam - ek hi baar report
    try:
        seen = set(json.load(open(ALERT_FILE))) if os.path.exists(ALERT_FILE) else set()
    except Exception:
        seen = set()
    now30 = {w['id']: w for w in works if w['state'] == 'khula' and (w['ageh'] or 0) >= ALERT_H}
    for wid, w in now30.items():
        if wid not in seen:
            print('NAYA 30-DIN:', w['title'][:70], '|', (w['chhoda_din'] or 0), 'din |', w['who'])
    json.dump(sorted(now30), open(ALERT_FILE, 'w'))
    with open(OUT, 'w') as f:
        f.write(page)
    print('wrote', OUT, len(page), 'bytes;', len(works), 'works,', len(agents), 'agents', counts)

PAGE = r'''<!doctype html>
<html lang="hi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Master - Zama OS</title>
<meta name="description" content="Zama Master: har kaam ek jagah - kya chal raha hai, kya atka hai, agla step kya hai.">
<meta name="theme-color" content="#081712">
<meta name="robots" content="noindex">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%23081712'/%3E%3Ctext x='16' y='22' font-family='sans-serif' font-size='18' font-weight='700' fill='%235b8cff' text-anchor='middle'%3EZ%3C/text%3E%3C/svg%3E">
<style>
  :root{
    --bg:#081712; --card:#0d211a; --card2:#102a21; --line:#1b3529; --text:#eef5f1; --dim:#95ada2;
    --gold:#e8c06a; --blue:#5b8cff; --green:#4ade80; --red:#f87171; --amber:#fbbf24;
  }
  *{box-sizing:border-box}
  html,body{margin:0;padding:0;background:var(--bg);color:var(--text)}
  body{font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased;padding:0 16px 56px}
  .wrap{max-width:760px;margin:0 auto}
  header{display:flex;align-items:center;justify-content:space-between;padding:18px 0 6px}
  .brand{display:flex;align-items:center;gap:10px;font-weight:700;letter-spacing:.2px}
  .dot{width:26px;height:26px;border-radius:8px;background:#0f2b21;border:1px solid var(--line);display:grid;place-items:center;color:var(--blue);font-size:14px}
  a{color:var(--blue);text-decoration:none}
  h1{font-size:26px;line-height:1.2;margin:10px 0 6px;letter-spacing:-.4px}
  .sub{color:var(--dim);font-size:14.5px;margin:0 0 16px}
  .stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:0 0 16px}
  .stat{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px 12px}
  .stat b{display:block;font-size:20px;line-height:1.1}
  .stat span{font-size:11.5px;color:var(--dim);text-transform:uppercase;letter-spacing:.6px}
  .toolbar{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 14px}
  .toolbar input{flex:1 1 220px;background:var(--card);border:1px solid var(--line);color:var(--text);border-radius:10px;padding:10px 12px;font-size:15px}
  .toolbar input::placeholder{color:#6d8479}
  .chip{background:var(--card);border:1px solid var(--line);color:var(--dim);border-radius:999px;padding:8px 12px;font-size:13px;cursor:pointer}
  .chip.on{background:#123528;border-color:#2b6a4d;color:var(--text)}
  .card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:13px 14px;margin:0 0 10px}
  .row1{display:flex;gap:8px;align-items:flex-start;justify-content:space-between}
  .title{font-weight:600;font-size:15.5px;line-height:1.35}
  .badge{font-size:11px;padding:3px 8px;border-radius:999px;white-space:nowrap;border:1px solid}
  .b-run{color:#8ff0b6;border-color:#2b6a4d;background:#0f2a20}
  .b-stuck{color:#ffc9c9;border-color:#6a2b2b;background:#2a0f0f}
  .b-open{color:#cfe0d8;border-color:#2a3f36;background:#0f211b}
  .b-pause{color:#ffe1a8;border-color:#6a5326;background:#2a2110}
  .b-jawab{color:#bcd4ff;border-color:#2a3f7a;background:#101a2a}
  .meta{display:flex;gap:12px;flex-wrap:wrap;font-size:12.5px;color:var(--dim);margin-top:6px}
  .step{margin-top:8px;font-size:14px;color:#d7e6de}
  .step b{color:var(--gold);font-weight:600}
  .haal{margin-top:6px;font-size:13.5px;color:#b9cdc4}
  .kyun{margin-top:6px;font-size:13.5px;color:#f0d9a8}
  .stale{color:var(--amber);font-size:12px}
  .defs{margin:0 0 14px;font-size:13px;color:var(--dim)}
  .defs summary{cursor:pointer;color:var(--gold)}
  .defs p{margin:8px 0 0;line-height:1.7}
  .chhoda{color:#ff9c9c;font-size:12px;border:1px solid #6a2b2b;background:#2a0f0f;border-radius:999px;padding:1px 8px}
  .grp{color:#9ecbff;font-size:12px;border:1px solid #2a3f7a;border-radius:999px;padding:1px 7px}
  .kids{margin-top:9px;font-size:13.5px;color:#b9cdc4}
  .kids summary{cursor:pointer;color:var(--gold)}
  .kids ul{margin:8px 0 0;padding-left:18px}
  .kids li{margin:3px 0}
  h2{font-size:17px;margin:26px 0 10px}
  .agent{display:flex;gap:10px;align-items:center;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin:0 0 8px;font-size:14px}
  .agent .n{flex:1;min-width:0}
  .agent .n span{display:block;color:var(--dim);font-size:12px}
  .cnt{color:var(--gold);font-size:13px;white-space:nowrap}
  footer{margin-top:26px;padding-top:14px;border-top:1px solid var(--line);font-size:13px;color:var(--dim);display:flex;gap:12px;flex-wrap:wrap}
  footer a{color:inherit}
  .empty{color:var(--dim);font-size:14px;padding:14px 0}
  @media(max-width:480px){.stats{grid-template-columns:repeat(2,1fr)}h1{font-size:23px}}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div class="brand"><div class="dot">Z</div> Zama OS</div>
    <a href="/">Wapas</a>
  </header>

  <h1>Master</h1>
  <p class="sub">__TOTAL__ kaam. <b>Chal rahe __RUN__</b> (agent laga hai aur haal 48 ghante me naya). <b>Agent chup __CHUP__</b> (agent zinda hai par ye todo 48 ghante se chup). <b>Uske paas __USKE__</b> (uska haath chahiye). <b>Bahar ke paas __BAHAR__</b> (bahar ka jawab chahiye). <b>Khule __OPEN__</b>. <b>Usne pause kiye __PAUSED__</b>. <b>Jawab aana hai __JAWAB__</b>. Ruke __RUKA__, band __BAND__.</p>
  <details class="defs"><summary>Matlab kya hai? (?)</summary>
    <p><b>Chal raha</b> - koi agent laga hua hai aur aakhri haal 48 ghante se naya hai.<br>
    <b>Agent chup</b> - 48 ghante se is todo par kuch nahi likha. Har card par likha hai ki agent khud kahin aur kaam kar raha hai (sirf ye todo update nahi hua - record ki bimari) ya agent bhi chup hai (asli ruk).<br>
    <b>Jawab aana hai</b> - card par "sawal kitna purana" likha hai; "aakhri update" ki umar us par jhooth bolti hai, kyunki agent roz note likhta rehta hai.<br>
    <b>Khula</b> - kisi agent ka naam nahi juda aur record me koi intezar bhi nahi.<br>
    <b>Usne pause kiya</b> - usne khud kaha "abhi rehne do"; uske bulane par chalega, apne aap nahi.<br>
    <b>Jawab aana hai</b> - kaam humare paas nahi, uska jawab aana hai.<br>
    <b>Atka</b> - record me kisi doosre kaam ka intezar likha hai (blocked_by).<br>
    <b>Ruka</b> - owner ne khud kaha "abhi nahi". <b>Band</b> - owner ne khud band kiya.<br>
    Zama City rebuild ke neeche __KIDS__ purane kaam jud gaye hain.</p>
  </details>

  <div class="stats">
    <div class="stat"><b>__TOTAL__</b><span>Kul kaam</span></div>
    <div class="stat"><b style="color:var(--green)">__RUN__</b><span>Chal rahe</span></div>
    <div class="stat"><b style="color:var(--amber)">__CHUP__</b><span>Agent chup</span></div>
    <div class="stat"><b style="color:var(--blue)">__USKE__</b><span>Uske paas</span></div>
    <div class="stat"><b>__BAHAR__</b><span>Bahar ke paas</span></div>
    <div class="stat"><b style="color:var(--green)">__READY__</b><span>Taiyar, live nahi</span></div>
    <div class="stat"><b style="color:var(--red)">__STUCK__</b><span>Atke</span></div>
    <div class="stat"><b>__OPEN__</b><span>Khule</span></div>
    <div class="stat"><b style="color:var(--amber)">__PAUSED__</b><span>Usne pause kiya</span></div>
    <div class="stat"><b style="color:var(--blue)">__JAWAB__</b><span>Jawab aana hai</span></div>
  </div>

  <div class="toolbar">
    <input id="q" type="search" placeholder="Kaam dhundo... (jaise library, jarvis, apk)">
    <button class="chip on" data-f="all">Sab</button>
    <button class="chip" data-f="chal raha">Chal rahe</button>
    <button class="chip" data-f="chup">Agent chup</button>
    <button class="chip" data-f="uske_paas">Uske paas</button>
    <button class="chip" data-f="bahar">Bahar ke paas</button>
    <button class="chip" data-f="ready_nl">Taiyar, live nahi</button>
    <button class="chip" data-f="atka">Atke</button>
    <button class="chip" data-f="khula">Khule</button>
    <button class="chip" data-f="khula_purana">Khule + purana haal</button>
    <button class="chip" data-f="paused">Usne pause kiya</button>
    <button class="chip" data-f="jawab">Jawab aana hai</button>
    <button class="chip" data-f="ruka">Ruke (owner ne roka)</button>
    <button class="chip" data-f="band">Band (owner ne band kiya)</button>
    <button class="chip" data-f="purana">Purane (V1)</button>
  </div>

  <div id="list"></div>

  <h2>Kaun kar raha hai</h2>
  <div id="agents"></div>

  <footer>
    <span id="stamp"></span>
    <a href="/">Home</a><a href="/privacy.html">Privacy</a><a href="/contact.html">Contact</a>
  </footer>
</div>

<script>
const DATA = __DATA__;
const list = document.getElementById('list');
const agentsBox = document.getElementById('agents');
let filter = 'all', q = '';

function badge(s){
  const cls = s==='chal raha' ? 'b-run' : ((s==='chup'||s==='paused'||s==='ruka'||s==='band') ? 'b-pause' : (s==='uske_paas' ? 'b-jawab' : (s==='atka' ? 'b-stuck' : (s==='jawab' ? 'b-jawab' : 'b-open'))));
  return `<span class="badge ${cls}">${s}</span>`;
}
function ago(d){
  if(d===null||d===undefined) return 'koi update nahi';
  if(d<=0) return 'aaj update';
  if(d===1) return 'kal update';
  return d+' din pehle update';
}
function waitTxt(w){
  if(w.state!=='jawab') return '';
  const h = Math.max(w.sawal_ageh||0, w.ageh||0);
  const t = h>=48 ? Math.round(h/24)+' din' : Math.round(h)+' ghante';
  return `<span class="stale">sawal ${t} purana</span>`;
}
function chupTxt(w){
  if(w.state!=='chup' && w.state!=='uske_paas' && w.state!=='bahar') return '';
  if(w.chup_kind==='record'){ const h=w.agent_last_h||0; return `<span class="stale">agent chal raha hai (${h<1?'abhi':Math.round(h)+'h pehle'} kaam kiya) - sirf ye todo update nahi hua</span>`; }
  if(w.chup_kind==='stall') return `<span class="stale">agent bhi chup (${Math.round(w.agent_last_h||0)}h)</span>`;
  return '';
}
function render(){
  const rows = DATA.works.filter(w=>{
    if(filter==='purana'){ if(w.group!=='purana') return false; }
    else if(filter==='chup'){ if(w.state!=='chup') return false; }
    else if(filter==='uske_paas'){ if(w.state!=='uske_paas') return false; }
    else if(filter==='bahar'){ if(w.state!=='bahar') return false; }
    else if(filter==='ready_nl'){ if(!w.ready_nl) return false; }
    else if(filter==='purana_haal'){ if(!w.purana_haal) return false; }
    else if(filter==='khula_purana'){ if(!(w.state==='khula'&&w.purana_haal)) return false; }
    else if(filter==='paused'){ if(w.state!=='paused') return false; }
    else if(filter==='jawab'){ if(w.state!=='jawab') return false; }
    else if(filter!=='all' && w.state!==filter) return false;
    if(!q) return true;
    return (w.title+' '+w.step+' '+w.haal+' '+w.who).toLowerCase().includes(q);
  });
  if(!rows.length){ list.innerHTML = '<div class="empty">Is filter me kuch nahi mila.</div>'; return; }
  list.innerHTML = rows.map(w=>`
    <div class="card">
      <div class="row1"><div class="title">${esc(w.title)}</div>${badge(w.state)}</div>
      <div class="meta"><span>Kaun: ${esc(w.who)}</span><span>${ago(w.age)}</span>${waitTxt(w)}${chupTxt(w)}${w.ready_nl?'<span class="stale">ban chuka, live nahi</span>':''}${(w.purana_haal)?'<span class="stale">purana haal</span>':''}${w.group==='purana'?'<span class="grp">purana kaam - rebuild me</span>':''}${w.stale?'<span class="stale">28 din se chhua nahi</span>':''}</div>
      ${w.haal?`<div class="haal">Aakhri haal: ${esc(w.haal)}</div>`:''}
      ${w.kyun?`<div class="kyun"><b>Kyun atka:</b> ${esc(w.kyun)}</div>`:''}
      ${w.note?`<div class="kyun"><b>Faisla:</b> ${esc(w.note)}</div>`:''}
      ${w.ready_nl?`<div class="kyun"><b>Kya rok raha hai:</b> ${esc(w.rok)}</div>`:''}
      <div class="step"><b>Agla step:</b> ${w.step?esc(w.step):'abhi likha nahi - Master tay karega'}</div>
      ${w.kids?`<details class="kids"><summary>${w.kids.length} andar ke kaam (rebuild ke neeche)</summary><ul>${w.kids.map(k=>`<li>${esc(k.title)}</li>`).join('')}</ul></details>`:''}
    </div>`).join('');
}
function esc(s){return (s||'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));}
document.getElementById('q').addEventListener('input', e=>{ q = e.target.value.trim().toLowerCase(); render(); });
document.querySelectorAll('.chip').forEach(c=>c.addEventListener('click',()=>{
  document.querySelectorAll('.chip').forEach(x=>x.classList.remove('on'));
  c.classList.add('on'); filter = c.dataset.f; render();
}));
agentsBox.innerHTML = DATA.agents.map(a=>`
  <div class="agent"><div class="n">${esc(a.name)}<span>${a.todos.length} kaam ${a.last_active?('· aakhri baar '+esc(String(a.last_active).slice(0,25))):''}</span></div><div class="cnt">${a.todos.length}</div></div>
`).join('');
document.getElementById('stamp').textContent = 'List bani: ' + DATA.generated;
render();
</script>
</body>
</html>
'''

if __name__ == '__main__':
    main()
