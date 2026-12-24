// 日期、农历与假期的纯函数（不碰 DOM，方便用 node 测试）。
// 日期一律用 'YYYY-MM-DD' 字符串，避免时区问题。

const FESTIVALS = {
  '1-1': '春节', '1-7': '人日', '1-9': '天公诞', '1-15': '元宵节',
  '5-5': '端午节', '7-7': '七夕', '7-15': '中元节', '8-15': '中秋节',
  '9-9': '重阳节', '12-8': '腊八节',
};

const pad = (n) => String(n).padStart(2, '0');
export const toKey = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

// 按名称里的关键字配图，新年份的假期会自动套用。顺序有关系（“回历元旦”要先于“元旦”）。
const PICTURES = [
  ['回历', 'moon'], ['元旦', 'firework'], ['农历新年', 'lantern'], ['春节', 'lantern'], ['除夕', 'lantern'], ['元宵', 'lantern'],
  ['开斋', 'ketupat'], ['哈芝', 'mosque'], ['先知', 'mosque'], ['可兰经', 'quran'], ['卫塞', 'lotus'],
  ['大宝森', 'peacock'], ['屠妖', 'lamp'], ['圣诞', 'tree'], ['国庆', 'flag'], ['马来西亚日', 'flag'],
  ['联邦直辖区', 'flag'], ['劳动', 'labour'], ['元首', 'crown'], ['苏丹', 'crown'],
  ['中秋', 'mooncake'], ['端午', 'zongzi'], ['冬至', 'tangyuan'], ['清明', 'willow'],
];

export function pictureFor(name) {
  const match = PICTURES.find(([keyword]) => name.includes(keyword));
  return match ? `img/${match[1]}.svg` : null;
}

/** Solar 来自 vendor/lunar.js */
export function lunarInfo(Solar, y, m, d) {
  const solar = Solar.fromYmd(y, m, d);
  const lunar = solar.getLunar();
  const month = lunar.getMonth(); // 负数表示闰月
  const day = lunar.getDay();
  const monthName = `${month < 0 ? '闰' : ''}${lunar.getMonthInChinese().replace('闰', '')}月`;
  const next = solar.next(1).getLunar();
  const isEve = next.getMonth() === 1 && next.getDay() === 1;
  const festival = isEve ? '除夕' : (FESTIVALS[`${month}-${day}`] ?? '');
  const jieQi = lunar.getJieQi();
  const dayName = lunar.getDayInChinese();
  return {
    full: `农历${monthName}${dayName}`,
    short: day === 1 ? monthName : dayName,
    festival,
    jieQi,
    isNewOrFull: day === 1 || day === 15,
  };
}

export function publicHolidaysOn(data, key, region) {
  return (data?.publicHolidays ?? []).filter((h) => h.date === key && h.regions.includes(region));
}

export function schoolHolidayOn(data, key) {
  return (data?.schoolHolidays ?? []).find((h) => key >= h.start && key <= h.end) ?? null;
}

/** 以星期日开头的月历格子；月初前与月末后用 null 补齐。 */
export function monthCells(y, m) {
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  return cells;
}

export function shiftMonth(y, m, delta) {
  const date = new Date(Date.UTC(y, m - 1 + delta, 1));
  return [date.getUTCFullYear(), date.getUTCMonth() + 1];
}
