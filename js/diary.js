// 日记按月加密存放：diary/YYYY-MM.enc，内容是 { "YYYY-MM-DD": { note, events, updated } }
import { encryptJson, decryptJson } from './crypto.js';
import { ConflictError } from './github.js';

const monthPath = (month) => `diary/${month}.enc`;

export const emptyDay = () => ({ note: '', events: [], updated: null });

export function cleanDay(day) {
  const text = (value) => String(value ?? '').trim();
  const events = day.events
    .map((e) => ({ id: e.id, time: text(e.time), title: text(e.title), place: text(e.place), memo: text(e.memo) }))
    .filter((e) => e.time || e.title || e.place || e.memo)
    .sort((a, b) => a.time.localeCompare(b.time));
  return { note: text(day.note), events };
}

export class DiaryStore {
  constructor(client, dataKey) {
    this.client = client;
    this.dataKey = dataKey;
  }

  /** month: 'YYYY-MM' */
  async loadMonth(month) {
    const path = monthPath(month);
    const file = await this.client.getFile(path);
    if (!file) return { days: {}, sha: null };
    return { days: await decryptJson(this.dataKey, JSON.parse(file.text), path), sha: file.sha };
  }

  /**
   * baseUpdated 是打开这一天时看到的版本。先重新读取整个月，
   * 只有“同一天”被别处改过才算冲突；别天的改动会保留。
   * 内容全空表示删除。返回保存后的那一天。
   */
  async saveDay(date, day, baseUpdated) {
    const month = date.slice(0, 7);
    const path = monthPath(month);
    const { days, sha } = await this.loadMonth(month);
    if ((days[date]?.updated ?? null) !== baseUpdated) throw new ConflictError();

    const cleaned = cleanDay(day);
    let saved = emptyDay();
    if (cleaned.note || cleaned.events.length) {
      saved = { ...cleaned, updated: crypto.randomUUID() };
      days[date] = saved;
    } else {
      delete days[date];
    }
    const box = await encryptJson(this.dataKey, days, path);
    await this.client.putFile(path, JSON.stringify(box), sha);
    return saved;
  }

  async exportAll() {
    const all = {};
    for (const name of await this.client.listDir('diary')) {
      if (!/^\d{4}-\d{2}\.enc$/.test(name)) continue;
      Object.assign(all, (await this.loadMonth(name.slice(0, 7))).days);
    }
    return all;
  }
}
