// 画面切换与事件。用户内容一律用 textContent / value 写入，不用 innerHTML。
import { toKey, lunarInfo, publicHolidaysOn, schoolHolidayOn, monthCells, shiftMonth, pictureFor } from './calendar.js';
import {
  createVault, openVault, rewrapVault, sealWithPassword, openWithPassword, WrongPasswordError,
} from './crypto.js';
import { GitHubClient } from './github.js';
import { DiaryStore, emptyDay, cleanDay } from './diary.js';

const { Solar } = window;
const DEVICE_KEY = 'melissa-calendar-device';
const REGION_KEY = 'melissa-calendar-region';
const IDLE_MS = 10 * 60 * 1000;
const MIN_PASSWORD = 10;

const $ = (selector) => document.querySelector(selector);
const now = new Date();
const todayKey = toKey(now.getFullYear(), now.getMonth() + 1, now.getDate());

const state = {
  year: now.getFullYear(),
  month: now.getMonth() + 1,
  region: localStorage.getItem(REGION_KEY) ?? 'sgr',
  holidays: {}, // year -> data | null
  client: null,
  store: null, // 解锁后才有
  monthDays: {},
  date: null,
  day: null, // 打开中的那一天（已保存版本）
  draft: null, // 上锁时暂存未保存内容：{ date, day, base }，只在内存
};

function show(name) {
  for (const screen of document.querySelectorAll('.screen')) screen.hidden = screen.id !== `screen-${name}`;
  window.scrollTo(0, 0);
}

let statusTimer;
function status(message, isError = false) {
  const el = $('#status');
  el.textContent = message;
  el.className = isError ? 'error' : '';
  el.hidden = !message;
  clearTimeout(statusTimer);
  if (message && !isError) statusTimer = setTimeout(() => { el.hidden = true; }, 3000);
}

/** 执行异步操作：期间停用按钮，出错时显示信息。 */
async function busy(button, message, task) {
  if (button) button.disabled = true;
  status(message);
  try {
    await task();
    if ($('#status').textContent === message) status('');
  } catch (error) {
    status(error.message, true);
  } finally {
    if (button) button.disabled = false;
  }
}

