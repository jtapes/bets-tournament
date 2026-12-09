// Страница турнира: три вкладки, все данные берём из API сервиса.
const REFRESH_MS = 5000;
const PAGE_SIZE = 50;
const INPUT_DELAY_MS = 300;
const AFTER_SEND_MS = 800; // даём консьюмеру обработать события перед обновлением
const TOAST_MS = 3000;
const SENT_LOG_SIZE = 20;
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const WEEK_MS = 7 * DAY_MS;
const PODIUM_SIZE = 3;
const AVATAR_COLORS = 8; // столько градиентов --av-N в style.css
const HASH_BASE = 31;
const ID_RADIX = 36; // id из цифр и латиницы
const BET_ID_LENGTH = 6;
const LOCAL_INPUT_LENGTH = 16; // «YYYY-MM-DDTHH:mm» для datetime-local
const CENTS = 100;
// ширина, ниже которой навигация уходит в нижний таб-бар (как в style.css)
const TABBAR_QUERY = matchMedia('(max-width: 1023.98px)');

// генератор случайных ставок
const LOSS_SHARE = 0.45;
const ROLLBACK_SHARE = 0.1;
const MAX_STAKE_USD = 100;
const MAX_WIN_MULTIPLIER = 4;
const PLAYERS = ['alice', 'bob', 'carol', 'dave', 'eve', 'frank', 'zoe', 'max', 'lena', 'ivan', 'olga', 'tom'];

const TABS = ['leaderboard', 'bets', 'simulator'];
const PRESET_SPANS = { all: 0, day: DAY_MS, week: WEEK_MS, custom: 0 };
const FILTER_FIELDS = ['betId', 'playerId', 'status', 'result', 'stakeMin', 'stakeMax', 'winMin', 'winMax', 'from', 'to', 'sort', 'order'];
// фильтры из выпадающей панели: их не видно в строке, поэтому считаем на кнопке
const PANEL_FILTERS = ['result', 'stakeMin', 'stakeMax', 'winMin', 'winMax', 'from', 'to'];
const FILTER_DEFAULTS = { sort: 'received', order: 'desc' };
const DATE_FIELDS = ['from', 'to'];

const MEDAL_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="15" r="5"/><path d="M8.5 11 6 3h4l2 5 2-5h4l-2.5 8"/></svg>';

const el = (id) => document.getElementById(id);
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');

let rates = {};
let devTools = false;
let me = localStorage.getItem('playerId') || '';
let preset = 'all';
let selectedCurrencies = new Set();
let offset = 0;
let meObserver;
const sentLog = [];

// ---------- общее ----------

async function api(path, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error([].concat(data?.message ?? 'HTTP ' + res.status).join(', '));
  return data;
}

// Ответ на старый запрос не должен перетереть более новый
function latestOnly() {
  let last = 0;
  return () => {
    const id = ++last;
    return () => id === last;
  };
}

