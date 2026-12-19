#!/usr/bin/env python3
"""Export the public part of the old phpBB whisky forum into static JSON for the site.

Usage: python3 tools/export.py --host localhost --db phpbb_local --user root [--password ...] [--out data]

Only publicly readable forums are exported (guests had read access). Never exported:
e-mails, IPs, passwords, private messages, hidden forums, profile details.
"""
import argparse
import json
import re
import shutil
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from datetime import datetime, timezone
from html import escape
from pathlib import Path

import pymysql

# Forums guests could NOT read (confirmed by Martin) - never exported.
HIDDEN_FORUMS = {36, 50, 51, 54, 65, 66}
# Link-only forums pointing to the old PHP lists.
LINK_FORUMS = {33, 45}
# Topics whose [recenze] blocks were only demos/tests of the tag syntax.
DEMO_REVIEW_TOPICS = {181, 190, 632, 1107}
# The tutorial topic is kept, but its example reviews are not real reviews.
DEMO_REVIEW_TOPICS |= {651}
GUEST_ID = 1

# Flavour families for the "flavour wheel" views (Czech word stems).
FLAVOURS = [
    ('Ovoce', r'ovoc|jabl|hrušk|brosk|meruň|švestk|třešn|malin|jahod|ananas|banán|mang|hrozn|rozin|fík|datl|rybíz|borůvk'),
    ('Citrusy', r'citr|pomeranč|grep|limet'),
    ('Sladké', r'vanil|karamel|\bmed|medov|toffee|cukr|sladk|nasládl|marcipán|sirup'),
    ('Čokoláda a káva', r'čokolád|kakao|káv'),
    ('Dřevo a dub', r'dřev|\bdub'),
    ('Koření', r'kořen|pepř|skořic|hřebíč|zázvor|muškát|anýz|pikant'),
    ('Kouř a rašelina', r'kouř|rašelin|uzen|popel|dehet|jód|ohniš'),
    ('Moře a sůl', r'moř|\bsůl|slan|řas'),
    ('Ořechy', r'ořech|mandl|lískov'),
    ('Květiny a byliny', r'květ|bylin|tráv|vřes|seno|heřmán'),
    ('Sherry a víno', r'sherry|víno|vinn|portsk'),
    ('Obilí a pečivo', r'slad(?!k|š|ič)|obil|sušenk|pečiv|chleb|cereál'),
]
FLAVOUR_RE = [re.compile(rx) for _, rx in FLAVOURS]

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")

SMILIES = {
    ':D': '😄', ':-D': '😄', ':grin:': '😄', ':)': '🙂', ':-)': '🙂', ':smile:': '🙂',
    ';)': '😉', ';-)': '😉', ':wink:': '😉', ':(': '🙁', ':-(': '🙁', ':sad:': '🙁',
    ':o': '😮', ':-o': '😮', ':eek:': '😮', ':shock:': '😲', ':?': '😕', ':-?': '😕',
    ':???:': '😕', '8-)': '😎', ':cool:': '😎', ':lol:': '😆', ':x': '😠', ':-x': '😠',
    ':mad:': '😠', ':P': '😛', ':-P': '😛', ':razz:': '😛', ':oops:': '😳', ':cry:': '😢',
    ':evil:': '😈', ':twisted:': '😈', ':roll:': '🙄', ':!:': '❗', ':?:': '❓',
    ':idea:': '💡', ':arrow:': '➡️', ':|': '😐', ':-|': '😐', ':mrgreen:': '😁',
    ':geek:': '🤓', ':ugeek:': '🤓',
}

REVIEW_FIELDS = {'aroma', 'chut', 'dozvuk', 'shrnuti'}
REVIEW_META = {'wb', 'wol', 'www', 'barva', 'alkohol', 'body'}


def ts(x):
    return datetime.fromtimestamp(x, tz=timezone.utc)


def scrub(text):
    return EMAIL_RE.sub('[e-mail skryt]', text or '')


def safe_url(u):
    u = (u or '').strip()
    if re.match(r'^(https?:)?//', u, re.I):
        return u if not u.startswith('//') else 'https:' + u
    if re.match(r'^www\.', u, re.I):
        return 'http://' + u
    return None


