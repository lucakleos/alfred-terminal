// Smart-money radar: insider and Congress trades checked against what was coming for each company
// (FDA dates, trial results, contracts, hearings, earnings), the politician's committees, how unusual the trade is,
// the person's track record, and what the news and Reddit say. Data: data/signals.json (collector/signals.py).
import { S, lazy } from './store.js';
import { esc, help, niceName, num, tk } from './ui.js';
import { card, dshort, signed } from './aitech.js';
import { elsewhereChips } from './views.js';

const TABS = [['radar', 'Radar'], ['catalysts', 'Catalyst calendar'], ['tracks', 'Politician track records'], ['how', 'How it works']];
const LVL = { strong: ['Strong', 'lv-s'], watch: ['Worth a look', 'lv-w'], low: ['Weak', 'lv-l'] };
const KIND = { fda: ['FDA decision', 'kc-fda'], adcom: ['FDA expert panel', 'kc-adc'], trial: ['Trial results', 'kc-tri'], contract: ['Federal contract', 'kc-con'], earnings: ['Earnings', 'kc-ear'] };
const PARTY = { D: 'Democrat', R: 'Republican', I: 'Independent' };
const today = () => new Date().toISOString().slice(0, 10);
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

let D = null;
const st = JSON.parse(sessionStorage.getItem('tt.radar') || '{}');
st.src ??= 'all'; st.lvl ??= 'watch'; st.side ??= 'buy'; st.ahead ??= false; st.mine ??= false; st.q ??= ''; st.sort ??= 'score'; st.n = 15;
st.ck ??= 'all'; st.ctr ??= false; st.tsort ??= 'trades';
const save = () => sessionStorage.setItem('tt.radar', JSON.stringify(st));

export const partyChip = (p, state) => (p ? `<span class="pty p${esc(p)}" title="${esc(PARTY[p] || p)}">${esc(p)}${state ? '-' + esc(state) : ''}</span>` : state ? `<span class="pty">${esc(state)}</span>` : '');

function ring(score, lvl) {
  const r = 20, c = 2 * Math.PI * r, f = Math.max(0, Math.min(100, score)) / 100;
  return `<svg class="ring ${LVL[lvl]?.[1] || ''}" viewBox="0 0 48 48" width="52" height="52"><circle cx="24" cy="24" r="${r}" class="rb"/>
    <circle cx="24" cy="24" r="${r}" class="rf" stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 24 24)"/>
    <text x="24" y="28" text-anchor="middle">${score}</text></svg>`;
}

// trade -> reported -> catalyst(s), with today marked
function timeline(s) {
  const cats = s.reasons.filter((r) => r.cat).map((r) => r.cat);
  const pts = [{ d: s.date, l: s.side === 'buy' ? 'Bought' : 'Sold', c: 'tl-t' }, { d: s.filed, l: 'Reported', c: 'tl-r' },
    ...cats.map((c) => ({ d: c.date, l: (KIND[c.kind] || [c.kind])[0] + (c.approx ? ' (about)' : ''), c: 'tl-c' }))].filter((p) => p.d);
  const t0 = pts.reduce((a, p) => (p.d < a ? p.d : a), today()), t1 = [...pts.map((p) => p.d), today()].reduce((a, d) => (d > a ? d : a));
  const span = Math.max(1, days(t0, t1));
  const x = (d) => (days(t0, d) / span) * 100;
  return `<div class="tl"><div class="tl-line"></div>
    ${pts.map((p, i) => `<div class="tl-p ${p.c}" style="left:${x(p.d).toFixed(1)}%"><i></i><span class="${i % 2 ? 'dn2' : ''}">${esc(p.l)}<b>${esc(dshort(p.d))}</b></span></div>`).join('')}
    <div class="tl-now" style="left:${x(today()).toFixed(1)}%"><span>today</span></div></div>`;
}

