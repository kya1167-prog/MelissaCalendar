import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';

import { lunarInfo, publicHolidaysOn, schoolHolidayOn, monthCells, shiftMonth, pictureFor } from '../js/calendar.js';
import { createVault, openVault, rewrapVault, encryptJson, decryptJson, WrongPasswordError } from '../js/crypto.js';
import { GitHubClient, ConflictError, cleanToken } from '../js/github.js';
import { DiaryStore } from '../js/diary.js';

const { Solar } = createRequire(import.meta.url)('../vendor/lunar.js');
const holidays = JSON.parse(readFileSync(new URL('../data/holidays-2027.json', import.meta.url)));
const FAST = 1000; // 测试用，减少 PBKDF2 次数

/** 模拟 GitHub Contents API（含 sha 检查） */
function fakeGitHub() {
  const files = new Map();
  let version = 0;
  const reply = (status, body) => ({ status, ok: status < 300, json: async () => body });
  const fetchImpl = async (url, options = {}) => {
    const path = url.split('/contents/')[1];
    const file = files.get(path);
    if (options.method === 'PUT') {
      const body = JSON.parse(options.body);
      if (file && !body.sha) return reply(422);
      if (file && body.sha !== file.sha) return reply(409);
      const sha = `sha${++version}`;
      files.set(path, { content: body.content, sha });
      return reply(200, { content: { sha } });
    }
    return file ? reply(200, file) : reply(404);
  };
  return { files, client: new GitHubClient({ owner: 'o', repo: 'r', token: 't', fetchImpl }) };
}

const day = (note) => ({ note, events: [] });

test('加密后能解开，错误密码与错误路径会被拒绝', async () => {
  const { keyFile, dataKey } = await createVault('correct horse battery', FAST);
  const box = await encryptJson(dataKey, { a: '中文' }, 'diary/2027-01.enc');
  const reopened = await openVault('correct horse battery', keyFile);
  assert.deepEqual(await decryptJson(reopened, box, 'diary/2027-01.enc'), { a: '中文' });
  await assert.rejects(openVault('wrong password!', keyFile), WrongPasswordError);
  await assert.rejects(decryptJson(reopened, box, 'diary/2027-02.enc'), WrongPasswordError);
});

test('改密码后旧日记仍可读，旧密码失效', async () => {
  const { keyFile, dataKey } = await createVault('old password 123', FAST);
  const box = await encryptJson(dataKey, 'hello', 'x');
  const next = await rewrapVault('old password 123', 'new password 456', keyFile, FAST);
  assert.equal(await decryptJson(await openVault('new password 456', next), box, 'x'), 'hello');
  await assert.rejects(openVault('old password 123', next), WrongPasswordError);
});

test('保存、删除，且仓库里只有密文', async () => {
  const { files, client } = fakeGitHub();
  const store = new DiaryStore(client, (await createVault('password12345', FAST)).dataKey);
  const saved = await store.saveDay('2027-02-06', {
    note: '  拜年  ',
    events: [{ id: '1', time: '10:00', title: '回娘家', place: '', memo: '' }, { id: '2', time: '', title: '' }],
  }, null);
  assert.equal(saved.note, '拜年');
  assert.equal(saved.events.length, 1);
  const raw = Buffer.from(files.get('diary/2027-02.enc').content, 'base64').toString();
  assert.ok(!raw.includes('拜年') && !raw.includes('2027-02-06'));

  await store.saveDay('2027-02-06', day(''), saved.updated);
  assert.deepEqual((await store.loadMonth('2027-02')).days, {});
});

test('两台设备：改不同天会合并，改同一天会提示冲突', async () => {
  const { client } = fakeGitHub();
  const { dataKey } = await createVault('password12345', FAST);
  const phone = new DiaryStore(client, dataKey);
  const laptop = new DiaryStore(client, dataKey);
  await phone.saveDay('2027-03-01', day('手机'), null);
  await laptop.saveDay('2027-03-02', day('电脑'), null);
  await assert.rejects(laptop.saveDay('2027-03-01', day('覆盖'), null), ConflictError);
  const { days } = await phone.loadMonth('2027-03');
  assert.equal(days['2027-03-01'].note, '手机');
  assert.equal(days['2027-03-02'].note, '电脑');
});

test('过期的 sha 视为冲突', async () => {
  const { client } = fakeGitHub();
  const sha = await client.putFile('a', '1');
  await client.putFile('a', '2', sha);
  await assert.rejects(client.putFile('a', '3', sha), ConflictError);
});

test('token 里看不见的字符会被去掉', () => {
  assert.equal(cleanToken(' github_pat_ab\u200bc\n12\u00a03\ufeff '), 'github_pat_abc123');
  assert.throws(() => cleanToken('github_pat_中文'), /重新复制/);
  assert.throws(() => cleanToken('   '), /重新复制/);
});

test('农历与节日', () => {
  assert.equal(lunarInfo(Solar, 2027, 2, 6).festival, '春节');
  assert.equal(lunarInfo(Solar, 2027, 2, 5).festival, '除夕');
  assert.equal(lunarInfo(Solar, 2027, 9, 15).festival, '中秋节');
  assert.equal(lunarInfo(Solar, 2027, 4, 5).jieQi, '清明');
});

test('每一年的假期资料格式正确', () => {
  const dir = new URL('../data/', import.meta.url);
  for (const name of readdirSync(dir).filter((n) => n.startsWith('holidays-'))) {
    const data = JSON.parse(readFileSync(new URL(name, dir)));
    assert.equal(name, `holidays-${data.year}.json`);
    const valid = (s) => s.startsWith(`${data.year}-`) && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(s).toISOString().startsWith(s);
    for (const h of data.publicHolidays) assert.ok(valid(h.date) && h.name && h.regions.every((r) => ['sgr', 'kl'].includes(r)), `${name} ${h.date}`);
    for (const h of data.schoolHolidays) assert.ok(valid(h.start) && valid(h.end) && h.start <= h.end && h.name, `${name} ${h.start}`);
  }
});

test('假期资料查询与地区', () => {
  assert.equal(publicHolidaysOn(holidays, '2027-02-01', 'kl').length, 1);
  assert.equal(publicHolidaysOn(holidays, '2027-02-01', 'sgr').length, 0);
  assert.equal(publicHolidaysOn(holidays, '2027-12-11', 'sgr').length, 1);
  assert.equal(schoolHolidayOn(holidays, '2027-06-06').name, '年中假期');
  assert.equal(schoolHolidayOn(holidays, '2027-06-07'), null);
});

test('每个公共假期和主要节日都有图画', () => {
  const names = [...holidays.publicHolidays.map((h) => h.name), '春节', '除夕', '元宵节', '端午节', '中秋节', '清明', '冬至'];
  for (const name of names) {
    const src = pictureFor(name);
    assert.ok(src && existsSync(new URL(`../${src}`, import.meta.url)), name);
  }
  assert.equal(pictureFor('回历元旦补假'), 'img/moon.svg');
  assert.ok(existsSync(new URL('../img/school.svg', import.meta.url)));
});

test('月历格子', () => {
  const cells = monthCells(2027, 2); // 2027-02-01 是星期一
  assert.equal(cells[0], null);
  assert.equal(cells[1], 1);
  assert.equal(cells.length % 7, 0);
  assert.deepEqual(shiftMonth(2027, 1, -1), [2026, 12]);
});