class Renderer:
    """Turns phpBB s9e XML into a small, safe HTML subset and pulls out reviews."""

    def __init__(self):
        self.reviews = []
        self.quotes = []

    def text_of(self, el):
        """Plain text of an element, without the [tag] markers."""
        out = []
        if el.text:
            out.append(el.text)
        for ch in el:
            if ch.tag not in ('s', 'e'):
                if ch.tag == 'br':
                    out.append('\n')
                elif ch.tag == 'E':
                    out.append(SMILIES.get(ch.text or '', ch.text or ''))
                else:
                    out.append(self.text_of(ch))
            if ch.tail:
                out.append(ch.tail)
        return scrub(''.join(out))

    def children(self, el):
        out = [escape(scrub(el.text or ''))]
        for ch in el:
            out.append(self.node(ch))
            out.append(escape(scrub(ch.tail or '')))
        return ''.join(out)

    def node(self, el):
        t = el.tag
        if t in ('s', 'e'):
            return ''
        if t == 'br':
            return '<br>'
        simple = {'B': 'strong', 'I': 'em', 'U': 'u', 'S': 'del', 'LI': 'li', 'TR': 'tr',
                  'TABLE': 'table', 'CODE': 'pre', 'p': 'p'}
        if t in simple:
            h = simple[t]
            return f'<{h}>{self.children(el)}</{h}>'
        if t == 'LIST':
            h = 'ol' if el.get('type') in ('decimal', '1', 'a', 'A', 'i') else 'ul'
            return f'<{h}>{self.children(el)}</{h}>'
        if t in ('TD', 'TDC'):
            return f'<td>{self.children(el)}</td>'
        if t == 'HR':
            return '<hr>'
        if t == 'E':
            return escape(SMILIES.get(el.text or '', el.text or ''))
        if t == 'EMOJI':
            try:
                return ''.join(chr(int(c, 16)) for c in (el.get('seq') or '').split('-'))
            except ValueError:
                return ''
        if t == 'EMAIL':
            return '[e-mail skryt]'
        if t == 'QUOTE':
            a = el.get('author')
            if a:
                self.quotes.append(a.strip())
            head = f'<cite>{escape(a)} napsal:</cite>' if a else ''
            return f'<blockquote>{head}{self.children(el)}</blockquote>'
        if t == 'URL':
            u = safe_url(el.get('url'))
            inner = self.children(el)
            if u:
                return f'<a href="{escape(u)}" rel="nofollow noopener" target="_blank">{inner}</a>'
            return inner
        if t == 'LINK_TEXT':
            return escape(el.get('text') or self.text_of(el))
        if t == 'IMG':
            u = safe_url(el.get('src'))
            if not u:
                return ''
            return f'<img loading="lazy" src="{escape(u)}" alt="" class="ext">'
        if t == 'ATTACHMENT':
            return f'<span class="att">📎 {escape(el.get("filename") or "příloha")}</span>'
        if t == 'YOUTUBE':
            vid = re.sub(r'[^A-Za-z0-9_-]', '', el.get('content') or el.get('id') or self.text_of(el))
            return f'<a class="yt" href="https://www.youtube.com/watch?v={vid}" target="_blank" rel="noopener">▶ YouTube video</a>'
        if t in ('VIMEO', 'INSTAGRAM', 'VINE', 'GIPHY'):
            txt = self.text_of(el).strip()
            u = safe_url(txt)
            return f'<a href="{escape(u)}" target="_blank" rel="noopener">{t.title()}</a>' if u else escape(txt)
        if t in ('SIZE', 'COLOR', 'COUNTDOWN', 'TAB', 'HEUREKA', 'WINNERS', 'TEST', 'r', 't'):
            return self.children(el)
        if t == 'RECENZE':
            return self.review(el)
        # review tags outside [recenze] or unknown tags: render the inner text
        return self.children(el)

    def review(self, el):
        r = {'title': (el.get('recenze') or '').strip(), 'fields': {}, 'parts': {}, 'custom': []}
        rows = []
        for ch in el:
            tag = ch.tag.lower()
            if tag in ('s', 'e', 'br'):
                continue
            val = self.text_of(ch).strip()
            if tag in REVIEW_FIELDS:
                part_score = ch.get(tag)
                if part_score is None:
                    m = ch.find('s')
                    mm = re.match(r'\[\w+=([^\]]+)\]', (m.text if m is not None else '') or '')
                    part_score = mm.group(1) if mm else None
                r['parts'][tag] = val
                if part_score:
                    r['parts'][tag + '_body'] = part_score.strip()
                rows.append((tag, val, part_score, ch))
            elif tag in REVIEW_META:
                r['fields'][tag] = val
                rows.append((tag, val, None, ch))
            elif tag == 'vlastni':
                name = (ch.get('vlastni') or '').strip() or 'Poznámka'
                r['custom'].append([name, val])
                rows.append(('vlastni', val, name, ch))
            # bodiky and anything else are ignored as review data
        self.reviews.append(r)
        return render_review_html(r, rows, self)