function element(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function picture(src, className) {
  const img = element('img', className);
  img.src = src;
  img.alt = '';
  return img;
}

/** 一行带图画的清单项目 */
function listItem(className, text, src) {
  const li = element('li', className);
  if (src) li.append(picture(src, 'icon'));
  li.append(text);
  return li;
}

/** 某一天的完整记录，点一下可以修改 */
function planCard(key, day) {
  const [, m, d] = key.split('-').map(Number);
  const card = element('button', 'plan-card');
  card.type = 'button';
  const weekday = '日一二三四五六'[new Date(`${key}T00:00:00Z`).getUTCDay()];
  card.append(element('strong', '', `${m}月${d}日（星期${weekday}）`));
  for (const e of day.events) {
    card.append(element('span', '', [e.time, e.title, e.place && `📍${e.place}`].filter(Boolean).join('　')));
    if (e.memo) card.append(element('span', 'hint', e.memo));
  }
  if (day.note) card.append(element('span', 'diary-text', `📝 ${day.note}`));
  card.addEventListener('click', () => openDay(key));
  return card;
}

async function holidaysFor(year) {
  if (!(year in state.holidays)) {
    const response = await fetch(`data/holidays-${year}.json`);
    if (response.ok) state.holidays[year] = await response.json();
    else if (response.status === 404) state.holidays[year] = null;
    else throw new Error('假期资料载入失败');
  }
  return state.holidays[year];
}

// ---------- 月历 ----------

let renderToken = 0;
async function renderMonth() {
  const token = ++renderToken;
  const { year, month, region } = state;
  const monthKey = toKey(year, month, 1).slice(0, 7);
  const holidays = await holidaysFor(year).catch((e) => { status(e.message, true); return null; });
  if (token !== renderToken) return;

  draw(holidays, {});
  show('month');
  if (state.store) {
    try {
      const { days } = await state.store.loadMonth(monthKey);
      if (token !== renderToken || !state.store) return;
      draw(holidays, days);
    } catch (error) {
      status(error.message, true);
    }
  }

  function draw(data, days) {
    state.monthDays = days;
    const first = lunarInfo(Solar, year, month, 1);
    const last = lunarInfo(Solar, year, month, new Date(Date.UTC(year, month, 0)).getUTCDate());
    $('#month-title').textContent = `${year}年 ${month}月`;
    $('#month-sub').textContent = `${first.full} 至 ${last.full}`;
    $('#region').value = region;
    $('#lock').textContent = state.store ? '上锁' : '输入密码';
    $('#menu').hidden = !state.store;
    $('#notice').hidden = data !== null;
    $('#notice').textContent = `还没有 ${year} 年的假期资料。`;

    const list = [];
    $('#grid').replaceChildren(...monthCells(year, month).map((d, index) => {
      if (!d) return element('span', 'cell empty');
      const key = toKey(year, month, d);
      const info = lunarInfo(Solar, year, month, d);
      const publicList = publicHolidaysOn(data, key, region);
      const school = schoolHolidayOn(data, key);

      const cell = element('button', 'cell');
      cell.type = 'button';
      if (index % 7 === 0) cell.classList.add('sun');
      if (index % 7 === 6) cell.classList.add('sat');
      if (publicList.length) cell.classList.add('holiday');
      if (school) cell.classList.add('school');
      if (key === todayKey) cell.classList.add('today');

      const label = info.festival || info.jieQi || info.short;
      const lunarClass = info.festival || info.jieQi || info.isNewOrFull ? 'lunar mark' : 'lunar';
      cell.append(element('span', 'num', String(d)), element('span', lunarClass, label));
      if (publicList.length) cell.append(element('span', 'name', publicList[0].name));
      const art = [publicList[0]?.name, info.festival, info.jieQi].map((n) => n && pictureFor(n)).find(Boolean);
      if (art) cell.append(picture(art, 'art'));
      // 当天的行程全部列在格子里，格子会随内容变高
      for (const e of days[key]?.events ?? []) {
        cell.append(element('span', 'plan', `${e.time} ${e.title || e.place || e.memo}`.trim()));
      }
      if (days[key]?.note) cell.append(element('span', 'plan note', '📝日记'));
      cell.addEventListener('click', () => openDay(key));

      for (const h of publicList) list.push(listItem('red', `${d}日　${h.name}${h.tentative ? '（以官方公布为准）' : ''}`, pictureFor(h.name)));
      return cell;
    }));

    for (const h of data?.schoolHolidays ?? []) {
      if (h.start.slice(0, 7) > monthKey || h.end.slice(0, 7) < monthKey) continue;
      const short = (k) => `${Number(k.slice(5, 7))}月${Number(k.slice(8))}日`;
      const range = h.start === h.end ? short(h.start) : `${short(h.start)}至${short(h.end)}`;
      list.push(listItem('school-item', `学校假期：${h.name}（${range}）`, 'img/school.svg'));
    }
    $('#month-list').replaceChildren(...list);
    $('#plan-list').replaceChildren(...Object.keys(days).sort().map((key) => planCard(key, days[key])));
  }
}

// ---------- 某一天 ----------

function addEventRow(event) {
  const row = $('#event-row').content.firstElementChild.cloneNode(true);
  row.dataset.id = event.id;
  for (const input of row.querySelectorAll('[data-field]')) input.value = event[input.dataset.field] ?? '';
  row.querySelector('.remove').addEventListener('click', () => row.remove());
  $('#events').append(row);
}

function fillForm(day) {
  $('#events').replaceChildren();
  day.events.forEach(addEventRow);
  $('#day-form').elements.note.value = day.note;
}

function readForm() {
  const events = [...$('#events').children].map((row) => {
    const event = { id: row.dataset.id };
    for (const input of row.querySelectorAll('[data-field]')) event[input.dataset.field] = input.value;
    return event;
  });
  return { note: $('#day-form').elements.note.value, events };
}

function isDirty() {
  if ($('#screen-day').hidden || $('#day-form').hidden || !state.day) return false;
  return JSON.stringify(cleanDay(readForm())) !== JSON.stringify(cleanDay(state.day));
}

async function openDay(date) {
  const [y, m, d] = date.split('-').map(Number);
  const info = lunarInfo(Solar, y, m, d);
  const data = await holidaysFor(y).catch(() => null);
  state.date = date;
  state.day = null;

  $('#day-title').textContent = `${y}年${m}月${d}日　星期${'日一二三四五六'[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}`;
  $('#day-sub').textContent = [info.full, info.jieQi, info.festival].filter(Boolean).join('　');
  const school = schoolHolidayOn(data, date);
  $('#day-tags').replaceChildren(
    ...publicHolidaysOn(data, date, state.region).map((h) => listItem('red', h.name, pictureFor(h.name))),
    ...(school ? [listItem('school-item', `学校假期：${school.name}`, 'img/school.svg')] : []),
  );
  const names = [...publicHolidaysOn(data, date, state.region).map((h) => h.name), info.festival, info.jieQi];
  const art = names.map((n) => n && pictureFor(n)).find(Boolean) ?? (school ? 'img/school.svg' : null);
  $('#day-art').hidden = !art;
  if (art) $('#day-art').src = art;
  $('#day-form').hidden = true;
  $('#day-locked').hidden = Boolean(state.store);
  show('day');
  if (state.store) await loadDay();
}

async function loadDay() {
  const { date, store } = state;
  $('#day-form').hidden = true;
  await busy(null, '载入中…', async () => {
    const { days } = await store.loadMonth(date.slice(0, 7));
    if (state.date !== date || state.store !== store) return;
    state.day = days[date] ?? emptyDay();
    fillForm(state.day);
    if (state.draft?.date === date) {
      fillForm(state.draft.day);
      state.day = { ...state.day, updated: state.draft.base };
      state.draft = null;
      status('已恢复上锁前还没保存的内容');
    }
    $('#day-form').hidden = false;
  });
}

const leaveDay = () => !isDirty() || confirm('还没保存，确定离开吗？');

$('#back').addEventListener('click', () => {
  if (!leaveDay()) return;
  state.day = null;
  renderMonth();
});

$('#add-event').addEventListener('click', () => {
  addEventRow({ id: crypto.randomUUID() });
  $('#events').lastElementChild.querySelector('[data-field="title"]').focus();
});

async function save(day, button, done) {
  const { date, store } = state;
  const base = state.day.updated;
  await busy(button, '保存中…', async () => {
    const saved = await store.saveDay(date, day, base);
    if (state.date === date && state.store === store) {
      state.day = saved;
      fillForm(saved);
    }
    status(done);
  });
}

$('#day-form').addEventListener('submit', (event) => {
  event.preventDefault();
  save(readForm(), event.submitter, '已保存');
});

$('#delete-day').addEventListener('click', (event) => {
  if (confirm('确定删除这一天的行程和日记吗？')) save(emptyDay(), event.target, '已删除');
});

$('#reload-day').addEventListener('click', () => {
  if (leaveDay()) loadDay();
});

// ---------- 解锁、设置、上锁 ----------

// device.json（可选）随网页发布，内容是用密码加密的 token，让新设备只需输入密码
let shared = null;
const device = () => JSON.parse(localStorage.getItem(DEVICE_KEY) ?? 'null') ?? shared;
const showLogin = () => show(device() ? 'unlock' : 'setup');

function checkNewPassword(password, confirmation) {
  if (password.length < MIN_PASSWORD) throw new Error(`密码至少 ${MIN_PASSWORD} 个字符`);
  if (password !== confirmation) throw new Error('两次输入的密码不一样');
}

async function unlocked(client, dataKey) {
  state.client = client;
  state.store = new DiaryStore(client, dataKey);
  touch();
  if (state.draft) await openDay(state.draft.date);
  else await renderMonth();
}

function lock() {
  if (isDirty()) state.draft = { date: state.date, day: readForm(), base: state.day.updated };
  state.client = state.store = state.day = null;
  state.monthDays = {};
  renderToken++;
  fillForm(emptyDay());
  for (const id of ['#grid', '#plan-list']) $(id).replaceChildren();
  for (const form of document.querySelectorAll('form')) form.reset();
  $('#menu-dialog').close();
  showLogin();
}

$('#setup-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target;
  const { owner, repo, token, password, confirm: confirmation } = Object.fromEntries(new FormData(form));
  busy(event.submitter, '设置中…', async () => {
    checkNewPassword(password, confirmation);
    const config = { owner: owner.trim(), repo: repo.trim() };
    const client = new GitHubClient({ ...config, token });
    await client.checkRepo();

    const existing = await client.getFile('key.json');
    let dataKey;
    if (existing) {
      dataKey = await openVault(password, JSON.parse(existing.text));
    } else {
      const vault = await createVault(password);
      await client.putFile('key.json', JSON.stringify(vault.keyFile));
      dataKey = vault.dataKey;
    }
    const sealedToken = await sealWithPassword(password, new TextEncoder().encode(client.token), 'token');
    localStorage.setItem(DEVICE_KEY, JSON.stringify({ ...config, sealedToken }));
    form.reset();
    await unlocked(client, dataKey);
  });
});

