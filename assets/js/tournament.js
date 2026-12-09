/* HACDC public Tournament page — READ-ONLY. All data comes from Supabase (published tournaments only, enforced by RLS);
 * rankings come from the database function tournament_standings(). Nothing is written from this page. */
import { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_JS_URL } from './supabase-config.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => String(+Number(n).toFixed(2));
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const day = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' }) : '');
const root = $('#trnRoot');
const STAGE = { league: 'League', semi_final: 'Semi-final', final: 'Final' };

let sb = null, state = null, pollTimer = null, rtTimer = null;
const ui = { catId: null, filter: 'all', tid: new URLSearchParams(location.search).get('t') };

const msg = (title, text, extra = '') => { root.innerHTML = `<div class="trn-state glass-panel"><h2>${esc(title)}</h2><p>${esc(text)}</p>${extra}</div>`; };
const configured = () => /^https:\/\/.+/.test(SUPABASE_URL) && SUPABASE_ANON_KEY.length > 20;

async function client() {
  if (sb) return sb;
  const { createClient } = await import(SUPABASE_JS_URL);
  sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  return sb;
}
const ok = async (q) => { const { data, error } = await q; if (error) throw error; return data; };

/* ---------------------------------------------------------------- data ---- */
async function listTournaments() {
  const c = await client();
  return ok(c.from('tournaments').select('id,name,status,tournament_date').order('tournament_date', { ascending: false }));
}
async function loadTournament(id) {
  const c = await client();
  const t = await ok(c.from('tournaments').select('*').eq('id', id).maybeSingle());
  if (!t) return null;
  const cats = await ok(c.from('tournament_categories').select('*').eq('tournament_id', id).order('sort_order'));
  const ids = cats.map((x) => x.id);
  if (!ids.length) return { t, cats, teams: [], groups: [], groupTeams: [], rounds: [], matches: [], quals: [], finals: [], standings: {} };
  const [teams, groups, groupTeams, rounds, matches, quals, finals] = await Promise.all([
    ok(c.from('tournament_teams').select('*').in('category_id', ids)),
    ok(c.from('tournament_groups').select('*').in('category_id', ids).order('sort_order')),
    ok(c.from('tournament_group_teams').select('*').in('category_id', ids)),
    ok(c.from('tournament_rounds').select('*').in('category_id', ids).order('round_number')),
    ok(c.from('tournament_matches').select('*').in('category_id', ids).order('created_at')),
    ok(c.from('tournament_qualifications').select('*').in('category_id', ids).order('position')),
    ok(c.from('tournament_final_results').select('*').in('category_id', ids)),
  ]);
  const mids = matches.map((m) => m.id);
  const scores = mids.length ? await ok(c.from('tournament_match_scores').select('*').in('match_id', mids)) : [];
  const sc = new Map(scores.map((s) => [s.match_id, s]));
  const st = await Promise.all(ids.map(async (cid) => [cid, await ok(c.rpc('tournament_standings', { p_category_id: cid }))]));
  return { t, cats, teams, groups, groupTeams, rounds, matches: matches.map((m) => ({ ...m, score: sc.get(m.id) || null })), quals, finals, standings: Object.fromEntries(st) };
}

