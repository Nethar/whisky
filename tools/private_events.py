"""Convert the old standalone sites (Hradecké degustace, Bratrstvo rašeliny) into data/akce.json.
Usage: python3 tools/private_events.py HKDEGU_DIR BRATRSTVO_WEB_DIR OUT_JSON
"""
import re, sys, json, html
from bs4 import BeautifulSoup

PEOPLE_PHOTOS = set()  # Martin 2026-12-20: the old sites were public, keep all photos

def txt(s): return re.sub(r'\s+', ' ', html.unescape(s)).strip()

def lines(p):
    """split a <p> into text lines on <br>, keeping first link per line"""
    out = []; cur = []; link = None
    for el in p.children:
        if getattr(el, 'name', None) == 'br':
            out.append((txt(''.join(cur)), link)); cur = []; link = None
        elif getattr(el, 'name', None) == 'img':
            continue
        else:
            s = el.get_text() if hasattr(el, 'get_text') else str(el)
            if getattr(el, 'name', None) == 'a' and not link: link = el.get('href')
            if getattr(el, 'name', None) and el.find('a') and not link: link = el.find('a').get('href')
            cur.append(s)
    out.append((txt(''.join(cur)), link))
    return [(t, l) for t, l in out if t]

def num(s):
    s = s.replace(',', '.').replace('°C', '').replace('\xa0', ' ').strip()
    try: return float(s)
    except ValueError: return None

def wbid(u):
    m = re.search(r'whisky/(\d+)', u or ''); return int(m.group(1)) if m else None