function buzz(b) {
  if (!b) return '';
  const tw = b.twits, rd = b.reddit;
  const heads = (b.news || []).slice(0, 3).map((h) => `<li><span class="tone t${h.tone > 0 ? 'p' : h.tone < 0 ? 'n' : 'z'}"></span><a href="${esc(h.url)}" target="_blank" rel="noopener">${esc(h.title)}</a> <span class="dim small">${esc(h.pub || '')}${h.trust && h.trust !== 'unverified' ? ' · ' + esc(h.trust) : ''}</span></li>`).join('');
  const meta = [
    b.nNews != null ? `${b.nNews} news stories in 3 weeks${b.tone ? ` · tone <span class="${b.tone > 0 ? 'up' : 'dn'}">${b.tone > 0 ? 'positive' : 'negative'}</span>` : ''}` : '',
    rd ? `Reddit: ${rd.mentions} mentions today (rank ${rd.rank})` : '',
    tw && tw.n ? `Stocktwits: <span class="up">${tw.bull} bullish</span> / <span class="dn">${tw.bear} bearish</span> of last ${tw.n}` : '',
  ].filter(Boolean).join(' · ');
  if (!heads && !meta) return '';
  return `<div class="sig-buzz"><div class="dim small">What people are saying ${help('Recent headlines (Google News) with how reliable the outlet is, Reddit mentions (ApeWisdom) and Stocktwits posts. Opinions, not facts: use them to see if the market already knows.')}</div>${heads ? `<ul>${heads}</ul>` : ''}${meta ? `<div class="small">${meta}</div>` : ''}</div>`;
}

export function sigCard(s, compact = false) {
  const L = LVL[s.level] || LVL.low;
  const isC = s.src === 'congress';
  const who = isC ? `<a href="#/congress/${encodeURIComponent(s.who)}">${esc(s.name || s.who)}</a> ${partyChip(s.party, s.state)} <span class="dim small">${esc(s.chamber || '')}</span>`
    : `<b>${esc(niceName(s.who || ''))}</b> <span class="dim small">${esc(s.role || 'insider')}</span>`;
  const verb = s.side === 'buy' ? '<span class="up">bought</span>' : '<span class="dn">sold</span>';
  const amt = isC ? esc(s.amount || '') : `$${num((s.value || 0) / 1000, 0)}K`;
  const stock = `${S.byT?.[s.t] ? tk(s.t) : `<a class="tk o" href="#/radar/radar/${encodeURIComponent(s.t)}">${esc(s.t)}</a>`} <span class="dim">${esc((s.co || '').slice(0, 40))}</span>`;
  const m = s.move || {};
  const rs = [...s.reasons].sort((a, b) => b.pts - a.pts);
  return `<article class="sig ${L[1]}${s.ahead ? ' ahead' : ''}">
    <div class="sig-l">${ring(s.score, s.level)}<span class="lv ${L[1]}">${L[0]}</span>${s.ahead ? '<span class="ah" title="A catalyst linked to this trade has not happened yet">still ahead</span>' : ''}</div>
    <div class="sig-m">
      <div class="sig-h">${who} ${verb} ${stock} <span class="amt">${amt}</span></div>
      <div class="dim small">${isC ? 'Politician' : 'Company insider'} · traded ${esc(dshort(s.date))} · reported ${esc(dshort(s.filed))}${s.industry ? ' · ' + esc(s.industry) : ''}${s.mcapM ? ` · $${num(s.mcapM >= 1000 ? s.mcapM / 1000 : s.mcapM, 1)}${s.mcapM >= 1000 ? 'B' : 'M'} company` : ''}</div>
      ${s.alsoAt?.length ? `<div class="small sig-also"><span class="dim">Also insider at ${help('Other listed companies where this person filed an insider form in the last 4 months (SEC daily index, whole market).')}</span> ${elsewhereChips(s.alsoAt, 6)}</div>` : ''}
      ${compact ? '' : timeline(s)}
      ${(() => {   // the three biggest reasons always show; the rest (and what people are saying) open on a click
        const li = (r) => `<li class="${r.pts < 0 ? 'neg' : ''}"><b>${r.pts > 0 ? '+' : ''}${r.pts}</b><span>${esc(r.text)}${r.cat?.source?.url ? ` <a href="${esc(r.cat.source.url)}" target="_blank" rel="noopener" class="small">source ↗</a>` : ''}${r.cat?.text && r.cat.kind !== 'earnings' ? `<em>“${esc(r.cat.text.slice(0, 200))}”</em>` : ''}</span></li>`;
        const more = rs.slice(3), bz = compact ? '' : buzz(s.buzz);
        return `<ul class="sig-r">${rs.slice(0, 3).map(li).join('')}</ul>${more.length || bz ? `<details class="ev-more"><summary>${more.length ? `${more.length} more reason${more.length > 1 ? 's' : ''}` : ''}${more.length && bz ? ' · ' : ''}${bz ? 'what people are saying' : ''}</summary>${more.length ? `<ul class="sig-r">${more.map(li).join('')}</ul>` : ''}${bz}</details>` : ''}`;
      })()}
    </div>
    <div class="sig-x">
      <div><span class="dim small">Since the trade</span>${signed(m.sinceTrade)}</div>
      <div><span class="dim small">Since reported ${help('What you could still have caught: the move since the day the trade became public.')}</span>${signed(m.sinceFiled)}</div>
      <div><span class="dim small">vs S&amp;P, 1 month</span>${signed(m.d20)}</div>
      <div><span class="dim small">vs S&amp;P, 3 months</span>${signed(m.d60)}</div>
      ${s.url ? `<a class="small" href="${esc(s.url)}" target="_blank" rel="noopener">${isC ? 'Official filing' : 'SEC Form 4'} ↗</a>` : ''}
    </div></article>`;
}