function money(amount, currency) {
  if (amount === null || amount === undefined) return '—';
  try {
    return new Intl.NumberFormat('ru', { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount);
  } catch {
    return esc(amount + ' ' + currency);
  }
}

const formatNumber = (n) => new Intl.NumberFormat('ru').format(n);
const formatDate = (iso) =>
  iso ? new Date(iso).toLocaleString('ru', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';

const pluralRules = new Intl.PluralRules('ru');
function plural(n, one, few, many) {
  return { one, few }[pluralRules.select(n)] ?? many;
}

// datetime-local хранит локальное время без часового пояса и с точностью до минуты
const toLocalInput = (date) => new Date(date.getTime() - date.getTimezoneOffset() * MINUTE_MS).toISOString().slice(0, LOCAL_INPUT_LENGTH);
// endOfMinute: «по 10:00» должно включать всю минуту 10:00
function fromLocalInput(value, endOfMinute = false) {
  if (!value) return '';
  return new Date(new Date(value).getTime() + (endOfMinute ? MINUTE_MS - 1 : 0)).toISOString();
}
function isoToLocalInput(iso) {
  const date = new Date(iso);
  return iso && !Number.isNaN(date.getTime()) ? toLocalInput(date) : '';
}

// Цвет аватара зависит только от playerId, поэтому у игрока он везде один
function avatarClass(playerId) {
  let hash = 0;
  for (const char of playerId) hash = (hash * HASH_BASE + char.codePointAt(0)) >>> 0;
  return 'av-' + (hash % AVATAR_COLORS);
}
const initial = (playerId) => (Array.from(playerId)[0] ?? '').toUpperCase();
const avatar = (playerId) => `<span class="avatar ${avatarClass(playerId)}" aria-hidden="true">${esc(initial(playerId))}</span>`;

function paintAvatar(node, playerId) {
  node.className = 'avatar ' + (playerId ? avatarClass(playerId) : '');
  node.textContent = initial(playerId);
}

let toastTimer;
function toast(text, isError = false) {
  const box = el('toast');
  box.textContent = text;
  box.classList.toggle('error', isError);
  box.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('show'), TOAST_MS);
}

function setStatus(text, isError = false) {
  el('status').textContent = text;
  el('status').classList.toggle('error', isError);
}

// ---------- вкладки ----------

function currentRoute() {
  const [name, query = ''] = location.hash.slice(1).split('?');
  let tab = TABS.includes(name) ? name : 'leaderboard';
  if (tab === 'simulator' && !devTools) tab = 'leaderboard';
  return { tab, params: new URLSearchParams(query) };
}

function route() {
  const { tab, params } = currentRoute();
  for (const name of TABS) {
    el('tab-' + name).hidden = name !== tab;
    document.querySelector(`[data-tab="${name}"]`).classList.toggle('active', name === tab);
  }
  if (tab === 'bets') fillFilters(params);
  else toggleMoreFilters(false);
  refresh();
}

function refresh() {
  const load = { leaderboard: loadLeaderboard, bets: loadBets, simulator: loadQueues }[currentRoute().tab];
  load()
    .then(() => setStatus('Обновлено в ' + new Date().toLocaleTimeString('ru')))
    .catch((err) => setStatus('Не удалось загрузить: ' + err.message, true));
}

function openPlayerBets(playerId) {
  location.hash = 'bets?' + new URLSearchParams({ playerId });
}

// ---------- лидерборд ----------

const leaderboardRequest = latestOnly();
let lastLeaderboard = '';

function periodQuery() {
  const span = PRESET_SPANS[preset];
  if (span) {
    // окно «24 часа» / «7 дней» сдвигается при каждом обновлении
    const from = new Date(Date.now() - span);
    el('lb-from').value = toLocalInput(from);
    return new URLSearchParams({ from: from.toISOString() });
  }
  const params = new URLSearchParams();
  if (el('lb-from').value) params.set('from', fromLocalInput(el('lb-from').value));
  if (el('lb-to').value) params.set('to', fromLocalInput(el('lb-to').value, true));
  return params;
}

async function loadLeaderboard() {
  const isActual = leaderboardRequest();
  const period = periodQuery();
  const headers = me ? { 'X-Player-Id': encodeURIComponent(me) } : {};
  // цифры шапки — сводка /bets за тот же период
  const summaryQuery = new URLSearchParams(period);
  summaryQuery.set('limit', 1);
  const [{ top, me: mine }, { summary }] = await Promise.all([
    api('/leaderboard?' + period, { headers }),
    api('/bets?' + summaryQuery),
  ]);
  if (!isActual()) return;
  // автообновление без изменений не перерисовывает страницу, иначе каждые 5 с слетает фокус
  const snapshot = JSON.stringify([top, mine, summary, me]);
  if (snapshot === lastLeaderboard) return;
  lastLeaderboard = snapshot;

  renderScoreboard(summary);
  renderPodium(top);
  renderLeaders(top);
  renderMe(mine);
  el('players').innerHTML = top.map((p) => `<option value="${esc(p.playerId)}">`).join('');
}

function renderScoreboard(s) {
  const items = [
    ['Игроков', formatNumber(s.players)],
    // отменённые ставки и отмены без ставки здесь не считаем, как и в остальных цифрах шапки
    ['Ставок', formatNumber(s.total - s.rolledBack)],
    ['Очков', formatNumber(s.points)],
    ['Выплачено', money(s.winUsd, 'USD')],
  ];
  el('lb-stats').innerHTML = items
    .map(([label, value]) => `<div class="score"><dt>${label}</dt><dd title="${value}">${value}</dd></div>`)
    .join('');
}

const rankClass = (position) => (position <= PODIUM_SIZE ? 'rank-' + position : '');

function renderPodium(top) {
  // медаль — по месту, а не по индексу: при равных очках два игрока делят место
  el('podium').innerHTML = top
    .slice(0, PODIUM_SIZE)
    .map(
      (p, i) => `
        <button type="button" class="place p${i + 1} ${rankClass(Math.min(p.position, PODIUM_SIZE))} ${p.playerId === me ? 'mine' : ''}"
          data-player="${esc(p.playerId)}" title="Открыть ставки игрока">
          ${avatar(p.playerId)}
          <span class="medal">${MEDAL_ICON}${p.position} место</span>
          <span class="place-name" title="${esc(p.playerId)}">${esc(p.playerId)}</span>
          <span class="place-pts">${formatNumber(p.points)} <small>${plural(p.points, 'очко', 'очка', 'очков')}</small></span>
        </button>`,
    )
    .join('');
}

function renderLeaders(top) {
  el('lb-table').innerHTML = !top.length
    ? '<div class="empty">За этот период очков ни у кого нет. Отправьте события во вкладке «Симулятор» или командой npm run produce</div>'
    : `<table class="table leaders">
        <colgroup><col class="col-pos"><col><col class="col-pts"></colgroup>
        <thead><tr><th>Место</th><th>Игрок</th><th class="num">Очки</th></tr></thead>
        <tbody>${top
          .map(
            (p) => `
              <tr class="clickable ${p.playerId === me ? 'mine' : ''}" data-player="${esc(p.playerId)}" title="Открыть ставки игрока">
                <td class="pos"><span class="pos-num ${rankClass(p.position)}">${p.position}</span></td>
                <td><span class="player-cell">${avatar(p.playerId)}<button type="button" class="link player-name" data-player="${esc(p.playerId)}" title="${esc(p.playerId)}">${esc(p.playerId)}</button></span></td>
                <td class="num">${formatNumber(p.points)}</td>
              </tr>`,
          )
          .join('')}</tbody>
      </table>`;
}

// Плашка «Моё место» внизу таблицы: видна, пока своей строки не видно на экране
function renderMe(mine) {
  meObserver?.disconnect();
  const box = el('me-card');
  if (!me) {
    box.hidden = true;
    return;
  }
  el('me-pos').textContent = mine ? mine.position : '—';
  el('me-name').textContent = me;
  el('me-name').title = me;
  el('me-note').textContent = mine ? 'моё место' : 'нет в рейтинге за период';
  el('me-pts').textContent = mine ? formatNumber(mine.points) : '—';
  paintAvatar(el('me-row-avatar'), me);

  const row = el('lb-table').querySelector('tr.mine');
  if (!row) {
    box.hidden = false;
    return;
  }
  // на телефоне низ экрана закрыт таб-баром
  const covered = TABBAR_QUERY.matches ? el('nav').offsetHeight : 0;
  meObserver = new IntersectionObserver(([entry]) => (box.hidden = entry.isIntersecting), {
    rootMargin: `0px 0px -${covered}px 0px`,
    threshold: 1,
  });
  meObserver.observe(row);
}

function setPreset(value) {
  preset = value;
  for (const button of el('lb-presets').children) {
    button.classList.toggle('active', button.dataset.preset === value);
  }
  el('lb-dates').hidden = value !== 'custom';
}

el('lb-presets').addEventListener('click', (e) => {
  const value = e.target.closest('[data-preset]')?.dataset.preset;
  if (!value) return;
  setPreset(value);
  // «Свои даты» начинаются с окна прошлого пресета, остальные пресеты даты сбрасывают
  if (value !== 'custom') {
    el('lb-from').value = '';
    el('lb-to').value = '';
  }
  refresh();
});

for (const id of ['lb-from', 'lb-to']) el(id).addEventListener('change', refresh);

// клик по игроку на подиуме или в таблице
for (const id of ['podium', 'lb-table']) {
  el(id).addEventListener('click', (e) => {
    const target = e.target.closest('[data-player]');
    if (target) openPlayerBets(target.dataset.player);
  });
}

el('me-bets').addEventListener('click', () => openPlayerBets(me));

// ---------- ставки ----------

const betsRequest = latestOnly();
let lastBets = '';

function fillFilters(params) {
  const form = el('filters');
  for (const name of FILTER_FIELDS) {
    const value = params.get(name) ?? FILTER_DEFAULTS[name] ?? '';
    form.elements[name].value = DATE_FIELDS.includes(name) ? isoToLocalInput(value) : value;
  }
  selectedCurrencies = new Set((params.get('currency') || '').split(',').filter(Boolean));
  offset = Number(params.get('offset')) || 0;
  renderCurrencyChips();
}

// Фильтры для API и адресной строки. Даты — в UTC, чтобы ссылка работала в любом часовом поясе.
function filterParams() {
  const form = el('filters');
  const params = new URLSearchParams();
  for (const name of FILTER_FIELDS) {
    let value = form.elements[name].value.trim();
    if (DATE_FIELDS.includes(name)) value = fromLocalInput(value, name === 'to');
    if (value && value !== FILTER_DEFAULTS[name]) params.set(name, value);
  }
  if (selectedCurrencies.size) params.set('currency', [...selectedCurrencies].join(','));
  if (offset) params.set('offset', offset);
  return params;
}

function applyFilters({ resetPage = true } = {}) {
  if (resetPage) offset = 0;
  const query = filterParams().toString();
  history.replaceState(null, '', '#bets' + (query ? '?' + query : ''));
  refresh();
}

function renderCurrencyChips() {
  el('currency-chips').innerHTML = Object.keys(rates)
    .map(
      (c) =>
        `<button type="button" class="chip ${selectedCurrencies.has(c) ? 'active' : ''}" data-currency="${esc(c)}"
          aria-pressed="${selectedCurrencies.has(c)}">${esc(c)}</button>`,
    )
    .join('');
}

async function loadBets() {
  const isActual = betsRequest();
  const params = filterParams();
  params.set('limit', PAGE_SIZE);
  const { items, summary } = await api('/bets?' + params);
  if (!isActual()) return;

  // offset из ссылки может оказаться за концом выборки — уходим на последнюю страницу
  if (!items.length && offset > 0 && summary.total > 0) {
    offset = Math.floor((summary.total - 1) / PAGE_SIZE) * PAGE_SIZE;
    applyFilters({ resetPage: false });
    return;
  }

  const active = PANEL_FILTERS.filter((name) => params.has(name)).length;
  el('filters-count').textContent = active;
  el('filters-count').hidden = !active;

  const snapshot = JSON.stringify([items, summary, me, offset]);
  if (snapshot === lastBets) return;
  lastBets = snapshot;

  renderStats(summary);
  renderBets(items);
  renderPager(summary.total);
}

function renderStats(s) {
  const stats = [
    ['Ставок', formatNumber(s.total)],
    ['Отменено', formatNumber(s.rolledBack)],
    ['Игроков', formatNumber(s.players)],
    ['Поставлено', money(s.stakeUsd, 'USD')],
    ['Выплачено', money(s.winUsd, 'USD'), 'kpi-grad-1'],
    ['Очков', formatNumber(s.points), 'kpi-grad-2'],
  ];
  el('stats').innerHTML = stats
    .map(([label, value, accent = '']) => `<div class="kpi ${accent}"><span>${label}</span><b title="${value}">${value}</b></div>`)
    .join('');
}

function betStatus(bet) {
  if (bet.status === 'rolled_back') return ['rolled', 'отменена'];
  return bet.winAmount > 0 ? ['win', 'выигрыш'] : ['loss', 'проигрыш'];
}

// под статусом отмены: когда отменили и успела ли ставка рассчитаться
function rollbackNote(bet) {
  if (bet.status !== 'rolled_back') return '';
  const when = bet.rolledBackAt ? formatDate(bet.rolledBackAt) : '';
  const note = bet.playerId ? when : ['до расчёта', when].filter(Boolean).join(', ');
  return note ? `<span class="small" title="отменена ${note}">${note}</span>` : '';
}

function betPoints(bet) {
  if (!bet.playerId) return '—';
  if (bet.status === 'rolled_back') return `<s>${formatNumber(bet.points)}</s>`;
  return bet.points > 0 ? `<span class="plus">+${formatNumber(bet.points)}</span>` : '0';
}

function renderBets(items) {
  if (!items.length) {
    el('bets-list').innerHTML = '<div class="empty">Ничего не нашлось. Поменяйте фильтры или отправьте события во вкладке «Симулятор»</div>';
    return;
  }
  const rows = items.map((bet) => {
    const [kind, label] = betStatus(bet);
    // сколько это в долларах — видно, откуда взялись очки
    const usd = bet.currency && bet.currency !== 'USD' && bet.winAmount > 0
      ? `<span class="small">≈ ${money(bet.winAmount * bet.rate, 'USD')} · курс ${esc(bet.rate)}</span>`
      : '';
    const player = bet.playerId
      ? `<button type="button" class="link" data-player="${esc(bet.playerId)}" title="${esc(bet.playerId)}">${esc(bet.playerId)}</button>`
      : '<span class="muted">—</span>';
    return `
      <tr class="${bet.playerId && bet.playerId === me ? 'mine' : ''}">
        <td class="c-id"><span class="mono" title="${esc(bet.betId)}">${esc(bet.betId)}</span></td>
        <td class="c-player">${player}</td>
        <td class="c-cur">${bet.currency ? `<span class="code">${esc(bet.currency)}</span>` : '—'}</td>
        <td class="c-stake num" data-label="Ставка">${money(bet.stake, bet.currency)}</td>
        <td class="c-win num" data-label="Выигрыш">${money(bet.winAmount, bet.currency)}${usd}</td>
        <td class="c-pts num" data-label="Очки">${betPoints(bet)}</td>
        <td class="c-status"><span class="pill ${kind}">${label}</span>${rollbackNote(bet)}</td>
        <td class="c-date" data-label="Рассчитана" title="Получена ${formatDate(bet.receivedAt)}">${formatDate(bet.settledAt)}</td>
      </tr>`;
  });
  el('bets-list').innerHTML = `
    <div class="table-wrap">
      <table class="table bets">
        <thead><tr>
          <th class="c-id">ID ставки</th><th class="c-player">Игрок</th><th class="c-cur">Валюта</th>
          <th class="c-stake num">Ставка</th><th class="c-win num">Выигрыш</th><th class="c-pts num">Очки</th>
          <th class="c-status">Статус</th><th class="c-date">Рассчитана</th>
        </tr></thead>
        <tbody>${rows.join('')}</tbody>
      </table>
    </div>`;
}

function renderPager(total) {
  const first = total ? Math.min(offset + 1, total) : 0;
  const last = Math.min(offset + PAGE_SIZE, total);
  el('pager').innerHTML = `
    <span>${first}–${last} из ${formatNumber(total)}</span>
    <span>
      <button type="button" class="btn btn-sm" data-step="-1" ${offset === 0 ? 'disabled' : ''}>Назад</button>
      <button type="button" class="btn btn-sm" data-step="1" ${last >= total ? 'disabled' : ''}>Вперёд</button>
    </span>`;
}

function toggleMoreFilters(open) {
  el('filters-more').hidden = !open;
  el('filters-backdrop').hidden = !open;
  el('filters-toggle').setAttribute('aria-expanded', String(open));
}

let filterTimer;
el('filters').addEventListener('input', () => {
  clearTimeout(filterTimer);
  filterTimer = setTimeout(applyFilters, INPUT_DELAY_MS);
});
el('filters').addEventListener('submit', (e) => e.preventDefault());

el('currency-chips').addEventListener('click', (e) => {
  const currency = e.target.dataset.currency;
  if (!currency) return;
  if (selectedCurrencies.has(currency)) selectedCurrencies.delete(currency);
  else selectedCurrencies.add(currency);
  renderCurrencyChips();
  applyFilters();
});

el('filters-reset').addEventListener('click', () => {
  history.replaceState(null, '', '#bets');
  route();
});

el('filters-toggle').addEventListener('click', () => toggleMoreFilters(el('filters-more').hidden));
el('filters-more').addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) toggleMoreFilters(false);
});
// клик мимо панели закрывает её, на телефоне это клик по затемнению
document.addEventListener('click', (e) => {
  if (!el('filters-more').hidden && !e.target.closest('#filters-more, #filters-toggle')) toggleMoreFilters(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') toggleMoreFilters(false);
});

el('pager').addEventListener('click', (e) => {
  const step = Number(e.target.dataset.step);
  if (!step) return;
  offset = Math.max(0, offset + step * PAGE_SIZE);
  applyFilters({ resetPage: false });
});

el('bets-list').addEventListener('click', (e) => {
  const player = e.target.dataset.player;
  if (!player) return;
  el('filters').elements.playerId.value = player;
  applyFilters();
});

// ---------- симулятор ----------

async function loadQueues() {
  const { queue, dead } = await api('/dev/queues');
  el('queues').innerHTML = `
    <span class="queue"><span>В очереди</span><b>${formatNumber(queue)}</b></span>
    <span class="queue ${dead ? 'alert' : ''}" title="Сообщения, которые сервис не смог разобрать"><span>В DLQ</span><b>${formatNumber(dead)}</b></span>`;
}

async function sendEvents(events) {
  try {
    const { sent } = await api('/dev/events', { method: 'POST', body: events });
    toast(`Отправлено событий: ${sent}`);
    setTimeout(refresh, AFTER_SEND_MS);
    return true;
  } catch (err) {
    toast(err.message, true);
    return false;
  }
}

function addToLog(type, payload) {
  sentLog.unshift({ type, payload, at: new Date() });
  sentLog.length = Math.min(sentLog.length, SENT_LOG_SIZE);
  renderLog();
}

function renderLog() {
  el('sent-log').innerHTML = !sentLog.length
    ? '<li class="muted">Пока ничего. Отправленные из формы события появятся здесь, их можно сразу отменить.</li>'
    : sentLog
        .map(({ type, payload, at }) => {
          const settled = type === 'bet.settled';
          const details = settled ? `${esc(payload.playerId)} · ${esc(payload.winAmount)} ${esc(payload.currency)}` : '';
          return `
            <li>
              <span class="log-time">${at.toLocaleTimeString('ru')}</span>
              <span class="pill ${settled ? 'win' : 'rolled'}">${type}</span>
              <span class="mono" title="${esc(payload.betId)}">${esc(payload.betId)}</span>
              <span class="log-details" title="${details}">${details}</span>
              ${settled ? `<button type="button" class="btn btn-sm" data-rollback="${esc(payload.betId)}">Отменить</button>` : ''}
            </li>`;
        })
        .join('');
}

// slice(2) отрезает «0.» в начале
const newBetId = () => 'bet-' + Math.random().toString(ID_RADIX).slice(2, 2 + BET_ID_LENGTH);
const toNumber = (value) => (value === '' ? null : Number(value));
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const round2 = (n) => Math.round(n * CENTS) / CENTS;

function toggleEventFields() {
  const form = el('event-form');
  const isRollback = form.elements.type.value === 'bet.rollback';
  form.querySelectorAll('.settled-only').forEach((node) => (node.hidden = isRollback));
}

function randomEvents(count) {
  const currencies = Object.keys(rates);
  const prefix = Date.now().toString(ID_RADIX);
  const events = [];
  for (let i = 0; i < count; i++) {
    const currency = pick(currencies);
    // ставка от 1 до 100 долларов в пересчёте на валюту
    const stake = round2((1 + Math.random() * (MAX_STAKE_USD - 1)) / rates[currency]);
    const winAmount = Math.random() < LOSS_SHARE ? 0 : round2(stake * (1 + Math.random() * (MAX_WIN_MULTIPLIER - 1)));
    const betId = `rnd-${prefix}-${i}`;
    const settledAt = new Date(Date.now() - Math.random() * WEEK_MS).toISOString();
    events.push({ type: 'bet.settled', payload: { betId, playerId: pick(PLAYERS), currency, stake, winAmount, settledAt } });
    if (Math.random() < ROLLBACK_SHARE) events.push({ type: 'bet.rollback', payload: { betId } });
  }
  return events;
}

el('run-scenario').addEventListener('click', async () => {
  try {
    const { sent } = await api('/dev/scenario', { method: 'POST', body: {} });
    toast(`Демо-сценарий: отправлено ${sent}`);
    setTimeout(refresh, AFTER_SEND_MS);
  } catch (err) {
    toast(err.message, true);
  }
});

el('random-form').addEventListener('submit', (e) => {
  e.preventDefault();
  sendEvents(randomEvents(Number(e.target.elements.count.value) || 1));
});

el('event-form').addEventListener('change', (e) => {
  if (e.target.name === 'type') toggleEventFields();
});

el('new-bet-id').addEventListener('click', () => (el('event-form').elements.betId.value = newBetId()));

el('event-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  const type = f.type.value;
  const payload =
    type === 'bet.rollback'
      ? { betId: f.betId.value }
      : {
          betId: f.betId.value,
          playerId: f.playerId.value,
          currency: f.currency.value,
          stake: toNumber(f.stake.value),
          winAmount: toNumber(f.winAmount.value),
          settledAt: fromLocalInput(f.settledAt.value),
        };
  if (await sendEvents([{ type, payload }])) {
    addToLog(type, payload);
    if (type === 'bet.settled') f.betId.value = newBetId();
  }
});