def hk(dirn):
    raw = open(dirn + '/index.html', encoding='utf-8').read()
    chunks = re.split(r'(?=<section id=")', raw)
    secs = {}
    for c in chunks:
        m = re.match(r'<section id="([^"]+)"', c)
        if m: secs[m.group(1)] = BeautifulSoup(c, 'html.parser')
    events = []
    for n in range(1, 13):
        s = secs.get(f'degustace{n}')
        if not s: continue
        h2 = s.find('h2'); date = txt(h2.find_next('p').get_text())
        paras = []
        for d in s.find_all('div', class_=re.compile(r'4u')):
            if d.find('header'): continue
            for p in d.find_all('p'):
                t = txt(p.get_text('\n')).strip()
                if t: paras.append(txt(p.decode_contents().replace('<br>', ' · ').replace('<br/>', ' · ')))
        paras = [BeautifulSoup(x, 'html.parser').get_text() for x in paras]
        ev = {'n': n, 'title': txt(h2.get_text()), 'date': date, 'text': paras, 'pairs': [], 'tables': [], 'photos': [], 'recipes': []}
        if date.startswith('XX'): continue  # 12th never happened (Martin 2026-12-20)
        g = s.find('span', class_='image')
        if g and g.find('img'): ev['group'] = g.find('img')['src'].split('/')[-1]
        j = secs.get(f'degustace{n}_jidla')
        if j and n == 9:
            p = j.find('p'); cur = None; mode = 'list'
            for t, l in lines(p) + [('', None)]:
                pass
            # parse bold-separated blocks
            blocks = re.split(r'<b>(.*?)</b>', p.decode_contents())
            # blocks: [pre, title1, body1, title2, body2...]
            for i in range(1, len(blocks), 2):
                title = txt(blocks[i]); body = BeautifulSoup(blocks[i+1].replace('<br/>', '\n').replace('<br>', '\n'), 'html.parser')
                if title.startswith('Degustované'):
                    for a in body.find_all('a'):
                        ev['pairs'].append({'whisky': txt(a.get_text()), 'wb': wbid(a.get('href'))})
                else:
                    ls = [txt(x) for x in body.get_text().split('\n') if txt(x)]
                    ing = []; steps = []
                    for x in ls:
                        (ing if len(x) < 40 and not x.endswith('.') else steps).append(x)
                    ev['recipes'].append({'title': title, 'ingredients': ing, 'steps': ' '.join(steps)})
        elif j:
            for row in j.find_all('div', class_='row'):
                cells = [c for c in row.find_all('div', recursive=False)]
                ps = [c.find('p') for c in cells if c.find('p')]
                ps = [p for p in ps if txt(p.get_text()) or p.find('img')]
                if not ps: continue
                if n >= 10 and len(ps) == 2:  # whisky cell + food cell
                    a = ps[0].find('a'); img_w = ps[0].find('img'); img_f = ps[1].find('img')
                    fl = [t for t, _ in lines(ps[1])]
                    ev['pairs'].append({'whisky': txt(a.get_text()) if a else lines(ps[0])[0][0], 'wb': wbid(a.get('href') if a else None),
                        'food': fl[-1] if fl else None, 'foodOrig': fl[0] if len(fl) > 1 else None,
                        'img': img_f['src'].split('/')[-1] if img_f else None, 'imgW': img_w['src'].split('/')[-1] if img_w else None})
                    continue
                for p in ps:
                    img = p.find('img'); ls = lines(p)
                    if not ls: continue
                    who = None; link = None; bonus = False; note = None
                    if ls[-1][0].startswith('('):
                        m = re.match(r'\((.*?)[;)]', ls[-1][0]); who = m.group(1).split(',')[0].strip() if m else None
                        bonus = 'bonus' in ls[-1][0]; link = ls[-1][1]; ls = ls[:-1]
                    whisky = (ls[0][0] if ls else None)
                    if whisky and whisky.startswith('Admore'): whisky = 'Ardmore' + whisky[6:]  # typo on the old site
                    food = ls[1][0] if len(ls) > 1 else None
                    pr = {'whisky': whisky, 'food': food, 'who': who, 'wb': wbid(link), 'img': img['src'].split('/')[-1] if img else None}
                    if link and 'whiskybase' not in link: pr['link'] = link
                    if bonus: pr['bonus'] = True
                    ev['pairs'].append(pr)
        v = secs.get(f'degustace{n}_vysledky') or secs.get(f'degustace{n}_vysledek')
        if v:
            for tb in v.find_all('table'):
                h = tb.find_previous(['h3', 'h4']); name = txt(h.get_text()) if h else 'Výsledky'
                rows = [[txt(td.get_text()) for td in tr.find_all(['td', 'th'])] for tr in tb.find_all('tr')]
                head = rows[0][1:]; people = []; total = None; order = None
                for r in rows[1:]:
                    if not r or not any(r): continue
                    if r[0] in ('Celkem', 'Průměr'): total = [num(x) for x in r[1:]]
                    elif r[0] in ('', 'Pořadí') and r[1:2] and (r[1] == 'Pořadí' or r[0] == 'Pořadí'):
                        order = r[2:] if r[1] == 'Pořadí' else r[1:]
                    else: people.append({'who': {'Jerry': 'Jerry1', 'Salam': 'salam15'}.get(r[0], r[0]), 'v': [num(x) for x in r[1:]]})
                head = [re.sub(r'\s*\+\s*\+\s*', ' + ', x) for x in head]
                unit = '°C' if '°C' in tb.get_text() else None
                ev['tables'].append({'unit': unit, 'name': name, 'cols': head, 'rows': people, 'total': total, 'order': order})
        # photos for this tasting from #photo section and inline (degu11)
        events.append(ev)
    # extra photos
    ph = [i['src'].split('/')[-1] for i in BeautifulSoup(raw, 'html.parser').find_all('img') if '/photos/' in i['src']]
    ph = [p for p in dict.fromkeys(ph) if p[:-4] not in PEOPLE_PHOTOS]
    for p in ph:
        m = re.match(r'degu(\d+)_photo', p) or re.match(r'teaser0?(\d+)', p)
        n = int(m.group(1))
        for ev in events:
            if ev['n'] == n: ev['photos'].append(p)
    videos = re.findall(r'youtube\.com/embed/([\w-]+)', raw)
    # attach videos by order in #photo: AI_w9 after degu05 photos (=> 5), PH8Q after degu06 (=> 6)
    vid_map = {}
    for m in re.finditer(r'(degu(\d+)_photo\d|youtube\.com/embed/([\w-]+))', secs['photo'].decode()):
        if m.group(2): last = int(m.group(2))
        else: vid_map[m.group(3)] = last
    for vid, n in vid_map.items():
        for ev in events:
            pass  # videos are private on YouTube now (Martin 2026-12-20)
    people = []
    for s in secs['people'].find_all('section'):
        if s.get('id') == 'people': continue
        people.append({'img': s.find('img')['src'].split('/')[-1], 'name': txt(s.find('h3').get_text()), 'bio': txt(s.find('p').get_text()).strip('"„“ ')})
    intro = txt(secs['people'].find('header').find('p').get_text())
    return {'events': events, 'people': people, 'peopleIntro': intro}