LABELS = {'aroma': 'Aroma', 'chut': 'Chuť', 'dozvuk': 'Dozvuk', 'shrnuti': 'Shrnutí',
          'body': 'Body', 'barva': 'Barva', 'alkohol': 'Alkohol', 'wb': 'WhiskyBase',
          'wol': 'WhiskyOnline', 'www': 'Web'}


def render_review_html(r, rows, rnd):
    out = ['<div class="review">']
    if r['title']:
        out.append(f'<div class="review-title">{escape(r["title"])}</div>')
    out.append('<dl>')
    for tag, val, extra, el in rows:
        if tag == 'vlastni':
            label, body = extra, rnd.children(el)
        elif tag == 'wb':
            wid = re.sub(r'\D', '', val)
            label = LABELS[tag]
            body = (f'<a href="https://www.whiskybase.com/whiskies/whisky/{wid}" target="_blank" rel="noopener">#{wid}</a>'
                    if wid else escape(val))
        elif tag == 'www':
            u = safe_url(val)
            label = LABELS[tag]
            body = f'<a href="{escape(u)}" target="_blank" rel="nofollow noopener">{escape(val)}</a>' if u else escape(val)
        elif tag == 'wol':
            label, body = LABELS[tag], escape(val)
        elif tag == 'alkohol':
            label, body = LABELS[tag], escape(val) + (' %' if val and '%' not in val else '')
        elif tag == 'barva':
            label = LABELS[tag]
            body = f'<span class="swatch" data-c="{escape(val)}"></span> {escape(val)}'
        else:
            label = LABELS.get(tag, tag)
            body = rnd.children(el)
            if extra:
                label += f' <span class="part-score">{escape(extra)}</span>'
        out.append(f'<dt>{label}</dt><dd>{body}</dd>')
    out.append('</dl></div>')
    return ''.join(out)


def to_num(s):
    if s is None:
        return None
    m = re.search(r'-?\d+(?:[.,]\d+)?', s)
    return float(m.group(0).replace(',', '.')) if m else None