/* -------------------------------------------------------------- render ---- */
function render() {
  const { t, cats, teams, matches } = state;
  if (!cats.length) { root.innerHTML = head() + `<section class="section container"><div class="trn-state glass-panel"><h2>Categories coming soon</h2><p>The organisers have not added any competition category yet.</p></div></section>`; return bind(); }
  if (!cats.find((c) => c.id === ui.catId)) ui.catId = cats[0].id;
  const cat = cats.find((c) => c.id === ui.catId);
  const real = matches.filter((m) => m.status !== 'bye' && m.stage === 'league');
  root.innerHTML = `${head()}
  <section class="section container trn-body">
    <div class="trn-tiles" aria-label="Tournament overview">${[['Teams', teams.length], ['Categories', cats.length], ['Matches', matches.filter((m) => m.status !== 'bye').length], ['Completed', matches.filter((m) => m.status === 'completed').length], ['Upcoming', matches.filter((m) => m.status === 'upcoming').length]].map(([k, v]) => `<div class="trn-tile"><b>${v}</b><span>${k}</span></div>`).join('')}</div>
    ${t.competition_info ? `<div class="trn-info glass-panel"><h3>Competition information</h3><p>${esc(t.competition_info).replace(/\n/g, '<br>')}</p></div>` : ''}
    <div class="trn-cats filter-group" role="tablist" aria-label="Category">${cats.map((c) => `<button type="button" role="tab" class="filter-button ${c.id === ui.catId ? 'active' : ''}" aria-selected="${c.id === ui.catId}" data-cat="${c.id}">${esc(c.name)}</button>`).join('')}</div>
    ${standingsHTML(cat)}${scheduleHTML(cat)}${resultsHTML(cat)}${qualHTML(cat)}${finalHTML(cat)}
  </section>`;
  bind();
}
function head() {
  const { t, cats, teams } = state;
  return `<section class="page-hero"><div class="page-hero-orb"></div><div class="container page-hero-content"><span class="eyebrow">${esc(t.status.toUpperCase())}</span><h1>${esc(t.name)}</h1>
    ${t.description ? `<p>${esc(t.description)}</p>` : ''}<p class="trn-meta">${esc(day(t.tournament_date))}${t.end_date ? ` – ${esc(day(t.end_date))}` : ''} · ${teams.length} teams · ${cats.length} categor${cats.length === 1 ? 'y' : 'ies'}</p>
    ${state.list.length > 1 ? `<label class="trn-pick"><span class="sr-only">Choose tournament</span><select id="trnPick">${state.list.map((x) => `<option value="${x.id}" ${x.id === t.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>` : ''}</div></section>`;
}
const names = () => new Map(state.teams.map((x) => [x.id, x]));
const logo = (tm) => (tm?.logo_url ? `<img class="trn-logo" src="${esc(tm.logo_url)}" alt="" loading="lazy" width="22" height="22">` : '');

function standingsHTML(cat) {
  const rows = state.standings[cat.id] || [];
  const groups = [...new Map(rows.map((r) => [r.group_id || 'none', r.group_name])).entries()];
  const body = !rows.length ? '<p class="trn-empty">No teams in this category yet.</p>' : groups.map(([gid, gn]) => `
    <div class="trn-card glass-panel"><h3>${esc(gn || 'Point table')}</h3><div class="trn-scroll"><table class="trn-table" aria-label="${esc(gn || 'Point table')}"><thead><tr><th>Rank</th><th class="l">Team</th><th><abbr title="Played">P</abbr></th><th><abbr title="Won">W</abbr></th><th><abbr title="Lost">L</abbr></th><th><abbr title="Draw">D</abbr></th><th>Total marks</th><th>Points</th></tr></thead><tbody>
    ${rows.filter((r) => (r.group_id || 'none') === gid).map((r) => `<tr><td><b>${r.is_tied && r.played ? '= ' : ''}${r.rank}</b></td><td class="l">${logo(names().get(r.team_id))}${esc(r.team_name)}</td><td>${r.played}</td><td>${r.won}</td><td>${r.lost}</td><td>${r.drawn}</td><td>${num(r.total_marks)}</td><td><b>${r.points}</b></td></tr>`).join('')}</tbody></table></div></div>`).join('');
  return `<h2 class="trn-h">Standings</h2>${body}${rows.some((r) => r.is_tied && r.played) ? '<p class="trn-note">“=” means teams are level on points and total marks and share the same rank.</p>' : ''}`;
}

function matchCard(m, tm) {
  const A = tm.get(m.team_a_id), B = m.team_b_id ? tm.get(m.team_b_id) : null;
  if (!B) return `<li class="trn-match is-bye"><span class="trn-code">${esc(m.match_code)}</span><div class="trn-teams"><b>${logo(A)}${esc(A?.name)}</b><span class="trn-badge">Bye</span></div><p class="trn-sub">${esc(A?.name)} has a bye in this round (no points).</p></li>`;
  const done = m.status === 'completed', w = m.winner_team_id;
  return `<li class="trn-match ${m.status}"><span class="trn-code">${esc(m.match_code)}</span>
    <div class="trn-teams"><span class="${w === m.team_a_id ? 'win' : ''}">${logo(A)}${esc(A?.name)}</span><b class="trn-score">${done && m.score ? `${num(m.score.score_a)} – ${num(m.score.score_b)}` : 'vs'}</b><span class="${w === m.team_b_id ? 'win' : ''}">${logo(B)}${esc(B?.name)}</span></div>
    <p class="trn-sub"><span class="trn-badge ${m.status}">${esc(m.status[0].toUpperCase() + m.status.slice(1))}</span>${m.scheduled_at ? ` ${esc(when(m.scheduled_at))}` : ''}${done ? (m.result === 'draw' ? ' · Draw' : ` · Winner: ${esc(tm.get(w)?.name)}`) : ''}</p></li>`;
}
function scheduleHTML(cat) {
  const tm = names(), gn = new Map(state.groups.map((g) => [g.id, g.name]));
  const league = state.matches.filter((m) => m.category_id === cat.id && m.stage === 'league');
  const keep = (m) => ui.filter === 'all' || (ui.filter === 'upcoming' && m.status === 'upcoming') || (ui.filter === 'completed' && m.status === 'completed');
  const rounds = state.rounds.filter((r) => r.category_id === cat.id && r.stage === 'league');
  const blocks = rounds.map((r) => {
    const ms = league.filter((m) => m.round_id === r.id && keep(m)); if (!ms.length) return '';
    const grouped = [...new Set(ms.map((m) => m.group_id || ''))];
    return `<div class="trn-round"><h3>${esc(r.name || `Round ${r.round_number}`)}</h3>${grouped.map((g) => `${g ? `<p class="trn-gl">${esc(gn.get(g))}</p>` : ''}<ul class="trn-matches">${ms.filter((m) => (m.group_id || '') === g).map((m) => matchCard(m, tm)).join('')}</ul>`).join('')}</div>`;
  }).join('');
  return `<h2 class="trn-h">Match schedule</h2><div class="filter-group trn-filters" aria-label="Filter matches">${['all', 'upcoming', 'completed'].map((f) => `<button type="button" class="filter-button ${ui.filter === f ? 'active' : ''}" data-filter="${f}">${f[0].toUpperCase() + f.slice(1)}</button>`).join('')}</div>
    ${!league.length ? '<p class="trn-empty">The schedule has not been published yet.</p>' : blocks || '<p class="trn-empty">No matches in this view.</p>'}`;
}
function resultsHTML(cat) {
  const tm = names(), done = state.matches.filter((m) => m.category_id === cat.id && m.status === 'completed').reverse();
  return `<h2 class="trn-h">Match results</h2>${done.length ? `<ul class="trn-matches trn-results">${done.map((m) => matchCard(m, tm).replace('<li class="trn-match', `<li data-stage="${esc(STAGE[m.stage])}" class="trn-match`)).join('')}</ul>` : '<p class="trn-empty">No results yet. They appear here as soon as marks are entered.</p>'}`;
}
function qualHTML(cat) {
  const tm = names(), q = state.quals.filter((x) => x.category_id === cat.id);
  if (!q.length) return `<h2 class="trn-h">Qualification</h2><p class="trn-empty">Semi-final and final teams have not been announced yet.</p>`;
  const list = (st, title) => { const r = q.filter((x) => x.stage === st); return r.length ? `<div class="trn-card glass-panel"><h3>${title}</h3><ul class="trn-chips">${r.map((x) => `<li>${logo(tm.get(x.team_id))}${esc(tm.get(x.team_id)?.name)}</li>`).join('')}</ul></div>` : ''; };
  const ko = state.matches.filter((m) => m.category_id === cat.id && m.stage !== 'league');
  return `<h2 class="trn-h">Qualification</h2>${list('semi_final', 'Semi-final teams')}${list('final', 'Final teams')}
    ${ko.length ? `<div class="trn-card glass-panel"><h3>Knockout matches</h3><ul class="trn-matches">${ko.map((m) => matchCard(m, tm)).join('')}</ul></div>` : ''}<p class="trn-note">Teams are selected by the organisers.</p>`;
}
function finalHTML(cat) {
  const f = state.finals.find((x) => x.category_id === cat.id); if (!f) return '';
  const tm = names(), m = f.final_match_id ? state.matches.find((x) => x.id === f.final_match_id) : null;
  return `<h2 class="trn-h">Final results</h2><div class="trn-final">
    <div class="trn-podium glass-panel champ"><span>Champion</span><b>${logo(tm.get(f.champion_team_id))}${esc(tm.get(f.champion_team_id)?.name || '—')}</b></div>
    <div class="trn-podium glass-panel"><span>Runner-up</span><b>${logo(tm.get(f.runner_up_team_id))}${esc(tm.get(f.runner_up_team_id)?.name || '—')}</b></div></div>
    ${m ? `<div class="trn-card glass-panel"><h3>Final match</h3><ul class="trn-matches">${matchCard(m, tm)}</ul></div>` : ''}${f.notes ? `<p class="trn-note">${esc(f.notes)}</p>` : ''}`;
}

function bind() {
  root.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => { ui.catId = b.dataset.cat; render(); }));
  root.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => { ui.filter = b.dataset.filter; render(); }));
  $('#trnPick')?.addEventListener('change', (e) => { ui.tid = e.target.value; ui.catId = null; history.replaceState(null, '', `?t=${ui.tid}`); start(); });
}