el('sent-log').addEventListener('click', async (e) => {
  const betId = e.target.dataset.rollback;
  if (!betId) return;
  const payload = { betId };
  if (await sendEvents([{ type: 'bet.rollback', payload }])) addToLog('bet.rollback', payload);
});

el('reset').addEventListener('click', async () => {
  if (!confirm('Удалить все ставки и очистить обе очереди?')) return;
  try {
    await api('/dev/reset', { method: 'POST', body: {} });
    toast('Всё сброшено');
    refresh();
  } catch (err) {
    toast(err.message, true);
  }
});

// ---------- старт ----------

el('me-input').value = me;
paintAvatar(el('me-avatar'), me);
el('me-input').addEventListener('change', () => {
  me = el('me-input').value.trim();
  localStorage.setItem('playerId', me);
  paintAvatar(el('me-avatar'), me);
  refresh();
});

async function init() {
  try {
    const meta = await api('/meta');
    ({ rates, devTools } = meta);
    el('demo-expected').textContent = `На пустой базе: ${meta.demoExpected}. ID ставок фиксированные, повторный запуск лидерборд не меняет.`;
  } catch (err) {
    setStatus('Не удалось загрузить курсы: ' + err.message, true);
  }
  el('rates').innerHTML = Object.entries(rates)
    .map(([c, r]) => `<dt><span class="code">${esc(c)}</span></dt><dd>${esc(r)} $</dd>`)
    .join('');
  el('currencies').innerHTML = Object.keys(rates).map((c) => `<option value="${esc(c)}">`).join('');
  document.querySelector('[data-tab="simulator"]').hidden = !devTools;

  const form = el('event-form');
  form.elements.betId.value = newBetId();
  form.elements.settledAt.value = toLocalInput(new Date());
  renderLog();

  window.addEventListener('hashchange', route);
  route();
  setInterval(() => {
    if (!document.hidden) refresh();
  }, REFRESH_MS);
}

init();