ROMAN = {'I': 1, 'II': 2, 'III': 3, 'IV': 4, 'V': 5, 'VI': 6, 'VII': 7, 'VIII': 8, 'IX': 9, 'X': 10}

def br(dirn):
    raw = open(dirn + '/index.html', encoding='utf-8').read()
    soup = BeautifulSoup(raw, 'html.parser')
    events = []; cur = None
    lah = soup.find(id='lahve')
    for el in lah.find_all(['h3', 'h4', 'h5', 'p', 'div', 'img', 'a']):
        pass
    text = lah.decode()
    # walk tokens: headings with "degustace", bottle blocks with img bottles/xxxx
    toks = re.split(r'(<img[^>]*bottles/\d+\.png[^>]*>)', text)
    head_re = re.compile(r'([IVX]+)\. degustace, ([\d. ]+), ([^<]+)')
    for i, t in enumerate(toks):
        if 'bottles/' in t and t.startswith('<img'):
            code = re.search(r'bottles/(\d+)\.png', t).group(1)
            nxt = BeautifulSoup(toks[i+1], 'html.parser')
            links = nxt.find_all('a'); words = [txt(x) for x in nxt.get_text('\n').split('\n') if txt(x)]
            name = words[0]; who = words[2] if len(words) > 2 else None
            wb = None; topic = None
            for a in links:
                h = a.get('href', '')
                if 'whiskybase' in h: wb = wbid(h)
                m = re.search(r'[?&]t=(\d+)', h)
                if m: topic = int(m.group(1))
            cur['bottles'].append({'name': name, 'who': who, 'img': code + '.png', 'wb': wb, 'topic': topic})
            # headings inside the tail of this token
            for m in head_re.finditer(BeautifulSoup(toks[i+1], 'html.parser').get_text(' ')):
                pass
        seg = BeautifulSoup(t, 'html.parser').get_text('\n')
        for line in [txt(x) for x in seg.split('\n') if txt(x)]:
            m = head_re.match(line)
            if m:
                cur = {'n': ROMAN[m.group(1)], 'date': m.group(2).strip(), 'place': m.group(3).strip(), 'bottles': [], 'notes': []}
                events.append(cur)
            elif cur and (line.startswith('Host') or line.startswith('Téma')):
                cur['notes'].append(line)
    vids = {}
    for m in re.finditer(r'<h3>([IVX]+)\. degustace</h3>\s*<iframe[^>]*embed/([\w-]+)', raw):
        vids[ROMAN[m.group(1)]] = m.group(2)
    for e in events:
        pass  # videos are private on YouTube now (Martin 2026-12-20), not exported
    photos = {}
    for m in re.finditer(r'prettyPhotoImages/degu(\d+)-(\d+)\.jpg', raw):
        photos.setdefault(int(m.group(1)), []).append(f'f{m.group(1)}-{m.group(2)}.jpg')
    for e in events: e['photos'] = list(dict.fromkeys(photos.get(e['n'], [])))
    about = {
        'claim': ['Degustujeme whisky', 'A dobře se bavíme!'],
        'facts': [
            ['Oficiální degustace', 'V současné době se scházíme každý rok střídavě u jednoho ze členů Bratrstva, abychom strávili minimálně jeden společný večer nad lahodnou whisky.'],
            ['Lahve whisky', 'Sadu lahví na každou degustaci pečlivě sestavujeme, diskutujeme, dbáme na zajímavost každé z nich. Podmínkou je, že danou whisky všichni ochutnáváme na degustaci poprvé v životě.'],
            ['Exkluzivní hosté', 'Jsme rádi, když naše pozvání přijmou zajímaví hosté, se kterými poté společně degustujeme. Pozvánky jsou vzácné, hosté se neopakují.']],
        'motto': 'Jedinečné okamžiky, jedinečné lahve whisky, jedineční lidé :-)',
        'pillars': [
            ['Rašelina', 'Milujeme rašelinné whisky. Milujeme nerašelinné whisky. Milujeme whisky!'],
            ['Zodpovědnost', 'Každá degustace má pevná pravidla, pečlivé plánování, statistické výstupy. Jsme prostě mocní!'],
            ['Vždy připraveni', 'Najdete nás téměř každý den na diskuzním fóru. Když nepijeme, jsme online. Když pijeme, jsme taky online!']],
        'teamIntro': 'Očicháváme, píšeme, pijeme, píšeme, necháváme doznívat, píšeme. Whisky je naše vášeň!',
        'team': [
            ['Nethar', 'Hradecký ředitel', 'Martin Doležal', 'nethar.png', 'Má rád whisky a počítače, proto se stal administrátorem diskuzního fóra. Ve volném čase (když nepije) běhá, rád cestuje a čte dobré knihy. Sherry a rašelina jsou dva styly, které momentálně zbožňuje.'],
            ['Hunter', 'Českolipský ředitel', 'Roman Závodský', 'hunter.png', 'Zakládající člen Bratrstva rašeliny. Moderátor diskuzního fóra. Ve volném čase, když nepije whisky, pije něco jiného nebo neomylně nalezne jakoukoliv kešku ukrytou do 1000 km od České Lípy.'],
            ['Króča', 'Olomoucký ředitel', 'Jan Kročil', 'kroca.png', 'Zakládající člen Bratrstva rašeliny. Mistr kulinářský a hostitel v legendární runářovské chatičce, kde se odehrávají ty nejkouřovější degustace.']],
        'quotes': [
            'Nevěřil jsem tomu, ale fakt toho tolik vypijou.',
            'Když jsem je poprve uviděl, hned mi to bylo jasný! Ptáte se co? No comment...',
            'Jejich recenze jsou neskutečně kvalitní a inspirující. Neznám erudovanější odborníky na whisky v České republice, kteří se scházejí v chatičce v Runářově.',
            'Vzhlížím k nim s úctou a pokorou. Jakmile ušetřím na nějakou láhev navíc, hned jim ji pošlu k recenzi. Vezměte si ze mě příklad, je to pro lidstvo!'],
    }
    return {'events': events, 'about': about}