/* ------------------------------------------------ refresh / realtime ---- */
async function refresh(initial) {
  try {
    const next = await loadTournament(ui.tid);
    if (!next) { stop(); return msg('Tournament not available', 'This tournament is not published (or no longer exists).', '<p><a class="button button-primary" href="tournament.html">Back to tournaments</a></p>'); }
    state = { ...next, list: state?.list || [] };
    render();
  } catch (e) {
    console.warn(e);
    if (initial || !state) msg('Cannot load the tournament', /fetch|network/i.test(String(e.message)) ? 'Please check your internet connection and try again.' : 'The live data is temporarily unavailable. Please try again shortly.', '<p><button class="button button-primary" id="trnRetry" type="button">Try again</button></p>');
    $('#trnRetry')?.addEventListener('click', () => start());
  }
}
function stop() { clearInterval(pollTimer); if (sb?._trn) { sb.removeChannel(sb._trn); sb._trn = null; } }
async function start() {
  stop(); msg('Loading tournament…', 'Please wait a moment.');
  try {
    const list = await listTournaments();
    if (!list.length) return msg('No tournament published yet', 'When the organisers publish a tournament, its schedule, point tables and results will appear here.');
    if (!list.find((x) => x.id === ui.tid)) ui.tid = (list.find((x) => x.status !== 'completed') || list[0]).id;
    state = { list };
    await refresh(true);
    // Live updates: any change just triggers one debounced refetch (the database does all counting), so duplicate events are harmless.
    const c = await client(), again = () => { clearTimeout(rtTimer); rtTimer = setTimeout(() => refresh(false), 700); };
    const ch = c.channel('trn-public');
    ['tournaments', 'tournament_categories', 'tournament_matches', 'tournament_match_scores', 'tournament_qualifications', 'tournament_final_results'].forEach((table) => ch.on('postgres_changes', { event: '*', schema: 'public', table }, again));
    ch.subscribe(); c._trn = ch;
    pollTimer = setInterval(() => { if (!document.hidden) refresh(false); }, 45000); // fallback when realtime is unavailable
  } catch (e) { console.warn(e); msg('Cannot reach the tournament service', 'Please check your connection and try again.', '<p><button class="button button-primary" id="trnRetry" type="button">Try again</button></p>'); $('#trnRetry')?.addEventListener('click', start); }
}

if (!configured()) msg('Tournament data is not connected yet', 'The site owner still has to add the Supabase project settings (assets/js/supabase-config.js).');
else start();
