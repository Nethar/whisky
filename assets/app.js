// Whisky fórum – vzpomínkový archiv. Vanilla JS, no build step.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Number(n).toLocaleString('cs-CZ');
const MONTHS = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];
const date = t => new Date(t * 1000).toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' });
const year = t => new Date(t * 1000).getFullYear();
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const plural = (n, one, few, many) => `${fmt(n)} ${n === 1 ? one : n >= 2 && n <= 4 ? few : many}`;
const SECTION = { whisky: 'Whisky', spirits: 'Jiné destiláty', general: 'Povídání' };
const SECTION_COLOR = { whisky: 'var(--series-1)', spirits: 'var(--series-2)', general: 'var(--series-3)' };
// barva tag: -3 (nejsvětlejší) … +3 (nejtmavší)
const COLOR_SCALE = { '-3': '#f4e4a6', '-2': '#eecb6c', '-1': '#e3aa3d', '0': '#cf8a22', '1': '#b5651a', '2': '#8d4214', '3': '#5c290d' };
const colorFor = c => c == null || isNaN(c) ? null : COLOR_SCALE[String(Math.max(-3, Math.min(3, Math.round(c))))];

let D = null; // loaded data

async function load() {
  const get = n => fetch(`data/${n}.json`).then(r => r.json());
  const [forums, users, topics, reviews, stats] = await Promise.all(['forums', 'users', 'topics', 'reviews', 'stats'].map(get));
  const F = Object.fromEntries(forums.map(f => [f.id, f]));
  const U = Object.fromEntries(users.map(u => [u.id, u]));
  const T = Object.fromEntries(topics.map(t => [t.id, t]));
  for (const f of forums) f.path = forumPath(F, f.id);
  // bottles = topics in whisky / spirits sections
  const bottles = topics.filter(t => F[t.f] && F[t.f].section !== 'general');
  const byTopic = {};
  for (const r of reviews) (byTopic[r.t] ||= []).push(r);
  for (const b of bottles) {
    const rs = byTopic[b.id] || [];
    b.reviews = rs;
    const cs = rs.map(r => r.color).filter(c => c != null);
    b.color = cs.length ? cs.reduce((a, c) => a + c, 0) / cs.length : null;
    const as = rs.map(r => r.abv).filter(a => a && a > 10 && a < 80);
    b.abv = as.length ? as.reduce((a, c) => a + c, 0) / as.length : null;
    b.wb = rs.find(r => r.wb)?.wb || null;
    b.section = F[b.f].section;
    b.key = norm(b.title);
  }
  const uc = {};
  for (const r of reviews) if (r.color != null) (uc[r.u] ||= []).push(r.color);
  for (const u of users) if (uc[u.id]) u.avgColor = uc[u.id].reduce((a, c) => a + c, 0) / uc[u.id].length;
  D = { forums, users, topics, reviews, stats, F, U, T, bottles, byTopic };
}

function forumPath(F, id) {
  const p = [];
  for (let f = F[id]; f; f = F[f.parent]) p.unshift(f);
  return p;
}
const forumLabel = id => D.F[id]?.path.filter(f => !f.cat || f.path.length > 1).map(f => f.name).join(' › ') || '';
const userLink = id => { const u = D.U[id]; return u ? `<a href="#/u/${encodeURIComponent(u.id)}">${esc(u.name)}</a>` : 'host'; };

// ---------- tooltip ----------
const tip = $('#tip');
document.addEventListener('mouseover', e => {
  const el = e.target.closest('[data-tip]');
  if (!el) return tip.classList.remove('on');
  tip.innerHTML = el.dataset.tip;
  tip.classList.add('on');
});
document.addEventListener('mousemove', e => {
  if (!tip.classList.contains('on')) return;
  const x = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8);
  const y = e.clientY + 16 + tip.offsetHeight > innerHeight ? e.clientY - tip.offsetHeight - 10 : e.clientY + 16;
  tip.style.left = x + 'px'; tip.style.top = y + 'px';
});

// ---------- bottle drawing ----------
function hash(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); }
function bottleSVG(seed, color, w = 40, h = 80) {
  const shapes = [
    'M14 2h12v14c0 4 8 6 8 14v44a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V30c0-8 8-10 8-14z', // classic
    'M15 2h10v18l9 8v46a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V28l9-8z',                   // shoulder
    'M16 2h8v10c0 6 12 8 12 18v44a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V30c0-10 12-12 12-18z', // squat
    'M15 2h10v20c0 2 7 3 7 8v44a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4V30c0-5 7-6 7-8z',    // tall
  ];
  const d = shapes[hash(seed) % shapes.length];
  const fill = colorFor(color) || '#6b5a48';
  const id = 'g' + hash(seed + 'x');
  return `<svg viewBox="0 0 40 80" width="${w}" height="${h}" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".25"/></linearGradient></defs>
  <path d="${d}" fill="${fill}" stroke="#0008"/><path d="${d}" fill="url(#${id})"/>
  <rect x="${color == null ? 9 : 9}" y="42" width="22" height="18" rx="2" fill="#f3e9dc" opacity=".85"/><rect x="14" y="0" width="12" height="7" rx="1.5" fill="#2b1d12"/></svg>`;
}

// ---------- router ----------
const routes = [
  [/^\/?$/, home],
  [/^\/lahve$/, bottlesView],
  [/^\/lahev\/(\d+)$/, m => topicView(+m[1], true)],
  [/^\/recenze$/, reviewsView],
  [/^\/forum$/, forumIndex],
  [/^\/f\/(\d+)$/, m => forumView(+m[1])],
  [/^\/t\/(\d+)(?:\/(\d+))?$/, m => topicView(+m[1], false, +(m[2] || 1))],
  [/^\/lide$/, peopleView],
  [/^\/u\/(.+)$/, m => userView(decodeURIComponent(m[1]))],
  [/^\/statistiky$/, statsView],
  [/^\/hratky$/, funView],
  [/^\/hledat\/(.*)$/, m => searchView(decodeURIComponent(m[1]))],
];
let cleanup = null;
async function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  const [path, qs] = location.hash.slice(1).split('?');
  const params = new URLSearchParams(qs || '');
  for (const a of $$('#nav a')) a.classList.toggle('on', path.startsWith(a.getAttribute('href').slice(1)));
  for (const [re, fn] of routes) {
    const m = (path || '/').match(re);
    if (m) {
      app.innerHTML = '';
      app.className = 'fade-in';
      void app.offsetWidth;
      await fn(m, params);
      if (!path.startsWith('/t/') || !params.get('p')) scrollTo(0, 0);
      return;
    }
  }
  app.innerHTML = '<h1>Tady nic není</h1><p>Tahle stránka se asi vypila. <a href="#/">Zpět na úvod</a></p>';
}
function setParams(obj) {
  const [path] = location.hash.slice(1).split('?');
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) if (v !== '' && v != null && v !== false) p.set(k, v);
  history.replaceState(null, '', '#' + path + (p.toString() ? '?' + p : ''));
}