def add_bratrstvo_x(br):
    """X. degustace (sherry) is only in bratrstvo/degu10/lahve.txt and the bottle images"""
    names = [('Glendronach 1996', 18797), ('Glenfarclas 21 yo', 139), ('Kilkerran Work in Progress', 55185),
             ('Slyrs Oloroso Faß', 54578), ('Tobermory 15 yo', 2948), ('Tullibardine 1993 Sherry Wood', 20616)]
    br['events'].append({'n': 10, 'date': '16.–17. 10. 2015', 'place': 'Hradec Králové', 'notes': ['Téma: sherry'],
        'photos': [f'f10-{i}.jpg' for i in range(1, 6)], 'bottles': [{'name': n, 'who': None, 'img': f'10{i+1:02d}.png', 'wb': w, 'topic': None} for i, (n, w) in enumerate(names)]})


# Who nominated / brought the bottles the old sites don't credit. Only this who->bottle mapping is
# taken from the members' organising threads; no text from those threads is published.
# HK 9-11: bottles were nominated by members and bought jointly, hence nom=True ("navrhl(a)").
HK_WHO = {
    9: {'Glenfarclas 2002': 'Nethar', 'Glengoyne The Legacy Series': 'salam15', 'Glen Els Manque': 'josé',
        'Port Askaig 100° Proof SMS': 'zombice', 'Dalmore Port Wood Reserve': 'salam15'},
    10: {'Glenlivet 12 yo Illicit Still': 'Karel', 'Mannochmore 10 yo 2009 TSCL': 'josé', 'M&H Elements Red Wine Cask': 'Nethar',
         "Nc'nean Organic": 'Nethar', 'Tullibardine The Murray': 'josé'},
    11: {'Tamdhu Gran Reserva': 'Jerry1', 'Tomatin 10 yo 2011 Single Cask': 'nidan', 'Glenturret 15 yo': 'josé',
         'Starward Barrossa Valley Single Barrel': 'josé', 'Highland park 13 yo Single Cask': 'salam15'},
}
BR_WHO = {10: {'Glendronach 1996': 'Hunter', 'Slyrs Oloroso Faß': 'Hunter', 'Tullibardine 1993 Sherry Wood': 'Króča',
               'Kilkerran Work in Progress': 'Króča', 'Glenfarclas 21 yo': 'Nethar', 'Tobermory 15 yo': 'Nethar'}}



