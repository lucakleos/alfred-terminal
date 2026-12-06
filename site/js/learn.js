// Glossary page: every explanation behind the "i" icons, searchable, A to Z.
import { allTerms } from './glossary.js';
import { esc } from './ui.js';

let q = '';
export function glossaryPage(el) {
  const all = allTerms();
  const draw = () => {
    const t = q.trim().toLowerCase();
    const list = all.filter((x) => !t || [x.title, ...x.also, x.text].join(' ').toLowerCase().includes(t));
    const groups = {}; list.forEach((x) => { const k = /[a-z]/i.test(x.title[0]) ? x.title[0].toUpperCase() : '#'; (groups[k] = groups[k] || []).push(x); });
    el.querySelector('#gl').innerHTML = list.length ? Object.entries(groups).map(([k, xs]) => `<div class="rmonth">${k}</div><div class="glist">${xs.map((x) => `<div class="gterm"><b>${esc(x.title)}</b>${x.where ? ` <span class="pill">${esc(x.where)}</span>` : ''}
      <p>${esc(x.text)}</p>${x.also.filter((a) => a.trim() && a.toLowerCase() !== x.title.toLowerCase()).length ? `<span class="dim small">Also shown as: ${x.also.map(esc).join(' · ')}</span>` : ''}</div>`).join('')}</div>`).join('')
      : '<p class="dim">No term matches. Try a shorter word.</p>';
    el.querySelector('#gcount').textContent = `${list.length} of ${all.length} terms`;
  };
  el.innerHTML = `<h2>Glossary</h2><p class="lede">Every finance word on the site, explained in plain English. These are the same explanations you see when you hover an <span class="help" data-tip="Like this one.">i</span> icon.</p>
    <div class="filters"><input id="gq" type="search" placeholder="Search a word, e.g. margin, yield, insider" value="${esc(q)}" style="min-width:320px"><span class="dim" id="gcount"></span></div><div id="gl"></div>`;
  el.querySelector('#gq').oninput = (e) => { q = e.target.value; draw(); };
  draw();
}