// ---------- animated counter ----------
function animateCounters(root) {
  for (const el of $$('[data-count]', root)) {
    const to = +el.dataset.count, t0 = performance.now(), dur = 1600;
    const step = t => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(Math.round(to * e));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}

// ======================================================================
// HOME
// ======================================================================
function home() {
  const { reviews, users, bottles, topics, stats } = D;
  const posts = users.reduce((a, u) => a + u.posts, 0);
  const reviewed = bottles.filter(b => b.reviews.length).length;
  const reviewers = users.filter(u => u.reviews).length;
  const now = new Date();
  const md = `${now.getMonth()}-${now.getDate()}`;
  const today = reviews.filter(r => { const d = new Date(r.time * 1000); return `${d.getMonth()}-${d.getDate()}` === md; });
  const latest = [...reviews].sort((a, b) => b.time - a.time).slice(0, 6);
  const topRev = [...users].sort((a, b) => b.reviews - a.reviews).slice(0, 8);
  app.innerHTML = `
  <section class="hero">
    <div>
      <div class="kicker">Vzpomínkový archiv · whisky.nethar.cz</div>
      <h1>Patnáct let, ${fmt(reviews.length)} recenzí a&nbsp;spousta prázdných lahví</h1>
      <p class="lead">Od února 2011 do ledna 2026 se tu scházeli lidé, kteří rádi čichají ke skleničkám a pak o tom píšou romány. Fórum je zavřené, ale vzpomínky, recenze a statistiky zůstávají. Nalijte si a&nbsp;listujte.</p>
      <p><a class="btn-link" href="#/lahve"><button class="btn">Procházet lahve</button></a> &nbsp;<a href="#/statistiky"><button class="btn ghost">Jak fórum rostlo</button></a></p>
    </div>
    <div class="counters">
      <div class="counter"><b data-count="${reviews.length}">0</b><span>recenzí</span></div>
      <div class="counter"><b data-count="${reviewed}">0</b><span>recenzovaných lahví</span></div>
      <div class="counter"><b data-count="${posts}">0</b><span>příspěvků</span></div>
      <div class="counter"><b data-count="${reviewers}">0</b><span>recenzentů z ${fmt(users.length)} pisatelů</span></div>
    </div>
  </section>
  <div class="panel"><h3>Příspěvky měsíc po měsíci</h3><div class="legend" id="home-legend"></div><div id="home-area"></div></div>
  <div class="grid2">
    <div>
      <h2>Nejnovější recenze</h2>
      <div class="rv-list">${latest.map(reviewCard).join('')}</div>
    </div>
    <div>
      <h2>${today.length ? 'Tento den v historii' : 'Nejaktivnější recenzenti'}</h2>
      <div class="rv-list onthisday">${today.length
        ? today.sort((a, b) => a.time - b.time).slice(-6).map(r => reviewCard(r, `před ${now.getFullYear() - year(r.time)} lety`)).join('')
        : ''}</div>
      ${today.length ? '<h2>Nejaktivnější recenzenti</h2>' : ''}
      <div class="cards">${topRev.map(userCard).join('')}</div>
    </div>
  </div>`;
  animateCounters(app);
  areaChart($('#home-area'), stats.months, stats.sectionMonthly, $('#home-legend'));
}

function reviewCard(r, note = '') {
  const c = colorFor(r.color) || 'var(--surface-3)';
  return `<a class="rv-card card" href="#/t/${r.t}?p=${r.p}">
    <div class="bar" style="background:${c}"></div>
    <div><h3>${esc(r.name)}</h3>
      <div class="meta">${note ? `<b>${esc(note)}</b> · ` : ''}${esc(D.U[r.u]?.name)} · ${date(r.time)} · ${esc(forumLabel(r.f))}</div>
      ${r.aroma ? `<p>„${esc(r.aroma)}${r.aroma.length >= 160 ? '…' : ''}“</p>` : ''}
      <div style="margin-top:6px">${r.score ? `<span class="pill score">${esc(r.score)} b.</span>` : ''}${r.abv ? `<span class="pill">${String(r.abv).replace('.', ',')} %</span>` : ''}</div>
    </div></a>`;
}
const RANK_TIER = { 'admin.png': 3, 'moderator.png': 3, 'guru.png': 3, 'profesional.png': 3, 'znalec.png': 2, 'newmake.png': 1, 'abstinent.png': 0, 'ozdoba.png': 2, 'zlobicak.png': 1, 'pravopysec.png': 1, 'hacker.png': 1 };
const GLASS = '<svg viewBox="0 0 12 16" width="9" height="12" aria-hidden="true"><path d="M2 1h8l-.8 9a3 3 0 0 1-6.4 0z" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M2.6 6h6.8l-.5 4a2.4 2.4 0 0 1-5.8 0z" fill="currentColor"/><path d="M6 13v2M3.5 15h5" stroke="currentColor" stroke-width="1.2"/></svg>';
function rankBadge(u, big) {
  if (!u?.rank) return '';
  const n = RANK_TIER[u.rankImg] ?? 1, staff = /admin|moderator/.test(u.rankImg || '');
  return `<span class="rank-badge ${staff ? 'staff' : ''} ${big ? 'big' : ''}" title="${esc(u.rank)}">${GLASS.repeat(n)}<span>${esc(u.rank)}</span></span>`;
}
function initials(n) { return esc((n || '?').replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase() || '?'); }
function avatarColor(id) { const h = hash(id); return `hsl(${22 + (h % 22)} ${55 + (h >> 3) % 25}% ${42 + (h >> 6) % 22}%)`; }
// Avatar: a tasting glass filled with the member's "own" whisky colour (average barva of their reviews)
// and filled higher the more they wrote.
function avatar(u, size = 54) {
  const liquid = colorFor(u.avgColor) || avatarColor(u.id);
  const level = Math.min(1, Math.log10(u.posts + 1) / 4);  // 0 … 1 (10 000 posts = full)
  const top = 30 - level * 17;                               // liquid surface y (bowl spans 13 … 30)
  const id = 'av' + hash(u.id);
  return `<svg class="avatar" viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true">
    <defs><clipPath id="${id}"><path d="M13 6h14c0 5 2 8 2 13a9 9 0 0 1-18 0c0-5 2-8 2-13z"/></clipPath></defs>
    <circle cx="20" cy="20" r="20" fill="var(--surface-3)"/>
    <rect x="0" y="${top.toFixed(1)}" width="40" height="40" fill="${liquid}" clip-path="url(#${id})"/>
    <path d="M13 6h14c0 5 2 8 2 13a9 9 0 0 1-18 0c0-5 2-8 2-13z" fill="none" stroke="#f3e9dc" stroke-opacity=".75" stroke-width="1.3"/>
    <path d="M20 28v4M15 33.5h10" stroke="#f3e9dc" stroke-opacity=".75" stroke-width="1.3" stroke-linecap="round"/>
    <path d="M15.5 9c-.6 3-1.4 5-1.4 9" stroke="#fff" stroke-opacity=".35" stroke-width="1.2" fill="none" stroke-linecap="round"/></svg>`;
}
function userCard(u) {
  return `<a class="card ucard ${u.deleted ? 'gone' : ''}" href="#/u/${encodeURIComponent(u.id)}">
    ${avatar(u)}
    <div><b>${esc(u.name)}</b>${u.deleted ? '<span class="badge-gone">bývalý člen</span>' : ''} ${rankBadge(u)}
      <div class="meta">${plural(u.reviews, 'recenze', 'recenze', 'recenzí')} · ${plural(u.posts, 'příspěvek', 'příspěvky', 'příspěvků')}</div>
      <div class="meta">${year(u.first)}–${year(u.last)}</div></div></a>`;
}

// ======================================================================
// BOTTLES
// ======================================================================
function bottlesView(m, params) {
  const st = { q: params.get('q') || '', s: params.get('s') || '', f: params.get('f') || '', min: params.get('min') ?? '1', sort: params.get('sort') || 'name', v: params.get('v') || 'shelf' };
  const regions = D.forums.filter(f => f.section !== 'general' && f.topics);
  app.innerHTML = `
    <h1>Lahve</h1>
    <p class="muted">Každé vlákno v sekcích značek a destilátů je jedna lahev. Barva lahve odpovídá průměru tagu „barva“ z recenzí (od světlé slámové po tmavý mahagon), šedá znamená, že barvu nikdo neuvedl.</p>
    <div class="filters">
      <input type="search" id="bq" placeholder="Hledat lahev…" value="${esc(st.q)}">
      <div class="chips" id="bs">${['', 'whisky', 'spirits'].map(s => `<button class="chip ${st.s === s ? 'on' : ''}" data-s="${s}">${s ? SECTION[s] : 'Vše'}</button>`).join('')}</div>
      <select id="bf"><option value="">Všechny kategorie</option>${regions.map(f => `<option value="${f.id}" ${+st.f === f.id ? 'selected' : ''}>${'  '.repeat(f.path.length - 2)}${esc(f.name)} (${f.topics})</option>`).join('')}</select>
      <label>Min. recenzí <select id="bmin">${[0, 1, 3, 5, 10, 20].map(n => `<option ${+st.min === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>Řadit <select id="bsort">${Object.entries({ name: 'abecedně', reviews: 'počet recenzí', newest: 'nejnovější', abv: 'síla alkoholu', color: 'barva' }).map(([k, v]) => `<option value="${k}" ${st.sort === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <div class="seg" id="bv">${Object.entries({ shelf: 'Police', grid: 'Karty', table: 'Tabulka' }).map(([k, v]) => `<button data-v="${k}" class="${st.v === k ? 'on' : ''}">${v}</button>`).join('')}</div>
    </div>
    <div class="count-line" id="bcount"></div>
    <div id="blist"></div>`;
  let limit = 400;
  const render = () => {
    setParams(st);
    const q = norm(st.q);
    let list = D.bottles.filter(b => (!st.s || b.section === st.s) && (!st.f || D.F[b.f].path.some(p => p.id === +st.f)) && b.reviews.length >= +st.min && (!q || b.key.includes(q)));
    const sorts = {
      name: (a, b) => a.title.localeCompare(b.title, 'cs'), reviews: (a, b) => b.reviews.length - a.reviews.length,
      newest: (a, b) => (b.last || 0) - (a.last || 0), abv: (a, b) => (b.abv || 0) - (a.abv || 0), color: (a, b) => (a.color ?? 9) - (b.color ?? 9),
    };
    list.sort(sorts[st.sort]);
    $('#bcount').textContent = `${plural(list.length, 'lahev', 'lahve', 'lahví')}`;
    const shown = list.slice(0, limit);
    const el = $('#blist');
    if (st.v === 'shelf') {
      const groups = [];
      for (const b of shown) {
        const k = st.sort === 'name' ? ((c => /[0-9]/.test(c) ? '0–9' : /[a-z]/.test(c) ? c.toUpperCase() : '#')(norm(b.title)[0] || '#')) : st.sort === 'abv' ? (b.abv ? Math.floor(b.abv / 5) * 5 + ' %+' : 'neznámá síla') : st.sort === 'color' ? (b.color == null ? 'bez barvy' : 'barva ' + Math.round(b.color)) : '';
        if (!groups.length || groups.at(-1).k !== k) groups.push({ k, items: [] });
        groups.at(-1).items.push(b);
      }
      el.innerHTML = groups.map(g => `${g.k ? `<div class="shelf-letter">${esc(g.k)}</div>` : ''}<div class="shelf">${g.items.map(b =>
        `<a href="#/lahev/${b.id}" data-tip="<b>${esc(b.title)}</b><br>${esc(forumLabel(b.f))}<br>${plural(b.reviews.length, 'recenze', 'recenze', 'recenzí')}${b.abv ? ' · ' + b.abv.toFixed(1).replace('.', ',') + ' %' : ''}">${bottleSVG(b.id, b.color, 40, 60 + Math.min(40, b.reviews.length * 4))}<span>${esc(b.title)}</span></a>`).join('')}</div>`).join('');
    } else if (st.v === 'grid') {
      el.innerHTML = `<div class="cards">${shown.map(b => `<a class="card bcard" href="#/lahev/${b.id}">${bottleSVG(b.id, b.color, 46, 92)}<div><h3>${esc(b.title)}</h3><div class="meta">${esc(forumLabel(b.f))}</div><div class="meta">${plural(b.reviews.length, 'recenze', 'recenze', 'recenzí')}${b.abv ? ' · ' + b.abv.toFixed(1).replace('.', ',') + ' %' : ''}</div><div class="meta">${b.reviews.length ? [...new Set(b.reviews.map(r => D.U[r.u]?.name))].slice(0, 4).map(esc).join(', ') : ''}</div></div></a>`).join('')}</div>`;
    } else {
      el.innerHTML = `<div class="scroll-x"><table class="data"><thead><tr><th>Lahev</th><th>Kategorie</th><th class="num">Recenzí</th><th class="num">Alkohol</th><th>Barva</th><th>WhiskyBase</th><th>Poslední příspěvek</th></tr></thead><tbody>${shown.map(b => `<tr><td><a href="#/lahev/${b.id}">${esc(b.title)}</a></td><td>${esc(forumLabel(b.f))}</td><td class="num">${b.reviews.length}</td><td class="num">${b.abv ? b.abv.toFixed(1).replace('.', ',') + ' %' : ''}</td><td>${b.color != null ? `<span class="swatch" style="background:${colorFor(b.color)}"></span>` : ''}</td><td>${b.wb ? `<a href="https://www.whiskybase.com/whiskies/whisky/${b.wb}" target="_blank" rel="noopener">#${b.wb}</a>` : ''}</td><td>${b.last ? date(b.last) : ''}</td></tr>`).join('')}</tbody></table></div>`;
    }
    if (list.length > limit) el.insertAdjacentHTML('beforeend', `<button class="btn ghost more" id="bmore">Zobrazit dalších ${Math.min(400, list.length - limit)}</button>`);
    $('#bmore')?.addEventListener('click', () => { limit += 400; render(); });
  };
  let tmr;
  $('#bq').addEventListener('input', e => { clearTimeout(tmr); tmr = setTimeout(() => { st.q = e.target.value; limit = 400; render(); }, 150); });
  $('#bs').addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (!b) return; st.s = b.dataset.s; $$('#bs .chip').forEach(c => c.classList.toggle('on', c === b)); render(); });
  $('#bf').addEventListener('change', e => { st.f = e.target.value; render(); });
  $('#bmin').addEventListener('change', e => { st.min = e.target.value; render(); });
  $('#bsort').addEventListener('change', e => { st.sort = e.target.value; render(); });
  $('#bv').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; st.v = b.dataset.v; $$('#bv button').forEach(c => c.classList.toggle('on', c === b)); render(); });
  render();
}