# Evenings 12-14 happened but the old web never recorded them. Only bare facts (date, how the bottles
# were chosen, who came) are known, from the members' organising threads; no thread text is published.
HK_LATER = [
    (12, '25. 11. 2022', ['Dvanáctý večer, znovu v salamově kuchyni. Lahve se tentokrát nominovaly z nabídky whiskysite.nl, každý navrhl až tři, pak se tajně hlasovalo a vítězné lahve salam15 koupil za společné peníze. Kuchař zůstal u párování: pět lahví, pět chodů a bodování všeho.',
                          'Starý web už tenhle večer nezapsal, menu a výsledky jsou z hlasovacích tabulek a fotky z Martinova telefonu. Na stole se objevily i lahve navíc, třeba Springbank plněný ručně přímo v palírně, německé ElsBurny a Heartgow nebo Duncan Taylor.'], None),
    (13, '24. 11. 2023', ['Třináctý večer, opět u salama a opět s nominacemi a tajným hlasováním. Karel tentokrát chyběl a poprvé místo něj dorazil LukeD, u stolu byl i host Oli.',
                          'Výsledky jsou z bodovací tabulky, menu a lahve z Martinových fotek. Lagavulin a Glen Scotia byly samostatné plnění s malovanou a bílou etiketou, přesnou edici už nevíme. Na stole se objevila i lahev navíc, Whisky Essence No 02.'], None),
    (14, '15. 11. 2024', ['Zatím poslední hradecká degustace. Lahve se vybíraly z nabídky delicando.com: patnáct nominací, tajné hlasování a nákup vítězů, jak bylo zvykem. Nethar tentokrát vynechal.',
                          'Které lahve vyhrály, menu, výsledky ani fotky se nezachovaly.'], ['nidan', 'zombice', 'Jerry1', 'josé', 'LukeD', 'salam15']),
]


# 12th evening: full results from Martin's spreadsheet (Hlasování.xlsx, sheet 12.HKDEGU). Raters in sheet order:
# Martin, José, Jirka (= salam15, the cook who kept the sheets), Jaroslav, Karel, Nidan, Petr. 1 = best.
HK12_RATERS = ['Nethar', 'josé', 'salam15', 'Jarek', 'Karel', 'nidan', 'Petr']
HK12_PAIRS = [  # course order: whisky, WhiskyBase id, nominated by, dish
    ('Bunnahabhain Abhainn Araig Fèis Ìle 2022', 203498, 'josé', 'California rolls'),
    ('Ardlair 11 yo Reserve Casks #8 SMOS', 215490, 'salam15', 'Batátový krém s krevetami'),
    ('Invergordon 1995 Hart Brothers', 191377, 'nidan', 'Filetovaná pražma s béarnskou omáčkou a grilovanými bramborami'),
    ('Blended Malt 18 yo 2001 The Whisky Trail', 192630, 'salam15', 'Vepřové sauté po pyrenejském způsobu'),
    ('Highland Park 15 yo Viking Heart', 192350, 'nidan', 'Tiramisu'),
]
HK12_TABLES = [  # name, column labels (course order), per-column scores by rater
    ('Výsledky whisky', ['Bunnahabhain', 'Ardlair', 'Invergordon', 'Blended Malt 18', 'Highland Park'],
     [[3, 1, 5, 2, 1, 5, 1], [5, 5, 2, 1, 4, 4, 2], [2, 3, 4, 3, 3, 1, 3], [4, 2, 1, 5, 2, 2, 5], [1, 4, 3, 4, 5, 3, 4]]),
    ('Výsledky jídlo', ['California rolls', 'Batátový krém', 'Pražma', 'Vepřové sauté', 'Tiramisu'],
     [[5, 1, 1, 2, 5, 4, 3], [2, 3, 5, 5, 4, 5, 4], [1, 5, 4, 1, 1, 3, 2], [3, 2, 3, 3, 2, 2, 5], [4, 4, 2, 4, 3, 1, 1]]),
    ('Výsledky kombinace', ['Bunnarolls', 'Ardlairový krém', 'Invergražma', 'Blended sauté', 'Tiramisu Park'],
     [[2, 2, 2, 3, 2, 4, 3], [4, 5, 4, 5, 4, 5, 4], [3, 3, 3, 1, 5, 2, 1], [5, 4, 5, 4, 3, 1, 5], [1, 1, 1, 2, 1, 3, 2]]),
]