// signals for one company (used on company pages)
export async function radarFor(t) {
  try { D = D || await lazy('signals', 'signals.json'); } catch { return ''; }
  const list = (D.signals || []).filter((s) => s.t === t && s.level !== 'low').slice(0, 6);
  const cats = (D.catalysts || []).filter((c) => c.t === t).slice(0, 6);
  if (!list.length && !cats.length) return '';
  return card(`Smart-money radar for ${esc(t)} ${help('Trades by politicians and insiders in this stock, scored on whether something was coming for the company and how unusual the trade was. See the Smart-money radar page for how it works.')} <a href="#/radar/radar/${encodeURIComponent(t)}" class="small" style="float:right;text-transform:none;letter-spacing:0">Open radar →</a>`,
    `${cats.length ? `<div class="cat-mini">${cats.map((c) => `<span><b class="kc ${(KIND[c.kind] || [])[1] || ''}">${esc((KIND[c.kind] || [c.kind])[0])}</b> ${esc(c.approx ? c.label : dshort(c.date))}</span>`).join('')}</div>` : ''}
     <div class="sigs">${list.map((s) => sigCard(s, true)).join('') || '<div class="dim small">No scored trades yet.</div>'}</div>`);
}

function tabRadar(el, q) {
  if (q) st.q = q;
  const draw = () => {
    save();
    let L = D.signals || [];
    if (st.src !== 'all') L = L.filter((s) => s.src === st.src);
    if (st.lvl !== 'all') L = L.filter((s) => (st.lvl === 'strong' ? s.level === 'strong' : s.level !== 'low'));
    if (st.side !== 'both') L = L.filter((s) => s.side === st.side);
    if (st.ahead) L = L.filter((s) => s.ahead);
    if (st.mine) L = L.filter((s) => S.byT?.[s.t]);
    if (st.q) { const Q = st.q.toUpperCase(); L = L.filter((s) => s.t === Q || (s.who || '').toUpperCase().includes(Q) || (s.co || '').toUpperCase().includes(Q)); }
    const soon = (s) => s.reasons.filter((r) => r.cat && r.ahead).map((r) => r.cat.date).sort()[0] || '9999';
    L = [...L].sort(st.sort === 'new' ? (a, b) => (b.filed || '').localeCompare(a.filed || '') : st.sort === 'soon' ? (a, b) => soon(a).localeCompare(soon(b)) : (a, b) => b.score - a.score);
    const seg = (k, opts) => `<div class="seg2" data-k="${k}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(st[k]) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    el.innerHTML = `<div class="filters rfil">
        <input type="text" id="rq" placeholder="Ticker, company or person" value="${esc(st.q)}">
        ${seg('src', [['all', 'Everyone'], ['congress', 'Politicians'], ['insider', 'Company insiders']])}
        ${seg('lvl', [['strong', 'Strong'], ['watch', 'Strong + worth a look'], ['all', 'All scored']])}
        ${seg('side', [['buy', 'Buys'], ['sell', 'Sales'], ['both', 'Both']])}
        <label class="tg2"><input type="checkbox" id="rahead" ${st.ahead ? 'checked' : ''}> Catalyst still ahead</label>
        <label class="tg2"><input type="checkbox" id="rmine" ${st.mine ? 'checked' : ''}> My 41 only</label>
        <select id="rsort"><option value="score">Highest score</option><option value="new">Newest report</option><option value="soon">Catalyst soonest</option></select>
        <span class="dim small">${L.length} cases</span></div>
      <div class="sigs">${L.slice(0, st.n).map((s) => sigCard(s)).join('') || '<div class="card"><p class="dim">Nothing matches. Try "All scored" or both buys and sales.</p></div>'}</div>
      ${L.length > st.n ? `<button class="btn more" id="rmore">Show ${Math.min(25, L.length - st.n)} more (${L.length - st.n} left)</button>` : ''}`;
    el.querySelector('#rsort').value = st.sort;
    el.querySelectorAll('.seg2[data-k]').forEach((g) => (g.onclick = (e) => { const b = e.target.closest('button'); if (b) { st[g.dataset.k] = b.dataset.v; st.n = 15; draw(); } }));
    el.querySelector('#rq').onchange = (e) => { st.q = e.target.value.trim(); draw(); };
    el.querySelector('#rahead').onchange = (e) => { st.ahead = e.target.checked; draw(); };
    el.querySelector('#rmine').onchange = (e) => { st.mine = e.target.checked; draw(); };
    el.querySelector('#rsort').onchange = (e) => { st.sort = e.target.value; draw(); };
    const mo = el.querySelector('#rmore'); if (mo) mo.onclick = () => { st.n += 25; draw(); };
  };
  draw();
}

function tabCatalysts(el) {
  const draw = () => {
    save();
    let L = D.catalysts || [];
    if (st.ck !== 'all') L = L.filter((c) => c.kind === st.ck);
    if (st.ctr) L = L.filter((c) => c.signals?.length);
    const months = {};
    for (const c of L) (months[c.date.slice(0, 7)] ||= []).push(c);
    const seg = `<div class="seg2" data-k="ck">${[['all', 'All'], ['fda', 'FDA decisions'], ['adcom', 'FDA panels'], ['trial', 'Trial results'], ['contract', 'Contracts']].map(([v, l]) => `<button data-v="${v}" class="${st.ck === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    el.innerHTML = `<div class="filters">${seg}<label class="tg2"><input type="checkbox" id="ctr" ${st.ctr ? 'checked' : ''}> Only stocks someone traded</label><span class="dim small">${L.length} events</span></div>
      ${Object.keys(months).sort().map((m, mi) => card(`${new Date(m + '-15').toLocaleString('en', { month: 'long', year: 'numeric' })} <span class="dim small" style="text-transform:none;letter-spacing:0">${months[m].length} date${months[m].length > 1 ? 's' : ''}</span>`,
        `<div class="catl">${months[m].map((c) => `<div class="cat ${c.signals?.length ? 'traded' : ''}">
          <div class="cat-d"><b>${c.approx ? esc(c.label) : esc(dshort(c.date))}</b><em>${c.date >= today() ? `in ${days(today(), c.date)} days` : `${days(c.date, today())} days ago`}</em></div>
          <div><div class="ev-tags"><span class="kc ${(KIND[c.kind] || [])[1] || ''}">${esc((KIND[c.kind] || [c.kind])[0])}</span>${S.byT?.[c.t] ? tk(c.t) : `<b>${esc(c.t)}</b>`} <span class="dim">${esc((c.co || '').slice(0, 50))}</span>${c.approx ? ' <span class="tg">approximate</span>' : ''}</div>
            <div class="ev-s">${esc(c.title)}${c.text ? ` · <span class="dim">“${esc(c.text.slice(0, 220))}”</span>` : ''}</div>
            <div class="small">${c.signals?.length ? `<a href="#/radar/radar/${encodeURIComponent(c.t)}" class="hot">${c.signals.length} radar case${c.signals.length > 1 ? 's' : ''} in this stock →</a> · ` : ''}<span class="dim">Source:</span> <a href="${esc(c.source?.url)}" target="_blank" rel="noopener">${esc(c.source?.name || '')} ↗</a></div></div></div>`).join('')}</div>`, mi >= 2 ? 'shut' : '')).join('') || card('', '<p class="dim">No catalysts found yet. They appear after the next daily robot run.</p>')}
      <p class="dim small">FDA decision dates come from what each company wrote in its own SEC filings (EDGAR full-text search for "PDUFA"); the FDA itself does not publish them. Panels: FDA advisory committee calendar. Trials: ClinicalTrials.gov (primary completion date, phase 2 and 3). Contracts: USAspending.gov.</p>`;
    el.querySelector('.seg2').onclick = (e) => { const b = e.target.closest('button'); if (b) { st.ck = b.dataset.v; draw(); } };
    el.querySelector('#ctr').onchange = (e) => { st.ctr = e.target.checked; draw(); };
  };
  draw();
}

function tabTracks(el) {
  const draw = () => {
    save();
    const key = { trades: (r) => -r.trades, avg60: (r) => -(r.n20 >= 3 ? r.avg60 ?? -999 : -999), avg20: (r) => -(r.n20 >= 3 ? r.avg20 ?? -999 : -999), hit: (r) => -(r.n20 >= 3 ? r.hit20 ?? -1 : -1) }[st.tsort] || ((r) => -r.trades);
    const L = [...(D.tracks || [])].sort((a, b) => key(a) - key(b));
    const th = (k, l, tip = '') => `<th class="r sortable" data-k="${k}">${l}${tip ? ' ' + help(tip) : ''}${st.tsort === k ? ' ↓' : ''}</th>`;
    el.innerHTML = card(`How politicians' trades worked out ${help('For each buy we compare the stock with the S&P 500 over the next month (about 20 trading days) and 3 months. Positive = the stock beat the market. Only trades with price data are measured, and a handful of trades proves nothing.')}`,
      `<div class="scrollx"><table class="grid"><thead><tr><th>Member</th><th>Committees</th>${th('trades', 'Trades')}<th class="r">Buys measured</th>${th('avg20', 'Buys vs S&amp;P, 1 month')}${th('avg60', 'Buys vs S&amp;P, 3 months')}${th('hit', 'Beat the market', 'Share of their buys that beat the S&P 500 over the next month.')}<th class="r">Sales avoided ${help('How much the stock fell (+) or rose (−) vs the S&P 500 in the month after they sold. Positive = good timing.')}</th><th>Last trade</th></tr></thead><tbody>
      ${L.map((r) => `<tr><td><a href="#/congress/${encodeURIComponent(r.who)}">${esc(r.name || r.who)}</a> ${partyChip(r.party, r.state)}<div class="dim small">${esc(r.chamber || '')}${r.managed ? ` · ${r.managed} managed-account trades` : ''}</div></td>
        <td class="small dim" style="min-width:230px;max-width:320px">${esc((r.committees || []).map((c) => c.replace(/^(House |Senate |Joint )?((Permanent|Select|Special) )*(Committee|Subcommittee) (on|to) (the )?/, '').replace(/^Investigate the Remaining Questions Surrounding /, '')).slice(0, 3).join(' · '))}</td>
        <td class="r">${r.trades}</td><td class="r">${r.n20 || 0}</td><td class="r">${r.n20 ? signed(r.avg20) : '<span class="dim">–</span>'}</td><td class="r">${r.n20 ? signed(r.avg60) : '<span class="dim">–</span>'}</td>
        <td class="r">${r.hit20 != null ? r.hit20 + '%' : '<span class="dim">–</span>'}</td><td class="r">${signed(r.sellAvoid20)}</td><td>${esc(dshort(r.last))}</td></tr>`).join('')}</tbody></table></div>`);
    el.querySelector('thead').onclick = (e) => { const t = e.target.closest('th[data-k]'); if (t) { st.tsort = t.dataset.k; draw(); } };
  };
  draw();
}

function tabHow(el) {
  el.innerHTML = `<div class="cols2e">${card('What the radar looks for', `<p>A trade on its own says little. The radar asks the questions a journalist or a regulator would ask about each trade:</p>
      <ol class="how">
        <li><b>Was something coming?</b> An FDA decision, an FDA expert panel, trial results, a government contract or earnings, soon after the trade.</li>
        <li><b>Could they know?</b> Does the politician sit on a committee that oversees that industry, or did their committee hold a hearing about the company?</li>
        <li><b>Is it unusual?</b> Bigger than their usual trades, a first-ever buy, options, reported late, in their own account (not a professionally managed one).</li>
        <li><b>Are others doing it?</b> Several politicians, or the company's own executives, buying at the same time.</li>
        <li><b>Do they have a record?</b> How their past buys did against the S&amp;P 500.</li>
        <li><b>What does the market say?</b> Headlines, Reddit and Stocktwits on the stock, to see if the news is already out.</li></ol>
      <p>Each check adds points (table on the right). 55+ = <span class="lv lv-s">Strong</span>, 35 to 54 = <span class="lv lv-w">Worth a look</span>. Every point shows its reason and source on the card.</p>`)}
    ${card('Points', `<table class="grid"><thead><tr><th style="width:45%">Check</th><th>Points</th></tr></thead><tbody>${(D.how || []).map(([a, b]) => `<tr><td style="white-space:normal;width:45%">${esc(a)}</td><td class="small" style="white-space:normal;color:var(--sub)">${esc(b)}</td></tr>`).join('')}</tbody></table>`)}</div>
    <div class="cols2e">${card('Sources (all free)', `<ul class="how">
        <li>Trades: Senate and House STOCK Act reports; SEC Form 4 (company insiders).</li>
        <li>Who sits where: the public congress-legislators dataset (party, state, committees).</li>
        <li>FDA decision dates: the companies' own SEC filings (EDGAR full-text search for "PDUFA").</li>
        <li>FDA expert panels: FDA advisory committee calendar. Trials: ClinicalTrials.gov.</li>
        <li>Contracts: USAspending.gov. Hearings: senate.gov schedule. Earnings: Nasdaq.</li>
        <li>Prices: Nasdaq daily closes. Opinions: Google News, ApeWisdom (Reddit), Stocktwits.</li></ul>`)}
      ${card('Keep in mind', `<ul class="how">
        <li>Politicians can report up to 45 days late, so many cases are old news by the time they appear. <b>"Still ahead"</b> marks the ones where the catalyst has not happened yet.</li>
        <li>A high score is a reason to look closer, not proof that anyone knew anything or broke a rule.</li>
        <li>Trades in professionally managed accounts lose points: the politician usually doesn't choose them.</li>
        <li>FDA dates are what the company said; the FDA can decide early or late.</li>
        <li>Robots refresh it once a day; ${(D.tracks || []).filter((r) => r.member).length} of ${(D.tracks || []).length} trading politicians are matched to their committees.</li></ul>`)}</div>
    <p class="dim small">Last run ${esc(D.generated || '')}${Object.keys(D.errors || {}).length ? ` · sources that failed this time: ${esc(Object.keys(D.errors).join(', '))}` : ''}.</p>`;
}

export async function radarPage(el, tab = 'radar', q = '') {
  try { D = await lazy('signals', 'signals.json'); } catch { D = null; }
  if (!D) { el.innerHTML = '<h2>Smart-money radar</h2><div class="card"><p class="dim">The radar fills in after the next daily robot run.</p></div>'; return; }
  if (!TABS.some(([k]) => k === tab)) tab = 'radar';
  const sig = D.signals || [], cat = D.catalysts || [];
  const strong = sig.filter((s) => s.level === 'strong'), watch = sig.filter((s) => s.level === 'watch');
  const ahead = sig.filter((s) => s.ahead && s.level !== 'low');
  const fda90 = cat.filter((c) => (c.kind === 'fda' || c.kind === 'adcom') && c.date >= today() && days(today(), c.date) <= 90);
  const best = [...(D.tracks || [])].filter((r) => r.n20 >= 5 && r.avg60 != null).sort((a, b) => b.avg60 - a.avg60)[0];
  const tile = (l, v, s, href, tip) => `<a class="pt" href="${href}"><span class="l">${l}${tip ? ' ' + help(tip) : ''}</span><span class="v">${v}</span><span class="s">${s}</span></a>`;
  el.innerHTML = `<h2>Smart-money radar</h2><p class="lede">Trades by politicians and company insiders, checked against what was coming for each company (FDA decisions, trial results, contracts, hearings, earnings), who could have known, how unusual the trade was and how the person's past trades did. It looks for the trades worth a closer look, not proof of wrongdoing.</p>
    <div class="pulse">
      ${tile('Strong cases', strong.length, 'score 55 or more', '#/radar/radar', 'Trades where several warning signs line up.')}
      ${tile('Worth a look', watch.length, 'score 35 to 54', '#/radar/radar')}
      ${tile('Catalyst still ahead', ahead.length, 'you can still act', '#/radar/radar', 'Cases where the event linked to the trade has not happened yet.')}
      ${tile('FDA dates, next 90 days', fda90.length, `${cat.filter((c) => c.kind === 'trial' && c.date >= today()).length} trial results due`, '#/radar/catalysts')}
      ${tile('Politicians tracked', (D.tracks || []).length, `${(D.tracks || []).filter((r) => r.member).length} matched to their committees`, '#/radar/tracks')}
      ${tile('Best track record', best ? `<span class="sm">${esc(best.name || best.who)}</span>` : '–', best ? `buys ${best.avg60 > 0 ? '+' : ''}${num(best.avg60, 1)}% vs S&amp;P after 3 months` : 'needs 5+ measured buys', '#/radar/tracks')}
    </div>
    <div class="tabs">${TABS.map(([k, l]) => `<a href="#/radar/${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div>
    <div id="rtab"></div>`;
  const body = el.querySelector('#rtab');
  ({ radar: (b) => tabRadar(b, q), catalysts: tabCatalysts, tracks: tabTracks, how: tabHow })[tab](body);
}