// ======================================================================
// REVIEWS
// ======================================================================
function reviewsView(m, params) {
  const st = { q: params.get('q') || '', s: params.get('s') || '', f: params.get('f') || '', u: params.get('u') || '', y: params.get('y') || '', c: params.get('c') || '', fl: params.get('fl') || '', sc: params.get('sc') || '', sort: params.get('sort') || 'newest', v: params.get('v') || 'cards' };
  const years = [...new Set(D.reviews.map(r => year(r.time)))].sort();
  const authors = D.users.filter(u => u.reviews).sort((a, b) => a.name.localeCompare(b.name, 'cs'));
  const regions = D.forums.filter(f => f.reviews);
  app.innerHTML = `
    <h1>Recenze</h1>
    <p class="muted">Body si každý dával po svém (0–10, 0–100, 4×25, nebo vůbec), proto je nesčítáme. U recenzentů s aspoň 10 bodovanými recenzemi ukazujeme navíc, jak vysoko je lahev v jejich vlastním žebříčku.</p>
    <div class="filters">
      <input type="search" id="rq" placeholder="Hledat v názvu…" value="${esc(st.q)}">
      <select id="rs"><option value="">Vše</option>${['whisky', 'spirits', 'general'].map(s => `<option value="${s}" ${st.s === s ? 'selected' : ''}>${SECTION[s]}</option>`).join('')}</select>
      <select id="rf"><option value="">Všechny kategorie</option>${regions.map(f => `<option value="${f.id}" ${+st.f === f.id ? 'selected' : ''}>${esc(forumLabel(f.id))} (${f.reviews})</option>`).join('')}</select>
      <select id="ru"><option value="">Všichni recenzenti</option>${authors.map(u => `<option value="${esc(u.id)}" ${st.u === u.id ? 'selected' : ''}>${esc(u.name)} (${u.reviews})</option>`).join('')}</select>
      <select id="ry"><option value="">Všechny roky</option>${years.map(y => `<option ${+st.y === y ? 'selected' : ''}>${y}</option>`).join('')}</select>
      <select id="rc"><option value="">Jakákoli barva</option>${[-3, -2, -1, 0, 1, 2, 3].map(c => `<option value="${c}" ${st.c === String(c) ? 'selected' : ''}>barva ${c > 0 ? '+' + c : c}</option>`).join('')}</select>
      <select id="rfl"><option value="">Jakákoli chuť</option>${D.stats.flavours.map((n, i) => `<option value="${i}" ${st.fl === String(i) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
      <label><input type="checkbox" id="rsc" ${st.sc ? 'checked' : ''}> jen s body</label>
      <label>Řadit <select id="rsort">${Object.entries({ newest: 'nejnovější', oldest: 'nejstarší', name: 'abecedně', abv: 'nejsilnější', len: 'nejdelší', rel: 'u autora nejlepší' }).map(([k, v]) => `<option value="${k}" ${st.sort === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <div class="seg" id="rv">${Object.entries({ cards: 'Karty', table: 'Tabulka', time: 'Časová osa' }).map(([k, v]) => `<button data-v="${k}" class="${st.v === k ? 'on' : ''}">${v}</button>`).join('')}</div>
    </div>
    <div class="count-line" id="rcount"></div>
    <div id="rlist"></div>`;
  let limit = 60;
  const render = () => {
    setParams(st);
    const q = norm(st.q);
    let list = D.reviews.filter(r =>
      (!st.s || D.F[r.f].section === st.s) && (!st.f || D.F[r.f].path.some(p => p.id === +st.f)) && (!st.u || r.u === st.u) &&
      (!st.y || year(r.time) === +st.y) && (st.c === '' || (r.color != null && Math.round(r.color) === +st.c)) &&
      (st.fl === '' || (r.fl >> +st.fl) & 1) && (!st.sc || r.score) && (!q || norm(r.name).includes(q)));
    const sorts = { newest: (a, b) => b.time - a.time, oldest: (a, b) => a.time - b.time, name: (a, b) => a.name.localeCompare(b.name, 'cs'), abv: (a, b) => (b.abv || 0) - (a.abv || 0), len: (a, b) => b.len - a.len, rel: (a, b) => (b.rel ?? -1) - (a.rel ?? -1) };
    list.sort(sorts[st.sort]);
    $('#rcount').textContent = plural(list.length, 'recenze', 'recenze', 'recenzí');
    const el = $('#rlist');
    if (st.v === 'time') { el.innerHTML = '<div class="panel" id="rtime"></div>'; reviewTimeline($('#rtime'), list); return; }
    const shown = list.slice(0, limit);
    if (st.v === 'cards') el.innerHTML = `<div class="rv-list">${shown.map(r => reviewCard(r)).join('')}</div>`;
    else el.innerHTML = `<div class="scroll-x"><table class="data"><thead><tr><th>Lahev</th><th>Recenzent</th><th>Datum</th><th>Kategorie</th><th class="num">Alkohol</th><th>Barva</th><th class="num">Body</th><th class="num">U autora</th></tr></thead><tbody>${shown.map(r => `<tr><td><a href="#/t/${r.t}?p=${r.p}">${esc(r.name)}</a></td><td>${userLink(r.u)}</td><td>${date(r.time)}</td><td>${esc(forumLabel(r.f))}</td><td class="num">${r.abv ? String(r.abv).replace('.', ',') + ' %' : ''}</td><td>${r.color != null ? `<span class="swatch" style="background:${colorFor(r.color)}"></span>` : ''}</td><td class="num">${esc(r.score || '')}</td><td class="num">${r.rel != null ? `<span data-tip="Lepší než ${r.rel} % ostatních recenzí tohoto autora">top ${100 - r.rel} %</span>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
    if (list.length > limit) { el.insertAdjacentHTML('beforeend', `<button class="btn ghost more" id="rmore">Načíst další</button>`); $('#rmore').onclick = () => { limit += 120; render(); }; }
  };
  const bind = (id, key, ev = 'change', val = e => e.target.value) => $(id).addEventListener(ev, e => { st[key] = val(e); limit = 60; render(); });
  let tmr; $('#rq').addEventListener('input', e => { clearTimeout(tmr); tmr = setTimeout(() => { st.q = e.target.value; limit = 60; render(); }, 150); });
  bind('#rs', 's'); bind('#rf', 'f'); bind('#ru', 'u'); bind('#ry', 'y'); bind('#rc', 'c'); bind('#rfl', 'fl'); bind('#rsort', 'sort');
  bind('#rsc', 'sc', 'change', e => e.target.checked ? '1' : '');
  $('#rv').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; st.v = b.dataset.v; $$('#rv button').forEach(c => c.classList.toggle('on', c === b)); render(); });
  render();
}

// dot timeline: x = time, y = reviewer lane (top reviewers), colour = barva
function reviewTimeline(el, list) {
  const counts = {};
  for (const r of list) counts[r.u] = (counts[r.u] || 0) + 1;
  const lanes = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 20).map(x => x[0]);
  const W = 1100, lh = 26, H = lanes.length * lh + 40, x0 = 120;
  const t0 = Math.min(...list.map(r => r.time)), t1 = Math.max(...list.map(r => r.time));
  const sx = t => x0 + (t - t0) / Math.max(1, t1 - t0) * (W - x0 - 10);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}">`;
  for (let y = year(t0); y <= year(t1); y++) { const t = Date.UTC(y, 0, 1) / 1000; if (t < t0) continue; s += `<line x1="${sx(t)}" x2="${sx(t)}" y1="0" y2="${H - 20}" stroke="#2a2219"/><text x="${sx(t)}" y="${H - 5}" text-anchor="middle">${y}</text>`; }
  lanes.forEach((u, i) => { s += `<text x="${x0 - 8}" y="${i * lh + 17}" text-anchor="end">${esc(D.U[u]?.name)}</text>`; });
  const lane = Object.fromEntries(lanes.map((u, i) => [u, i]));
  for (const r of list) {
    if (!(r.u in lane)) continue;
    s += `<a href="#/t/${r.t}?p=${r.p}"><circle cx="${sx(r.time).toFixed(1)}" cy="${lane[r.u] * lh + 13}" r="4.5" fill="${colorFor(r.color) || '#6b5a48'}" stroke="var(--surface-1)" stroke-width="1.5" data-tip="<b>${esc(r.name)}</b><br>${esc(D.U[r.u]?.name)} · ${date(r.time)}"/></a>`;
  }
  el.innerHTML = `<h3>Recenze v čase (20 nejaktivnějších autorů ve výběru)</h3><p class="muted">Každá tečka je jedna recenze, barva podle tagu „barva“.</p>` + s + '</svg>';
}

// ======================================================================
// FORUM ARCHIVE
// ======================================================================
function forumIndex() {
  const roots = D.forums.filter(f => !f.parent);
  const row = (f, depth) => `<div class="frow ${depth ? 'sub' : ''}" style="padding-left:${14 + depth * 22}px"><div><a href="#/f/${f.id}"><b>${esc(f.name)}</b></a>${f.desc ? `<div class="dim" style="font-size:.82rem">${esc(f.desc)}</div>` : ''}</div><div class="n">${fmt(f.topics)} vláken</div><div class="n">${fmt(f.posts)} příspěvků</div><div class="n">${f.reviews ? fmt(f.reviews) + ' recenzí' : ''}</div></div>`;
  const tree = (f, depth) => (f.cat ? '' : row(f, depth)) + D.forums.filter(c => c.parent === f.id).map(c => tree(c, f.cat ? depth : depth + 1)).join('');
  app.innerHTML = `<h1>Archiv fóra</h1><p class="muted">Všechna veřejná vlákna tak, jak je kdo napsal. Přílohy (fotky nahrané přímo na fórum) se bohužel nedochovaly, obrázky odkazované z jiných webů se zobrazí, pokud ty weby ještě žijí.</p>
  <div class="ftree">${roots.map(r => `<div class="cat"><h2>${esc(r.name)}</h2><div class="panel" style="padding:0">${r.cat ? tree(r, 0) : row(r, 0)}</div></div>`).join('')}</div>`;
}

function forumView(id) {
  const f = D.F[id];
  if (!f) return route404();
  const subs = D.forums.filter(c => c.parent === id);
  const topics = D.topics.filter(t => t.f === id).sort((a, b) => b.last - a.last);
  app.innerHTML = `<div class="muted"><a href="#/forum">Archiv</a> › ${f.path.slice(0, -1).map(p => `<a href="#/f/${p.id}">${esc(p.name)}</a> › `).join('')}</div>
  <h1>${esc(f.name)}</h1>${f.desc ? `<p class="muted">${esc(f.desc)}</p>` : ''}
  ${subs.length ? `<div class="cards">${subs.map(s => `<a class="card" href="#/f/${s.id}"><h3>${esc(s.name)}</h3><div class="meta">${fmt(s.topics)} vláken · ${fmt(s.posts)} příspěvků</div></a>`).join('')}</div>` : ''}
  <div class="scroll-x" style="margin-top:20px"><table class="data"><thead><tr><th>Vlákno</th><th>Založil</th><th class="num">Příspěvků</th><th class="num">Recenzí</th><th>Poslední</th></tr></thead><tbody>
  ${topics.map(t => `<tr><td><a href="#/t/${t.id}">${esc(t.title)}</a></td><td>${userLink(t.by)}</td><td class="num">${fmt(t.n)}</td><td class="num">${t.rv || ''}</td><td>${date(t.last)}</td></tr>`).join('')}</tbody></table></div>`;
}
function route404() { app.innerHTML = '<h1>Nenalezeno</h1><p><a href="#/">Zpět</a></p>'; }

const PAGE = 30;
async function topicView(id, asBottle, page = 1) {
  const t = D.T[id];
  if (!t) return route404();
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const posts = await fetch(`data/t/${id}.json`).then(r => r.json());
  const target = +params.get('p');
  if (target) { const i = posts.findIndex(p => p.id === target); if (i >= 0) page = Math.floor(i / PAGE) + 1; }
  const pages = Math.ceil(posts.length / PAGE);
  const f = D.F[t.f];
  const rs = D.byTopic[id] || [];
  const b = D.bottles.find(x => x.id === id);
  let head = '';
  if (b && (asBottle || page === 1) && f.section !== 'general') {
    const authors = [...new Set(rs.map(r => r.u))];
    const fl = D.stats.flavours.map((n, i) => [n, rs.filter(r => (r.fl >> i) & 1).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
    const wbs = [...new Set(rs.map(r => r.wb).filter(Boolean))];
    head = `<div class="bottle-head panel">${bottleSVG(b.id, b.color, 120, 240)}<div>
      <div class="kicker">${esc(forumLabel(t.f))}</div><h1>${esc(t.title)}</h1>
      <p>${plural(rs.length, 'recenze', 'recenze', 'recenzí')}${authors.length ? ' od ' + authors.map(userLink).join(', ') : ''}</p>
      <p>${b.abv ? `<span class="pill">${b.abv.toFixed(1).replace('.', ',')} % alk.</span>` : ''}${b.color != null ? `<span class="pill"><span class="swatch" style="background:${colorFor(b.color)}"></span> barva ${b.color > 0 ? '+' : ''}${b.color.toFixed(1).replace('.', ',')}</span>` : ''}${rs.filter(r => r.score).map(r => `<span class="pill score" data-tip="${esc(D.U[r.u]?.name)}${r.rel != null ? ` · u autora top ${100 - r.rel} %` : ''}">${esc(r.score)} b.</span>`).join('')}</p>
      ${fl.length ? `<p class="muted">Co v ní lidé cítili: ${fl.slice(0, 6).map(([n, c]) => `<b>${esc(n.toLowerCase())}</b> (${c}×)`).join(', ')}</p>` : ''}
      <p>${wbs.map(w => `<a class="tag-wb" href="https://www.whiskybase.com/whiskies/whisky/${w}" target="_blank" rel="noopener">Zobrazit na WhiskyBase #${w} ↗</a>`).join(' ')}</p>
    </div></div>`;
  }
  const pager = () => pages > 1 ? `<div class="pager">${Array.from({ length: pages }, (_, i) => i + 1).filter(p => p === 1 || p === pages || Math.abs(p - page) <= 3).map((p, i, a) => (i && p - a[i - 1] > 1 ? '<span>…</span>' : '') + (p === page ? `<span class="on">${p}</span>` : `<a href="#/t/${id}/${p}">${p}</a>`)).join('')}</div>` : '';
  app.innerHTML = `<div class="muted"><a href="#/forum">Archiv</a> › ${f.path.map(p => `<a href="#/f/${p.id}">${esc(p.name)}</a>`).join(' › ')}</div>
    ${head || `<h1>${esc(t.title)}</h1>`}
    <p class="muted">${plural(posts.length, 'příspěvek', 'příspěvky', 'příspěvků')} · ${date(t.first)} – ${date(t.last)}</p>
    ${pager()}
    <div>${posts.slice((page - 1) * PAGE, page * PAGE).map(p => {
      const u = D.U[p.u];
      return `<article class="post" id="p${p.id}"><div class="who">${userLink(p.u)}${u?.deleted ? '<div class="badge-gone">bývalý člen</div>' : ''}${rankBadge(u)}<div>${date(p.t)}</div></div><div class="body">${p.h}</div></article>`;
    }).join('')}</div>
    ${pager()}`;
  for (const sw of $$('.swatch[data-c]', app)) { const c = colorFor(parseFloat(String(sw.dataset.c).replace(',', '.'))); if (c) sw.style.background = c; }
  for (const img of $$('img.ext', app)) img.addEventListener('error', () => img.replaceWith(Object.assign(document.createElement('span'), { className: 'att', textContent: '🖼 obrázek už není dostupný' })));
  if (target) requestAnimationFrame(() => { const el = $('#p' + target); if (el) { el.scrollIntoView({ block: 'start' }); el.style.background = '#2a1c0f'; } });
}

// ======================================================================
// PEOPLE
// ======================================================================
function peopleView(m, params) {
  const st = { sort: params.get('sort') || 'posts', q: params.get('q') || '', gone: params.get('gone') ?? '1' };
  app.innerHTML = `<h1>Lidé</h1><p class="muted">Všichni, kdo kdy napsali veřejný příspěvek. Ve skleničce je „barva“ whisky, kterou člověk v průměru recenzoval, a čím víc psal, tím víc má nalito. Šedivější skleničky patří bývalým členům, jejichž účet byl později smazán, ale jejich slova zůstala.</p>
  <div class="filters"><input type="search" id="pq" placeholder="Hledat přezdívku…" value="${esc(st.q)}">
  <label>Řadit <select id="psort">${Object.entries({ posts: 'příspěvky', reviews: 'recenze', first: 'kdo přišel dřív', last: 'kdo vydržel déle', name: 'abecedně', chars: 'nejukecanější (znaků na příspěvek)' }).map(([k, v]) => `<option value="${k}" ${st.sort === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
  <label><input type="checkbox" id="pgone" ${st.gone === '1' ? 'checked' : ''}> i bývalí členové</label></div><div class="count-line" id="pcount"></div><div class="cards" id="plist"></div>`;
  const render = () => {
    setParams(st);
    const q = norm(st.q);
    const sorts = { posts: (a, b) => b.posts - a.posts, reviews: (a, b) => b.reviews - a.reviews, first: (a, b) => a.first - b.first, last: (a, b) => b.last - a.last, name: (a, b) => a.name.localeCompare(b.name, 'cs'), chars: (a, b) => b.chars / b.posts - a.chars / a.posts };
    const list = D.users.filter(u => (st.gone === '1' || !u.deleted) && (!q || norm(u.name).includes(q)) && (st.sort !== 'chars' || u.posts >= 20)).sort(sorts[st.sort]);
    $('#pcount').textContent = plural(list.length, 'člověk', 'lidé', 'lidí');
    $('#plist').innerHTML = list.slice(0, 300).map(userCard).join('');
  };
  $('#pq').addEventListener('input', e => { st.q = e.target.value; render(); });
  $('#psort').addEventListener('change', e => { st.sort = e.target.value; render(); });
  $('#pgone').addEventListener('change', e => { st.gone = e.target.checked ? '1' : '0'; render(); });
  render();
}

function span(a, b) {
  const d1 = new Date(a * 1000), d2 = new Date(b * 1000);
  let m = (d2.getFullYear() - d1.getFullYear()) * 12 + d2.getMonth() - d1.getMonth() - (d2.getDate() < d1.getDate() ? 1 : 0);
  const y = Math.floor(m / 12); m %= 12;
  const parts = [];
  if (y) parts.push(y === 1 ? '1 rok' : y <= 4 ? `${y} roky` : `${y} let`);
  if (m || !y) parts.push(m === 1 ? '1 měsíc' : m >= 2 && m <= 4 ? `${m} měsíce` : `${m} měsíců`);
  return parts.join(' a ');
}
function userView(id) {
  const u = D.U[id];
  if (!u) return route404();
  const rs = D.reviews.filter(r => r.u === id).sort((a, b) => b.time - a.time);
  const monthly = D.stats.userMonthly[id];
  const hours = D.stats.userHours[id];
  const forumCounts = {};
  for (const r of rs) forumCounts[r.f] = (forumCounts[r.f] || 0) + 1;
  const favForums = Object.entries(forumCounts).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const fl = D.stats.flavours.map((n, i) => [n, rs.filter(r => (r.fl >> i) & 1).length / Math.max(1, rs.length)]);
  const allFl = D.stats.flavours.map((n, i) => D.reviews.filter(r => (r.fl >> i) & 1).length / D.reviews.length);
  // tasting buddies: who reviewed the same bottles
  const mine = new Set(rs.map(r => r.t));
  const buddy = {};
  for (const r of D.reviews) if (r.u !== id && mine.has(r.t)) (buddy[r.u] ||= new Set()).add(r.t);
  const buddies = Object.entries(buddy).map(([k, s]) => [k, s.size]).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const days = Math.round((u.last - u.first) / 86400);
  app.innerHTML = `<div class="hero" style="grid-template-columns:auto 1fr;gap:24px;padding-top:10px">
    ${avatar(u, 120)}
    <div><div class="kicker">${u.deleted ? 'Bývalý člen' : 'Člen fóra'}</div><h1>${esc(u.name)}</h1>${rankBadge(u, true)}
    <p class="muted">${u.reg ? `Registrace ${date(u.reg)} · ` : ''}první příspěvek ${date(u.first)}, poslední ${date(u.last)} (${fmt(days)} dní na fóru, tedy ${span(u.first, u.last)})</p></div></div>
    <div class="counters" style="grid-template-columns:repeat(4,1fr)">
      <div class="counter"><b data-count="${u.posts}">0</b><span>příspěvků</span></div>
      <div class="counter"><b data-count="${u.reviews}">0</b><span>recenzí</span></div>
      <div class="counter"><b data-count="${u.topics}">0</b><span>vláken, kam psal(a)</span></div>
      <div class="counter"><b data-count="${Math.round(u.chars / Math.max(1, u.posts))}">0</b><span>znaků na příspěvek</span></div>
    </div>
    ${monthly ? `<div class="panel"><h3>Aktivita v čase</h3><div id="u-act"></div></div>` : ''}
    <div class="grid2">
      ${hours ? `<div class="panel"><h3>Kdy psal(a)</h3><div id="u-hours"></div></div>` : ''}
      ${rs.length >= 5 ? `<div class="panel"><h3>Chuťový profil</h3><p class="muted" style="font-size:.85rem">Jak často se ve recenzích objevuje daná skupina chutí, oproti průměru fóra (tenká čárka).</p><div id="u-fl"></div></div>` : ''}
    </div>
    ${favForums.length ? `<div class="grid2"><div class="panel"><h3>Nejčastěji recenzoval(a)</h3>${favForums.map(([f, n]) => `<div>${esc(forumLabel(+f))}: <b>${n}</b></div>`).join('')}</div>
    <div class="panel"><h3>Degustační parťáci</h3><p class="muted" style="font-size:.85rem">Kdo recenzoval nejvíc stejných lahví.</p>${buddies.map(([b, n]) => `<div>${userLink(b)}: <b>${plural(n, 'společná lahev', 'společné lahve', 'společných lahví')}</b></div>`).join('') || '<div class="dim">Nikdo, samorost.</div>'}</div></div>` : ''}
    ${rs.length ? `<h2>Recenze (${fmt(rs.length)})</h2><p><a href="#/recenze?u=${encodeURIComponent(id)}&v=table">Zobrazit v tabulce s filtry →</a></p><div class="rv-list">${rs.slice(0, 30).map(r => reviewCard(r)).join('')}</div>` : ''}`;
  animateCounters(app);
  if (monthly) barSeries($('#u-act'), D.stats.months, monthly);
  if (hours) hourBars($('#u-hours'), hours);
  if (rs.length >= 5) flavourBars($('#u-fl'), fl, allFl);
}

// ======================================================================
// SEARCH
// ======================================================================
$('#search').addEventListener('submit', e => { e.preventDefault(); const q = $('#search input').value.trim(); if (q) location.hash = '#/hledat/' + encodeURIComponent(q); });
function searchView(q) {
  const n = norm(q);
  const bottles = D.bottles.filter(b => b.key.includes(n)).sort((a, b) => b.reviews.length - a.reviews.length).slice(0, 60);
  const users = D.users.filter(u => norm(u.name).includes(n)).slice(0, 30);
  const topics = D.topics.filter(t => norm(t.title).includes(n) && D.F[t.f].section === 'general').slice(0, 40);
  app.innerHTML = `<h1>Hledání: ${esc(q)}</h1>
  ${users.length ? `<h2>Lidé (${users.length})</h2><div class="cards">${users.map(userCard).join('')}</div>` : ''}
  <h2>Lahve, které mají „${esc(q)}“ v názvu (${bottles.length})</h2>${users.length ? `<p class="muted">Recenze lidí najdete v jejich profilu nebo <a href="#/recenze?u=${encodeURIComponent(users[0].id)}&v=table">v tabulce recenzí</a>.</p>` : ''}<div class="cards">${bottles.map(b => `<a class="card bcard" href="#/lahev/${b.id}">${bottleSVG(b.id, b.color, 46, 92)}<div><h3>${esc(b.title)}</h3><div class="meta">${esc(forumLabel(b.f))} · ${plural(b.reviews.length, 'recenze', 'recenze', 'recenzí')}</div></div></a>`).join('') || '<p class="dim">Nic.</p>'}</div>
  ${topics.length ? `<h2>Vlákna</h2>${topics.map(t => `<div><a href="#/t/${t.id}">${esc(t.title)}</a> <span class="dim">· ${esc(forumLabel(t.f))}</span></div>`).join('')}` : ''}`;
}

// ======================================================================
// CHART HELPERS (hand-made SVG)
// ======================================================================
function niceMax(v) { const p = Math.pow(10, Math.floor(Math.log10(v || 1))); return Math.ceil(v / p / (v / p > 5 ? 2 : 1)) * p * (v / p > 5 ? 2 : 1); }
function monthLabel(m) { const [y, mm] = m.split('-'); return `${MONTHS[+mm - 1]} ${y}`; }

function areaChart(el, months, series, legendEl) {
  const keys = ['whisky', 'spirits', 'general'].filter(k => series[k]);
  const W = 1100, H = 260, L = 44, B = 24, T = 10;
  const totals = months.map((_, i) => keys.reduce((a, k) => a + series[k][i], 0));
  const max = niceMax(Math.max(...totals));
  const sx = i => L + i / (months.length - 1) * (W - L - 10), sy = v => H - B - v / max * (H - B - T);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Příspěvky po měsících">`;
  for (let k = 0; k <= 4; k++) { const v = max * k / 4; s += `<g class="grid"><line x1="${L}" x2="${W - 10}" y1="${sy(v)}" y2="${sy(v)}"/></g><text x="${L - 6}" y="${sy(v) + 4}" text-anchor="end">${fmt(v)}</text>`; }
  months.forEach((m, i) => { if (m.endsWith('-01')) s += `<text x="${sx(i)}" y="${H - 6}" text-anchor="middle">${m.slice(0, 4)}</text>`; });
  const acc = months.map(() => 0);
  for (const k of keys) {
    const top = months.map((_, i) => acc[i] + series[k][i]);
    const d = 'M' + top.map((v, i) => `${sx(i).toFixed(1)},${sy(v).toFixed(1)}`).join('L') + 'L' + [...acc].reverse().map((v, j) => `${sx(months.length - 1 - j).toFixed(1)},${sy(v).toFixed(1)}`).join('L') + 'Z';
    s += `<path d="${d}" fill="${SECTION_COLOR[k]}" opacity=".9" stroke="var(--surface-1)" stroke-width="1"/>`;
    top.forEach((v, i) => acc[i] = v);
  }
  // hover columns
  const cw = (W - L - 10) / months.length;
  months.forEach((m, i) => { s += `<rect x="${sx(i) - cw / 2}" y="${T}" width="${cw}" height="${H - B - T}" fill="transparent" data-tip="<b>${monthLabel(m)}</b><br>${keys.map(k => `${SECTION[k]}: ${fmt(series[k][i])}`).join('<br>')}<br>Celkem: ${fmt(totals[i])}"/>`; });
  el.innerHTML = s + '</svg>';
  if (legendEl) legendEl.innerHTML = keys.map(k => `<span><i style="background:${SECTION_COLOR[k]}"></i>${SECTION[k]}</span>`).join('');
}

function barSeries(el, months, vals) {
  const W = 1100, H = 150, L = 36, B = 22;
  const max = niceMax(Math.max(...vals));
  const bw = (W - L) / months.length;
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}">`;
  s += `<text x="${L - 6}" y="14" text-anchor="end">${max}</text><g class="grid"><line x1="${L}" x2="${W}" y1="${H - B}" y2="${H - B}"/></g>`;
  months.forEach((m, i) => {
    const h = vals[i] / max * (H - B - 10);
    if (vals[i]) s += `<rect x="${L + i * bw + 1}" y="${H - B - h}" width="${Math.max(1, bw - 2)}" height="${h}" rx="2" fill="var(--series-1)" data-tip="${monthLabel(m)}: <b>${vals[i]}</b>"/>`;
    if (m.endsWith('-01')) s += `<text x="${L + i * bw}" y="${H - 6}">${m.slice(0, 4)}</text>`;
  });
  el.innerHTML = s + '</svg>';
}

function hourBars(el, hours) {
  const W = 520, H = 160, B = 22, max = Math.max(...hours);
  const bw = W / 24;
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}">`;
  hours.forEach((v, h) => {
    const hh = v / max * (H - B - 8);
    s += `<rect x="${h * bw + 2}" y="${H - B - hh}" width="${bw - 4}" height="${hh}" rx="3" fill="${h < 6 ? 'var(--series-2)' : 'var(--series-1)'}" data-tip="${h}:00–${h}:59 · <b>${fmt(v)}</b> příspěvků"/>`;
    if (h % 3 === 0) s += `<text x="${h * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${h}h</text>`;
  });
  el.innerHTML = s + '</svg><div class="legend"><span><i style="background:var(--series-2)"></i>noc (0–6 h)</span><span><i style="background:var(--series-1)"></i>den</span></div>';
}

function flavourBars(el, fl, ref) {
  const max = Math.max(...fl.map(x => x[1]), ...ref, .01);
  el.innerHTML = fl.map(([n, v], i) => `<div style="display:grid;grid-template-columns:130px 1fr 44px;gap:8px;align-items:center;font-size:.85rem;margin:3px 0">
    <span>${esc(n)}</span><div style="position:relative;height:12px;background:var(--surface-2);border-radius:6px"><div style="width:${v / max * 100}%;height:100%;background:var(--series-1);border-radius:6px"></div><div style="position:absolute;left:${ref[i] / max * 100}%;top:-3px;bottom:-3px;width:2px;background:var(--text-primary)" data-tip="průměr fóra ${Math.round(ref[i] * 100)} %"></div></div><span class="muted" style="text-align:right">${Math.round(v * 100)} %</span></div>`).join('');
}

// ======================================================================
// STATISTICS
// ======================================================================
function statsView() {
  const { users, stats } = D;
  const active = users.filter(u => u.posts >= 1);
  const onePost = active.filter(u => u.posts === 1).length;
  app.innerHTML = `<h1>Statistiky</h1>
  <div class="panel" id="race-posts"><h3>Závod v počtu příspěvků</h3><p class="muted">Kumulativní počet příspěvků (bez skrytých sekcí). Pusťte si to a sledujte, jak se střídali tahouni fóra.</p>
    <div class="race-controls"><button class="btn rp">▶ Přehrát</button><input type="range" class="rs" min="0" max="${stats.months.length - 1}" value="${stats.months.length - 1}"><div class="race-date rd"></div></div>
    <div class="rc"></div></div>
  <div class="panel" id="race-reviews"><h3>Závod v počtu recenzí</h3><p class="muted">Kumulativní počet recenzí. Kdo kdy nasadil tempo a kdo vydržel nejdéle?</p>
    <div class="race-controls"><button class="btn rp">▶ Přehrát</button><input type="range" class="rs" min="0" max="${stats.months.length - 1}" value="${stats.months.length - 1}"><div class="race-date rd"></div></div>
    <div class="rc"></div></div>
  <div class="panel"><h3>Kdo kdy přišel a odešel</h3><p class="muted">Každá čára je jeden člověk s aspoň 30 příspěvky: od prvního po poslední příspěvek. Tloušťka podle počtu příspěvků.</p><div id="life"></div></div>
  <div class="grid2">
    <div class="panel"><h3>Kdy se psalo</h3><p class="muted">Den v týdnu × hodina. Čím světlejší, tím víc příspěvků.</p><div id="heat"></div></div>
    <div class="panel"><h3>Recenze podle roku</h3><div id="ryear"></div></div>
  </div>
  <div class="grid3">
    <div class="panel"><h3>Nejvíc příspěvků</h3>${rankList([...active].sort((a, b) => b.posts - a.posts).slice(0, 12), u => fmt(u.posts))}</div>
    <div class="panel"><h3>Nejvíc recenzí</h3>${rankList([...active].sort((a, b) => b.reviews - a.reviews).slice(0, 12), u => fmt(u.reviews))}</div>
    <div class="panel"><h3>Romanopisci</h3><p class="muted" style="font-size:.85rem">Nejdelší průměrný příspěvek (min. 50 příspěvků).</p>${rankList(active.filter(u => u.posts >= 50).sort((a, b) => b.chars / b.posts - a.chars / a.posts).slice(0, 10), u => fmt(Math.round(u.chars / u.posts)) + ' zn.')}</div>
    <div class="panel"><h3>Stručně a jasně</h3><p class="muted" style="font-size:.85rem">Nejkratší průměrný příspěvek (min. 50 příspěvků).</p>${rankList(active.filter(u => u.posts >= 50).sort((a, b) => a.chars / a.posts - b.chars / b.posts).slice(0, 10), u => fmt(Math.round(u.chars / u.posts)) + ' zn.')}</div>
    <div class="panel"><h3>Nejvěrnější</h3><p class="muted" style="font-size:.85rem">Nejdelší doba mezi prvním a posledním příspěvkem.</p>${rankList([...active].sort((a, b) => (b.last - b.first) - (a.last - a.first)).slice(0, 10), u => ((u.last - u.first) / 31557600).toFixed(1).replace('.', ',') + ' let')}</div>
    <div class="panel"><h3>Jednou a dost</h3><div class="bignum">${fmt(onePost)}</div><p class="muted">lidí napsalo za celou dobu přesně jeden příspěvek. Ahoj a sbohem!</p></div>
  </div>`;
  const ix = Object.fromEntries(stats.months.map((m, i) => [m, i]));
  const revMonthly = {};
  for (const r of D.reviews) { const d = new Date(r.time * 1000); const m = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; (revMonthly[r.u] ||= stats.months.map(() => 0))[ix[m]]++; }
  for (const k in revMonthly) if (revMonthly[k].reduce((a, b) => a + b, 0) < 10) delete revMonthly[k];
  const stops = [race($('#race-posts'), stats.userMonthly), race($('#race-reviews'), revMonthly)];
  cleanup = () => stops.forEach(f => f());
  lifelines($('#life'));
  heatmap($('#heat'), stats.heat);
  const yrs = {};
  for (const r of D.reviews) yrs[year(r.time)] = (yrs[year(r.time)] || 0) + 1;
  yearBars($('#ryear'), yrs);
}
function rankList(list, val) {
  return `<ol style="padding-left:1.4em;margin:0">${list.map(u => `<li style="margin:3px 0">${userLink(u.id)} <span class="muted" style="float:right">${val(u)}</span></li>`).join('')}</ol>`;
}

function race(root, userMonthly) {
  const { months } = D.stats;
  const ids = Object.keys(userMonthly);
  const cum = {};
  for (const id of ids) { let a = 0; cum[id] = userMonthly[id].map(v => (a += v)); }
  const N = 12, W = 1100, rowH = 34, H = N * rowH + 10, L = 150;
  const el = $('.rc', root);
  el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}"></svg>`;
  const svg = $('svg', el);
  const bars = {};
  for (const id of ids) {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.style.transition = 'transform .45s ease, opacity .45s';
    g.innerHTML = `<rect x="${L}" y="4" height="${rowH - 8}" rx="4" fill="${colorFor(D.U[id]?.avgColor) || avatarColor(id)}"></rect><text x="${L - 8}" y="${rowH / 2 + 4}" text-anchor="end" style="font-size:13px;fill:var(--text-primary)">${esc(D.U[id]?.name)}</text><text class="v" y="${rowH / 2 + 4}" style="font-size:12px"></text>`;
    g.style.opacity = 0;
    svg.appendChild(g);
    bars[id] = g;
  }
  let pos = months.length - 1, playing = null;
  const draw = (fi) => {
    const i = Math.floor(fi), frac = fi - i;
    const val = id => cum[id][i] + ((cum[id][Math.min(i + 1, months.length - 1)] - cum[id][i]) * frac);
    const top = ids.map(id => [id, val(id)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
    const max = top[0]?.[1] || 1;
    const rank = Object.fromEntries(top.slice(0, N).map((x, r) => [x[0], r]));
    for (const id of ids) {
      const g = bars[id];
      if (id in rank) {
        const v = val(id);
        g.style.opacity = 1;
        g.style.transform = `translateY(${rank[id] * rowH}px)`;
        const w = Math.max(2, v / max * (W - L - 70));
        g.firstChild.setAttribute('width', w);
        const t = g.querySelector('.v'); t.setAttribute('x', L + w + 6); t.textContent = fmt(Math.round(v));
      } else { g.style.opacity = 0; g.style.transform = `translateY(${N * rowH}px)`; }
    }
    $('.rd', root).textContent = monthLabel(months[i]);
  };
  draw(pos);
  const slider = $('.rs', root);
  slider.addEventListener('input', () => { stop(); pos = +slider.value; draw(pos); });
  const stop = () => { if (playing) cancelAnimationFrame(playing); playing = null; $('.rp', root).textContent = '▶ Přehrát'; };
  $('.rp', root).addEventListener('click', () => {
    if (playing) return stop();
    if (pos >= months.length - 1) pos = 0;
    $('.rp', root).textContent = '❚❚ Pauza';
    let last = performance.now();
    const tick = t => {
      pos = Math.min(months.length - 1, pos + (t - last) / 220); last = t;
      slider.value = Math.floor(pos); draw(pos);
      if (pos < months.length - 1) playing = requestAnimationFrame(tick); else stop();
    };
    playing = requestAnimationFrame(tick);
  });
  return stop;
}

function lifelines(el) {
  const list = D.users.filter(u => u.posts >= 30).sort((a, b) => a.first - b.first);
  const t0 = Math.min(...list.map(u => u.first)), t1 = Math.max(...list.map(u => u.last));
  const W = 1100, rh = 13, L = 110, H = list.length * rh + 30;
  const sx = t => L + (t - t0) / (t1 - t0) * (W - L - 10);
  const maxP = Math.max(...list.map(u => u.posts));
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}">`;
  for (let y = year(t0) + 1; y <= year(t1); y++) { const x = sx(Date.UTC(y, 0, 1) / 1000); s += `<line x1="${x}" x2="${x}" y1="0" y2="${H - 20}" stroke="#2a2219"/><text x="${x}" y="${H - 5}" text-anchor="middle">${y}</text>`; }
  list.forEach((u, i) => {
    const y = i * rh + 8, sw = 2 + Math.sqrt(u.posts / maxP) * 8;
    s += `<a href="#/u/${encodeURIComponent(u.id)}"><g data-tip="<b>${esc(u.name)}</b><br>${date(u.first)} – ${date(u.last)}<br>${fmt(u.posts)} příspěvků, ${fmt(u.reviews)} recenzí">
      <text x="${L - 6}" y="${y + 4}" text-anchor="end" style="font-size:10px">${esc(u.name)}</text>
      <line x1="${sx(u.first)}" x2="${Math.max(sx(u.first) + 3, sx(u.last))}" y1="${y}" y2="${y}" stroke="${u.deleted ? 'var(--text-muted)' : avatarColor(u.id)}" stroke-width="${sw.toFixed(1)}" stroke-linecap="round"/>
      <rect x="0" y="${y - rh / 2}" width="${W}" height="${rh}" fill="transparent"/></g></a>`;
  });
  el.innerHTML = s + '</svg><div class="legend"><span><i style="background:var(--text-muted)"></i>účet později smazán</span></div>';
}

function heatmap(el, heat) {
  const days = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];
  const W = 540, cw = 20, ch = 26, L = 30, max = Math.max(...heat.flat());
  let s = `<svg class="chart" viewBox="0 0 ${W} ${7 * ch + 24}">`;
  heat.forEach((row, d) => {
    s += `<text x="${L - 6}" y="${d * ch + 17}" text-anchor="end">${days[d]}</text>`;
    row.forEach((v, h) => {
      const k = Math.pow(v / max, .7);
      s += `<rect x="${L + h * cw + 1}" y="${d * ch + 1}" width="${cw - 2}" height="${ch - 2}" rx="3" fill="hsl(32 ${55 + k * 30}% ${10 + k * 55}%)" data-tip="${days[d]} ${h}:00 · <b>${fmt(v)}</b> příspěvků"/>`;
    });
  });
  for (let h = 0; h < 24; h += 3) s += `<text x="${L + h * cw + cw / 2}" y="${7 * ch + 16}" text-anchor="middle">${h}h</text>`;
  el.innerHTML = s + '</svg>';
}

function yearBars(el, yrs) {
  const ys = Object.keys(yrs).sort(), max = niceMax(Math.max(...Object.values(yrs)));
  const W = 540, H = 210, B = 22, L = 40, bw = (W - L) / ys.length;
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}"><text x="${L - 6}" y="14" text-anchor="end">${fmt(max)}</text>`;
  ys.forEach((y, i) => { const h = yrs[y] / max * (H - B - 10); s += `<rect x="${L + i * bw + 2}" y="${H - B - h}" width="${bw - 4}" height="${h}" rx="4" fill="var(--series-1)" data-tip="${y}: <b>${fmt(yrs[y])}</b> recenzí"/><text x="${L + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${String(y).slice(2)}</text>`; });
  el.innerHTML = s + '</svg>';
}

// ======================================================================
// FUN
// ======================================================================
function funView() {
  const { reviews, stats } = D;
  const colors = [-3, -2, -1, 0, 1, 2, 3].map(c => [c, reviews.filter(r => r.color != null && Math.round(r.color) === c).length]);
  const abv = {};
  for (let k = 35; k <= 66; k++) abv[k] = 0;
  for (const r of reviews) if (r.abv >= 35 && r.abv < 67) { const k = Math.floor(r.abv); abv[k] = (abv[k] || 0) + 1; }
  const strongest = [...reviews].filter(r => r.abv && r.abv <= 80).sort((a, b) => b.abv - a.abv).slice(0, 5);
  const longest = [...reviews].sort((a, b) => b.len - a.len).slice(0, 5);
  const popular = [...D.bottles].sort((a, b) => b.reviews.length - a.reviews.length).slice(0, 10);
  // night owls: share of posts between 0 and 5 h
  const owls = Object.entries(stats.userHours).map(([id, h]) => [id, h.slice(0, 5).reduce((a, b) => a + b, 0) / h.reduce((a, b) => a + b, 0)]).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const larks = Object.entries(stats.userHours).map(([id, h]) => [id, h.slice(5, 9).reduce((a, b) => a + b, 0) / h.reduce((a, b) => a + b, 0)]).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const stop = new Set(['trochu', 'lehce', 'hodně', 'velmi', 'není', 'výrazně', 'výrazná', 'výrazné', 'spíše', 'také', 'stále', 'potom', 'pak', 'jako', 'které', 'která', 'který', 'něco', 'nějaké', 'tóny', 'chuť', 'vůně', 'trocha', 'jemná', 'jemné', 'jemný', 'lehká', 'lehké', 'lehký', 'dlouhý', 'krátký', 'střední', 'středně', 'dost', 'když', 'jsem', 'však', 'nebo', 'ještě', 'tady', 'může', 'byla', 'bylo', 'další', 'celkem', 'docela', 'opět', 'hned', 'pouze', 'pořád', 'nejsem', 'není', 'mírně', 'aroma', 'dozvuk', 'chuti', 'vůni', 'nose', 'palate', 'finish', 'delší', 'kratší', 'příjemná', 'příjemné', 'příjemný', 'zase', 'nějaká', 'časem', 'později', 'trošku', 'teprve', 'hlavně', 'dlouhá', 'dlouhé', 'velice', 'mnohem', 'čistá', 'čisté', 'ústech', 'jazyku', 'trošku', 'zpočátku', 'nejdřív', 'nakonec', 'postupně', 'objevuje', 'objeví', 'přichází', 'cítit', 'cítím', 'vůbec', 'tělo', 'chutná', 'voní', 'skoro', 'přes', 'pěkně', 'pěkná', 'dobrá', 'dobré', 'spíš', 'jinak', 'tomu', 'tohle', 'něj', 'další', 'která', 'něco', 'mezi', 'kterou']);
  const words = stats.words.filter(([w]) => !stop.has(w)).slice(0, 80);
  const wmax = words[0]?.[1] || 1;
  // flavour profile per region
  const regions = [18, 23, 19, 22, 21, 20, 7, 15, 17, 29].map(id => D.F[id]).filter(Boolean);
  const prof = regions.map(f => { const rs = reviews.filter(r => D.F[r.f].path.some(p => p.id === f.id)); return [f, stats.flavours.map((_, i) => rs.filter(r => (r.fl >> i) & 1).length / Math.max(1, rs.length))]; });
  // tasting pairs across the forum
  const byT = D.byTopic, pairs = {};
  for (const t in byT) { const us = [...new Set(byT[t].map(r => r.u))].sort(); for (let i = 0; i < us.length; i++) for (let j = i + 1; j < us.length; j++) { const k = us[i] + '|' + us[j]; pairs[k] = (pairs[k] || 0) + 1; } }
  const topPairs = Object.entries(pairs).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const rand = reviews[Math.floor(Math.random() * reviews.length)];

  app.innerHTML = `<h1>Hrátky</h1><p class="muted">Statistiky pro radost, ne pro vědu.</p>
  <div class="grid2">
    <div class="panel"><h3>Náhodná recenze</h3><div id="rand">${reviewCard(rand)}</div><p><button class="btn ghost" id="rand-btn">Nalít jinou 🎲</button></p></div>
    <div class="panel"><h3>Nejrecenzovanější lahve</h3>${popular.map((b, i) => `<div style="display:flex;gap:10px;align-items:center;margin:4px 0">${bottleSVG(b.id, b.color, 16, 32)}<span style="flex:1">${i + 1}. <a href="#/lahev/${b.id}">${esc(b.title)}</a></span><b>${b.reviews.length}</b></div>`).join('')}</div>
  </div>
  <div class="panel"><h3>Barevné spektrum fóra</h3><p class="muted">Rozložení tagu „barva“ ve ${fmt(colors.reduce((a, c) => a + c[1], 0))} recenzích. Jakou barvu měly lahve, které jsme pili?</p>
    <div class="spectrum">${colors.map(([c, n]) => `<div style="flex:${n};background:${colorFor(c)}" data-tip="barva ${c > 0 ? '+' + c : c}: <b>${fmt(n)}</b> recenzí"></div>`).join('')}</div>
    <div class="legend" style="justify-content:space-between"><span>−3 světlá sláma</span><span>0 jantar</span><span>+3 mahagon</span></div></div>
  <div class="grid2">
    <div class="panel"><h3>Síla alkoholu</h3><p class="muted">Kolik recenzí připadá na kterou sílu (po 1 %). Nejvíc lahví má 40 %, tedy zákonné minimum pro whisky. Druhý vrchol na 46 % je typický pro lahve, které se nefiltrují za studena, a vpravo se táhne sudová síla.</p><div id="abv"></div></div>
    <div class="panel"><h3>Nejsilnější kousky</h3>${strongest.map(r => `<div style="margin:4px 0"><b class="bignum" style="font-size:1.4rem">${String(r.abv).replace('.', ',')} %</b> <a href="#/t/${r.t}?p=${r.p}">${esc(r.name)}</a> <span class="dim">(${esc(D.U[r.u]?.name)})</span></div>`).join('')}
      <h3 style="margin-top:20px">Nejdelší recenze</h3>${longest.map(r => `<div style="margin:4px 0"><a href="#/t/${r.t}?p=${r.p}">${esc(r.name)}</a> <span class="dim">· ${esc(D.U[r.u]?.name)} · ${fmt(r.len)} znaků</span></div>`).join('')}</div>
  </div>
  <div class="panel"><h3>Chuťová mapa regionů</h3><p class="muted">Jak často se v recenzích z daného regionu objevuje skupina chutí. Islay je cítit kouřem už z obrazovky.</p><div class="scroll-x"><div id="flmap"></div></div></div>
  <div class="panel"><h3>Slova, která jsme nejvíc používali</h3><p class="muted">Z aroma, chuti a dozvuku všech recenzí.</p>
    <div class="cloud">${words.sort((a, b) => a[0].localeCompare(b[0], 'cs')).map(([w, n]) => `<span style="font-size:${(0.8 + Math.sqrt(n / wmax) * 2.4).toFixed(2)}rem;opacity:${(.55 + n / wmax * .45).toFixed(2)}" data-tip="${esc(w)}: ${fmt(n)}×">${esc(w)}</span>`).join('')}</div></div>
  <div class="grid3">
    <div class="panel"><h3>Noční sovy 🦉</h3><p class="muted" style="font-size:.85rem">Podíl příspěvků mezi půlnocí a pátou ranní.</p>${owls.map(([id, v]) => `<div>${userLink(id)} <span class="muted" style="float:right">${Math.round(v * 100)} %</span></div>`).join('')}</div>
    <div class="panel"><h3>Ranní ptáčata 🐦</h3><p class="muted" style="font-size:.85rem">Podíl příspěvků mezi pátou a devátou ráno.</p>${larks.map(([id, v]) => `<div>${userLink(id)} <span class="muted" style="float:right">${Math.round(v * 100)} %</span></div>`).join('')}</div>
    <div class="panel"><h3>Degustační dvojice 🥃🥃</h3><p class="muted" style="font-size:.85rem">Kdo spolu recenzoval nejvíc stejných lahví.</p>${topPairs.map(([k, n]) => { const [a, b] = k.split('|'); return `<div>${userLink(a)} &amp; ${userLink(b)} <span class="muted" style="float:right">${n}</span></div>`; }).join('')}</div>
  </div>`;
  $('#rand-btn').onclick = () => { $('#rand').innerHTML = reviewCard(reviews[Math.floor(Math.random() * reviews.length)]); };
  // ABV histogram
  const ks = Object.keys(abv).map(Number).sort((a, b) => a - b), max = Math.max(...Object.values(abv));
  const W = 540, H = 220, B = 22, T = 24, bw = W / ks.length;
  const notes = { 40: '40 %', 43: '43 %', 46: '46 %' };
  $('#abv').innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}">${ks.map((k, i) => { const h = abv[k] / max * (H - B - T); return `<rect x="${i * bw + 1}" y="${H - B - h}" width="${bw - 2}" height="${h}" rx="2" fill="var(--series-1)" data-tip="${k} %: <b>${fmt(abv[k])}</b> recenzí"/>${notes[k] ? `<text x="${i * bw + bw / 2}" y="${H - B - h - 6}" text-anchor="middle" style="fill:var(--text-primary);font-weight:600">${notes[k]}</text>` : ''}${k % 5 === 0 ? `<text x="${i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${k}</text>` : ''}`; }).join('')}</svg>`;
  // flavour map (heat table)
  const fls = stats.flavours, cw = 78, L = 150, rh = 30;
  let s = `<svg class="chart" viewBox="0 0 ${L + fls.length * cw} ${prof.length * rh + 60}" style="min-width:900px">`;
  fls.forEach((n, j) => { s += `<text x="${L + j * cw + cw / 2}" y="40" text-anchor="middle" style="font-size:10px">${esc(n.split(' ')[0])}</text>`; });
  prof.forEach(([f, v], i) => {
    s += `<text x="${L - 8}" y="${50 + i * rh + 20}" text-anchor="end" style="font-size:12px;fill:var(--text-primary)">${esc(f.name)}</text>`;
    v.forEach((x, j) => { const k = Math.min(1, x / .8); s += `<rect x="${L + j * cw + 2}" y="${50 + i * rh + 2}" width="${cw - 4}" height="${rh - 4}" rx="4" fill="hsl(28 ${50 + k * 35}% ${10 + k * 50}%)" data-tip="${esc(f.name)} · ${esc(fls[j])}: <b>${Math.round(x * 100)} %</b> recenzí"/><text x="${L + j * cw + cw / 2}" y="${50 + i * rh + 19}" text-anchor="middle" style="fill:${k > .55 ? '#1a1510' : 'var(--text-secondary)'}">${Math.round(x * 100)}</text>`; });
  });
  $('#flmap').innerHTML = s + '</svg>';
}

// ---------- boot ----------
window.addEventListener('hashchange', route);
load().then(route).catch(e => { app.innerHTML = `<h1>Ups</h1><p>Data se nepodařilo načíst: ${esc(e.message)}</p>`; console.error(e); });