def hk12_full(e):
    e['pairs'] = [{'whisky': w, 'wb': wb, 'food': f, 'foodOrig': None, 'img': f'degu12_{i}a.jpg', 'imgW': None,
                   'who': who, 'nom': True} for i, (w, wb, who, f) in enumerate(HK12_PAIRS, 1)]
    e['group'] = 'degu12people.jpg'  # photos sent by Martin
    e['photos'] = [f'degu12_photo{i}.jpg' for i in (1, 2, 3, 6, 7, 4, 5, 8, 9, 10, 11)]
    e['tables'] = []
    for name, cols, colv in HK12_TABLES:
        tot = [float(sum(c)) for c in colv]
        rank = sorted(range(5), key=lambda i: tot[i])
        order = [''] * 5
        for r, i in enumerate(rank): order[i] = f'{r + 1}.'
        e['tables'].append({'unit': None, 'name': name, 'cols': cols, 'total': tot, 'order': order,
                            'rows': [{'who': who, 'v': [float(c[k]) for c in colv]} for k, who in enumerate(HK12_RATERS)]})
    e['lite'] = False


# 13th evening: results sheet from Martin (vysledky.xlsx). Martin: higher = better there, so scores are
# flipped (6 - x) to the usual 1 = best. "Jirka" is unknown, Oli was a guest. Course order as in the sheet.
HK13_RATERS = ['Nethar', 'Oli (host)', 'Jirka', 'nidan', 'zombice', 'josé', 'LukeD', 'Jerry1', 'salam15']
HK13_PAIRS = [('Benrinnes 2011 Wilson & Morgan Barrel Selection', 'Mrkvový krém se zázvorem a kokosovým mlékem'),
              ('Mancarella 18 yo 2001 Blended Malt Sherry Butt', 'Lasagne bolognese'),
              ('Glenturret Eye for Spirits III Sherry Butt Single Cask', 'Kuřecí Stroganov se spätzle'),
              ('Lagavulin', 'Bistecca fiorentina s périgordskou omáčkou'),
              ('Glen Scotia Single Cask', 'Smažená tyčinka Mars s vanilkovou zmrzlinou a amarenou')]  # names from Martin's photos of menu and bottles
HK13_TABLES = [
    ('Výsledky whisky', ['Benrinnes', 'Mancarella', 'Glenturret', 'Lagavulin', 'Glen Scotia'],
     [[5, 5, 5, 5, 5, 3, 5, 4, 5], [4, 2, 3, 4, 1, 1, 2, 3, 4], [1, 4, 1, 3, 2, 4, 3, 2, 2], [2, 3, 2, 1, 4, 5, 1, 1, 1], [3, 1, 4, 2, 3, 2, 4, 5, 3]]),
    ('Výsledky jídlo', ['Mrkvový krém', 'Lasagne', 'Stroganov', 'Bistecca', 'Mars'],
     [[4, 5, 3, 5, 4, 4, 4, 4, 5], [2, 1, 2, 4, 1, 2, 1, 2, 2], [5, 4, 4, 3, 3, 1, 3, 3, 4], [1, 2, 1, 2, 2, 5, 2, 1, 1], [3, 3, 5, 1, 5, 3, 5, 5, 3]]),
    ('Výsledky kombinace', ['Benkarot', 'Makasagne', 'Glenanov', 'Lagasteak', 'ScoMars'],
     [[3, 5, 2, 5, 4, 2, 2, 4, 2], [5, 1, 4, 4, 3, 4, 5, 2, 2], [4, 4, 5, 2, 5, 1, 4, 3, 5], [2, 2, 1, 1, 2, 3, 3, 1, 1], [1, 3, 3, 3, 1, 5, 1, 5, 3]]),
]


def hk_tables(raters, tables, flip=False):
    out = []
    for name, cols, colv in tables:
        if flip: colv = [[6 - x for x in c] for c in colv]
        tot = [float(sum(c)) for c in colv]
        rank = sorted(range(len(cols)), key=lambda i: tot[i])
        order = [''] * len(cols)
        for r, i in enumerate(rank): order[i] = f'{r + 1}.'
        out.append({'unit': None, 'name': name, 'cols': cols, 'total': tot, 'order': order,
                    'rows': [{'who': who, 'v': [float(c[k]) for c in colv]} for k, who in enumerate(raters)]})
    return out


def hk13_full(e):
    e['pairs'] = [{'whisky': w, 'wb': None, 'food': f, 'foodOrig': None, 'img': f'degu13_{i}a.jpg', 'imgW': f'degu13_{i}b.jpg', 'who': None}
                  for i, (w, f) in enumerate(HK13_PAIRS, 1)]
    e['group'] = 'degu13people.jpg'
    e['photos'] = [f'degu13_photo{i}.jpg' for i in range(1, 7)]
    e['tables'] = hk_tables(HK13_RATERS, HK13_TABLES, flip=True)
    e['lite'] = False