def flav_mask(text):
    return sum(1 << i for i, rx in enumerate(FLAVOUR_RE) if rx.search(text))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--host', default='localhost')
    ap.add_argument('--db', default='phpbb_local')
    ap.add_argument('--user', default='root')
    ap.add_argument('--password', default='')
    ap.add_argument('--socket', default=None)
    ap.add_argument('--out', default='data')
    a = ap.parse_args()

    con = pymysql.connect(host=a.host, user=a.user, password=a.password, database=a.db,
                          unix_socket=a.socket, charset='utf8mb4')
    cur = con.cursor()
    out = Path(a.out)
    if (out / 't').exists():
        shutil.rmtree(out / 't')
    (out / 't').mkdir(parents=True, exist_ok=True)

    cur.execute('SELECT forum_id, parent_id, left_id, forum_name, forum_desc, forum_type FROM phpbb_forums ORDER BY left_id')
    forums = {}
    for fid, parent, left, name, desc, ftype in cur.fetchall():
        if fid in HIDDEN_FORUMS or fid in LINK_FORUMS:
            continue
        forums[fid] = {'id': fid, 'parent': parent or None, 'order': left, 'name': name,
                       'desc': re.sub(r'<[^>]+>', '', desc or '').strip(), 'cat': ftype == 0}
    # section of each forum: whisky / spirits / general
    def root_of(fid):
        while forums[fid]['parent'] in forums:
            fid = forums[fid]['parent']
        return fid
    for f in forums.values():
        r = root_of(f['id'])
        f['section'] = {1: 'whisky', 28: 'spirits', 3: 'general', 4: 'general', 27: 'general'}.get(r, 'general')

    # users: real accounts keyed by id, deleted accounts by "g:" + name
    cur.execute('SELECT user_id, username, user_regdate, user_rank, user_type FROM phpbb_users')
    accounts = {uid: (name, reg, rank, typ) for uid, name, reg, rank, typ in cur.fetchall()}
    cur.execute('SELECT rank_id, rank_title, rank_image, rank_special, rank_min FROM phpbb_ranks')
    ranks = {r[0]: {'title': r[1], 'image': r[2]} for r in cur.fetchall()}
    normal_ranks = sorted([r for r in ranks.items() if r[0] in (3, 4, 5, 6)], key=lambda x: x[0])

    cur.execute('SELECT topic_id, forum_id, topic_title, topic_time, topic_poster, topic_first_poster_name, '
                'topic_views FROM phpbb_topics WHERE topic_visibility=1')
    topics = {}
    for tid, fid, title, ttime, poster, fpname, views in cur.fetchall():
        if fid not in forums:
            continue
        topics[tid] = {'id': tid, 'f': fid, 'title': title, 'views': views, 'n': 0, 'rv': 0}

    cur.execute('SELECT post_id, topic_id, poster_id, post_username, post_time, post_text FROM phpbb_posts '
                'WHERE post_visibility=1 ORDER BY post_time, post_id')
    users = {}
    def user_key(pid, pname):
        if pid == GUEST_ID or pid not in accounts:
            return 'g:' + (pname or 'Host').strip()
        return str(pid)

    posts_by_topic = defaultdict(list)
    reviews = []
    monthly = defaultdict(Counter)        # user -> month -> posts
    forum_monthly = defaultdict(Counter)  # section -> month -> posts
    heat = [[0] * 24 for _ in range(7)]
    user_hours = defaultdict(lambda: [0] * 24)
    words = Counter()
    quotes = Counter()
    days = Counter()
    post_times = defaultdict(list)
    quiz = []
    for post_id, tid, pid, pname, ptime, text in cur.fetchall():
        if tid not in topics:
            continue
        uk = user_key(pid, pname)
        u = users.get(uk)
        if not u:
            if uk.startswith('g:'):
                u = {'id': uk, 'name': uk[2:], 'deleted': True}
            else:
                name, reg, rank, typ = accounts[pid]
                u = {'id': uk, 'name': name, 'deleted': False, 'reg': reg, 'rank': rank}
            u.update({'posts': 0, 'reviews': 0, 'first': ptime, 'last': ptime, 'topics': set(), 'chars': 0})
            users[uk] = u
        u['posts'] += 1
        u['last'] = ptime
        u['topics'].add(tid)
        d = ts(ptime)
        month = d.strftime('%Y-%m')
        monthly[uk][month] += 1
        forum_monthly[forums[topics[tid]['f']]['section']][month] += 1
        # Prague local time is close enough to UTC+1 for a fun heatmap
        local = datetime.fromtimestamp(ptime + 3600, tz=timezone.utc)
        heat[local.weekday()][local.hour] += 1
        user_hours[uk][local.hour] += 1

        rnd = Renderer()
        try:
            root = ET.fromstring(text)
            html = rnd.node(root)
        except ET.ParseError:
            html = escape(scrub(re.sub(r'<[^>]+>', '', text)))
        plain_len = len(re.sub(r'<[^>]+>', '', html))
        u['chars'] += plain_len
        for qa in rnd.quotes:
            quotes[(uk, qa.lower())] += 1
        days[local.strftime('%Y-%m-%d')] += 1
        post_times[uk].append(ptime)
        topics[tid]['n'] += 1
        t = topics[tid]
        t.setdefault('first', ptime)
        t['last'] = ptime
        t.setdefault('by', uk)
        posts_by_topic[tid].append({'id': post_id, 'u': uk, 't': ptime, 'h': html})

        for i, r in enumerate(rnd.reviews if tid not in DEMO_REVIEW_TOPICS else []):
            f = r['fields']
            rv = {
                'id': post_id if i == 0 else f'{post_id}-{i}',
                'p': post_id, 't': tid, 'f': t['f'], 'u': uk, 'time': ptime,
                'name': r['title'] or t['title'],
                'abv': to_num(f.get('alkohol')),
                'color': to_num(f.get('barva')),
                'score': f.get('body') or None,
                'wb': re.sub(r'\D', '', f.get('wb', '')) or None,
                'len': sum(len(v) for v in r['parts'].values()),
                'aroma': r['parts'].get('aroma', '')[:160],
                'fl': flav_mask(' '.join(r['parts'].get(k, '') for k in ('aroma', 'chut', 'dozvuk')).lower()),
            }
            reviews.append(rv)
            pa, pc, pd = (r['parts'].get(k, '').strip() for k in ('aroma', 'chut', 'dozvuk'))
            if len(pa) >= 25 and len(pc) >= 15:
                quiz.append([rv['id'], pa[:260], pc[:220], pd[:180]])
            u['reviews'] += 1
            t['rv'] += 1
            for k in ('aroma', 'chut', 'dozvuk'):
                for w in re.findall(r'[a-záčďéěíňóřšťúůýž]{4,}', r['parts'].get(k, '').lower()):
                    words[w] += 1

    # per-user relative score: percentile within that reviewer's own numeric scores
    by_user = defaultdict(list)
    for rv in reviews:
        n = to_num(rv['score'])
        if n is not None:
            by_user[rv['u']].append(n)
    for rv in reviews:
        n = to_num(rv['score'])
        vals = by_user.get(rv['u'], [])
        if n is not None and len(vals) >= 10:
            below = sum(1 for v in vals if v < n)
            equal = sum(1 for v in vals if v == n)
            rv['rel'] = round(100 * (below + 0.5 * equal) / len(vals))

    # write topic files
    for tid, plist in posts_by_topic.items():
        (out / 't' / f'{tid}.json').write_text(json.dumps(plist, ensure_ascii=False, separators=(',', ':')))

    def rank_for(u):
        if u.get('deleted'):
            return None
        r = u.get('rank')
        if r and r in ranks:
            return ranks[r]
        best = None
        for rid, rk in normal_ranks:
            best = rk if u['posts'] >= {3: 0, 4: 50, 5: 250, 6: 1000}[rid] else best
        return best

    user_list = []
    for u in sorted(users.values(), key=lambda x: -x['posts']):
        rk = rank_for(u)
        user_list.append({
            'id': u['id'], 'name': u['name'], 'deleted': u['deleted'], 'posts': u['posts'],
            'reviews': u['reviews'], 'first': u['first'], 'last': u['last'], 'reg': u.get('reg'),
            'topics': len(u['topics']), 'chars': u['chars'],
            'rank': rk['title'] if rk else None, 'rankImg': rk['image'] if rk else None,
        })

    forum_list = []
    for f in sorted(forums.values(), key=lambda x: x['order']):
        ts_ = [t for t in topics.values() if t['f'] == f['id']]
        forum_list.append({**f, 'topics': len(ts_), 'posts': sum(t['n'] for t in ts_),
                           'reviews': sum(t['rv'] for t in ts_)})
    topic_list = [{'id': t['id'], 'f': t['f'], 'title': t['title'], 'n': t['n'], 'rv': t['rv'],
                   'first': t.get('first'), 'last': t.get('last'), 'by': t.get('by'), 'views': t['views']}
                  for t in topics.values() if t['n']]

    by_name = {}
    for u in users.values():
        by_name.setdefault(u['name'].lower(), u['id'])
    quote_edges = Counter()
    for (src, name), n in quotes.items():
        dst = by_name.get(name)
        if dst and dst != src:
            quote_edges[(src, dst)] += n
    gaps = []
    for uk, tl in post_times.items():
        if len(tl) < 20:
            continue
        best = max(((b - a, a, b) for a, b in zip(tl, tl[1:])), default=None)
        if best:
            gaps.append([uk, round(best[0] / 86400), best[1], best[2]])
    gaps.sort(key=lambda g: -g[1])

    months = sorted({m for c in monthly.values() for m in c})
    stats = {
        'months': months,
        'userMonthly': {uk: [c.get(m, 0) for m in months] for uk, c in monthly.items()
                        if sum(c.values()) >= 20},
        'sectionMonthly': {s: [c.get(m, 0) for m in months] for s, c in forum_monthly.items()},
        'heat': heat,
        'userHours': {uk: h for uk, h in user_hours.items() if sum(h) >= 100},
        'words': words.most_common(200),
        'flavours': [n for n, _ in FLAVOURS],
        'quotes': [[a, b, n] for (a, b), n in quote_edges.most_common(400)],
        'days': days.most_common(15),
        'gaps': gaps[:15],
        'generated': datetime.now(timezone.utc).isoformat(timespec='seconds'),
    }

    def dump(name, obj):
        (out / name).write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':')))

    dump('forums.json', forum_list)
    dump('users.json', user_list)
    dump('topics.json', topic_list)
    dump('reviews.json', reviews)
    dump('quiz.json', quiz)
    dump('stats.json', stats)
    # post id -> topic id, used by 404.html to redirect old viewtopic.php?p= links
    dump('postmap.json', {p['id']: tid for tid, pl in posts_by_topic.items() for p in pl})
    print(f'forums={len(forum_list)} topics={len(topic_list)} users={len(user_list)} '
          f'posts={sum(len(v) for v in posts_by_topic.values())} reviews={len(reviews)}')


if __name__ == '__main__':
    main()