$('#unlock-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target;
  const password = form.elements.password.value;
  busy(event.submitter, '打开中…', async () => {
    const { owner, repo, sealedToken } = device();
    const token = new TextDecoder().decode(await openWithPassword(password, sealedToken, 'token'));
    const client = new GitHubClient({ owner, repo, token });
    const keyFile = await client.getFile('key.json');
    if (!keyFile) throw new Error('数据 repo 里找不到 key.json');
    let dataKey;
    try {
      dataKey = await openVault(password, JSON.parse(keyFile.text));
    } catch (error) {
      if (error instanceof WrongPasswordError) throw new Error('密码已在其他设备更改，请按“重新设置此设备”');
      throw error;
    }
    form.reset();
    await unlocked(client, dataKey);
  });
});

$('#reset-device').addEventListener('click', () => {
  if (!confirm('会清除这台设备上保存的 token，日记不受影响。继续吗？')) return;
  localStorage.removeItem(DEVICE_KEY);
  show('setup');
});

for (const button of document.querySelectorAll('.view-only')) button.addEventListener('click', () => { status(''); renderMonth(); });
$('#lock').addEventListener('click', () => (state.store ? lock() : showLogin()));
$('#day-unlock').addEventListener('click', showLogin);

let idleTimer;
function touch() {
  clearTimeout(idleTimer);
  if (state.store) idleTimer = setTimeout(lock, IDLE_MS);
}
for (const type of ['pointerdown', 'keydown', 'input']) document.addEventListener(type, touch, { passive: true });