def add_hk_later(hk):
    for n, date, text, came in HK_LATER:
        hk['events'].append({'n': n, 'title': f'{n}. hradecká degustace', 'date': date, 'text': text, 'pairs': [], 'tables': [],
                             'photos': [], 'recipes': [], 'group': None, 'lite': True, 'came': came})
        if n == 12: hk12_full(hk['events'][-1])
        if n == 13: hk13_full(hk['events'][-1])

def add_who(out):
    for e in out['hk']['events']:
        for p in e['pairs']:
            w = HK_WHO.get(e['n'], {}).get(p['whisky'])
            if w and not p.get('who'): p['who'] = w; p['nom'] = True
    for e in out['br']['events']:
        for b in e['bottles']:
            w = BR_WHO.get(e['n'], {}).get(b['name'])
            if w and not b.get('who'): b['who'] = w
    left = [(e['n'], p['whisky']) for e in out['hk']['events'] for p in e['pairs'] if not p.get('who') and e['n'] in HK_WHO] + \
           [(e['n'], b['name']) for e in out['br']['events'] for b in e['bottles'] if not b.get('who')]
    if left: print('WARNING unassigned:', left)

def link_bottles(out, datadir):
    """attach forum bottle topic id (= #/lahev/<id>) by WhiskyBase id, else by name"""
    import unicodedata
    reviews = json.load(open(datadir + '/reviews.json')); topics = json.load(open(datadir + '/topics.json'))
    forums = {f['id']: f for f in json.load(open(datadir + '/forums.json'))}
    T = {t['id']: t for t in topics}
    bywb = {}
    for r in reviews:
        if r.get('wb') and str(r['wb']).isdigit(): bywb.setdefault(int(r['wb']), {}).setdefault(r['t'], 0); bywb[int(r['wb'])][r['t']] += 1
    def nz(s): return re.sub(r'[^a-z0-9 ]', ' ', unicodedata.normalize('NFD', s.lower()).encode('ascii', 'ignore').decode())
    STOP = {'yo', 'year', 'old', 'years', 'y', 'the', 'single', 'malt', 'whisky', 'cask', 'sv', 'sftc'}
    def toks(s): return {w for w in re.sub(r'\bde\b', 'distillers edition', nz(s)).split() if w not in STOP}
    bott = [t for t in topics if forums.get(t['f'], {}).get('section') in ('whisky', 'spirits')]
    btoks = [(t, toks(t['title'])) for t in bott]
    def find(name, wb):
        if wb and wb in bywb: return max(bywb[wb].items(), key=lambda x: x[1])[0]
        q = toks(name)
        if not q: return None
        first = nz(name).split()[0]
        best = None; bs = 0
        for t, tt in btoks:
            if first not in tt: continue
            sc = len(q & tt) / len(q | tt)
            if sc > bs: best, bs = t, sc
        return best['id'] if best and bs >= 0.6 else None
    for e in out['hk']['events']:
        for p in e['pairs']: p['topic'] = find(p['whisky'], p.get('wb'))
    MANUAL = {"Caol Ila 13 yo Chieftain's": 217, 'Mackmyra The First Edition': 50, 'Braeval 1998 Douglas Laing': 812,
              'Bruichladdich 12 yo B&T 125th': 1112, 'Laphroaig CS #006': 1529}
    for e in out['br']['events']:
        for b in e['bottles']:
            if not b.get('topic') or b['topic'] not in T: b['topic'] = MANUAL.get(b['name']) or find(b['name'], b.get('wb'))
    for e in out['hk']['events']:  # images that never existed on the old site
        for p in e['pairs']:
            if p.get('img') == 'degu7_8.jpg': p['img'] = None

if __name__ == '__main__':
    out = {'hk': hk(sys.argv[1]), 'br': br(sys.argv[2])}
    add_bratrstvo_x(out['br']); add_hk_later(out['hk']); add_who(out); link_bottles(out, sys.argv[4] if len(sys.argv) > 4 else 'data')
    for e in out['hk']['events']:
        if e['n'] == 13:
            for pr in e['pairs']: pr['topic'] = None  # nicknames only, don't guess a bottle
    json.dump(out, open(sys.argv[3], 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