// 手机切到后台时计时器会暂停，回来时按实际时间检查
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (state.store && hiddenAt && Date.now() - hiddenAt > IDLE_MS) lock();
  else if (state.store && !$('#screen-month').hidden) renderMonth();
});

window.addEventListener('beforeunload', (event) => {
  if (isDirty() || state.draft) event.preventDefault();
});

// ---------- 工具列与“更多” ----------

function goMonth(delta) {
  [state.year, state.month] = shiftMonth(state.year, state.month, delta);
  renderMonth();
}
$('#prev').addEventListener('click', () => goMonth(-1));
$('#next').addEventListener('click', () => goMonth(1));
$('#today').addEventListener('click', () => {
  state.year = now.getFullYear();
  state.month = now.getMonth() + 1;
  renderMonth();
});
$('#region').addEventListener('change', (event) => {
  state.region = event.target.value;
  localStorage.setItem(REGION_KEY, state.region);
  renderMonth();
});

$('#menu').addEventListener('click', () => { status(''); $('#menu-dialog').showModal(); });
$('#close-menu').addEventListener('click', () => $('#menu-dialog').close());

$('#password-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target;
  const { old, password, confirm: confirmation } = Object.fromEntries(new FormData(form));
  const { client } = state;
  // dialog 会盖住状态栏，先关闭
  $('#menu-dialog').close();
  busy(event.submitter, '更改中…', async () => {
    checkNewPassword(password, confirmation);
    const file = await client.getFile('key.json');
    const keyFile = await rewrapVault(old, password, JSON.parse(file.text));
    const sealedToken = await sealWithPassword(password, new TextEncoder().encode(client.token), 'token');
    await client.putFile('key.json', JSON.stringify(keyFile), file.sha);
    localStorage.setItem(DEVICE_KEY, JSON.stringify({ ...device(), sealedToken }));
    form.reset();
    status('密码已更改');
  });
});

function download(name, text) {
  const link = element('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

$('#share-device').addEventListener('click', () => {
  $('#menu-dialog').close();
  download('device.json', localStorage.getItem(DEVICE_KEY) ?? JSON.stringify(shared));
});

$('#export').addEventListener('click', () => {
  const { store } = state;
  $('#menu-dialog').close();
  busy(null, '导出中…', async () => {
    download(`melissa-diary-${todayKey}.json`, JSON.stringify(await store.exportAll(), null, 2));
  });
});

if (!globalThis.crypto?.subtle) status('这个网址不是安全连接 (https)，无法使用日记功能', true);
// 打开时只显示普通挂历，按“输入密码”才出现登入画面
shared = await fetch('device.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
renderMonth();
