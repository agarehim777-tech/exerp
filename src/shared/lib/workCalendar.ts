// Azerbaijani working-day calendar for the five-day week (Əmək Məcəlləsi, maddə 105).
//
// Non-working holidays (105.2): Yeni il (1–2 yanvar), Qadınlar günü (8 mart), Faşizm üzərində qələbə (9 may),
// Müstəqillik (28 may), Milli qurtuluş (15 iyun), Silahlı Qüvvələr (26 iyun), Zəfər (8 noyabr), Dövlət bayrağı
// (9 noyabr), Dünya azərbaycanlılarının həmrəyliyi (31 dekabr), Novruz (5 gün), Ramazan (2 gün), Qurban (2 gün).
// 18 oktyabr, 12 və 17 noyabr are holidays but working days. 20 yanvar (Ümumxalq hüzn günü) is a non-working day
// in the yearly calendar, without a transfer.
//
// Transfers the law makes automatically:
// - 105.5: a holiday on Saturday/Sunday moves the day off to the next working day after the holiday;
// - 105.6: Ramazan or Qurban on another non-working holiday gives the next working day off.
// Novruz, Ramazan and Qurban dates are fixed every year by a Cabinet of Ministers decision (105.4), published by
// the end of December for the next year. Other transfers (105.7) also come by decision. Only years whose
// decision text was checked are listed here; add the next year when its decision is published.
type DecreeYear = {
  novruz: string[];
  ramazan: string[];
  qurban: string[];
  /** Cabinet transfers under 105.7: extra days off and weekend days made working days. */
  transfers?: { off?: string[]; work?: string[] };
  source: string;
};

export const HOLIDAY_DECREES: Record<number, DecreeYear> = {
  2024: {
    novruz: ['2024-03-20', '2024-03-21', '2024-03-22', '2024-03-23', '2024-03-24'],
    ramazan: ['2024-04-10', '2024-04-11'],
    qurban: ['2024-06-16', '2024-06-17'],
    source: 'Nazirlər Kabinetinin 2024-cü il üçün bayram günləri haqqında qərarı',
  },
  2026: {
    novruz: ['2026-03-20', '2026-03-21', '2026-03-22', '2026-03-23', '2026-03-24'],
    ramazan: ['2026-03-20', '2026-03-21'],
    qurban: ['2026-05-27', '2026-05-28'],
    source: 'Nazirlər Kabinetinin 2 dekabr 2025-ci il tarixli 362 nömrəli qərarı',
  },
  2027: {
    novruz: ['2027-03-20', '2027-03-21', '2027-03-22', '2027-03-23', '2027-03-24'],
    ramazan: ['2027-03-09', '2027-03-10'],
    qurban: ['2027-05-16', '2027-05-17'],
    // Dates as published on 16.12.2026 (the decision number was not in the published reports).
    // No separate 105.7 transfer decision for 2027 had been published by 21.12.2026.
    source: 'Nazirlər Kabinetinin 16 dekabr 2026-cı il tarixli qərarı (2027-ci il üçün Ramazan, Novruz və Qurban bayramları)',
  },
};

const FIXED_HOLIDAYS = ['01-01', '01-02', '03-08', '05-09', '05-28', '06-15', '06-26', '11-08', '11-09', '12-31'];
const MOURNING_DAY = '01-20';
// Novruz has been 20–24 March every year; used only until the year's decision is in HOLIDAY_DECREES.
const DEFAULT_NOVRUZ = ['03-20', '03-21', '03-22', '03-23', '03-24'];

const pad = (value: number) => String(value).padStart(2, '0');
const isoDate = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const parseIso = (value: string) => { const [y, m, d] = value.split('-').map(Number); return new Date(y, m - 1, d); };
const isWeekend = (date: Date) => date.getDay() === 0 || date.getDay() === 6;

const cache = new Map<number, Set<string>>();

/** All non-working days of `year` that fall on Monday–Friday (holidays and the days off they transfer to). */
export function nonWorkingWeekdays(year: number): Set<string> {
  const cached = cache.get(year);
  if (cached) return cached;
  const decree = HOLIDAY_DECREES[year];
  const novruz = decree?.novruz || DEFAULT_NOVRUZ.map((day) => `${year}-${day}`);
  const religious = [...(decree?.ramazan || []), ...(decree?.qurban || [])];
  const other = [...FIXED_HOLIDAYS.map((day) => `${year}-${day}`), ...novruz];
  const holidays = new Set([...other, ...religious]);
  const off = new Set([...holidays, `${year}-${MOURNING_DAY}`, ...(decree?.transfers?.off || [])]);

  // Days owed under 105.5/105.6, granted in date order on the next free weekday after the holiday.
  // 31 December of the previous year on a weekend moves its day off into January (after 1–2 January).
  const owed: string[] = isWeekend(new Date(year - 1, 11, 31)) ? [`${year - 1}-12-31`] : [];
  for (const day of [...holidays].sort()) {
    if (isWeekend(parseIso(day))) owed.push(day);
    const religiousCount = religious.filter((item) => item === day).length;
    const total = religiousCount + other.filter((item) => item === day).length;
    if (religiousCount > 0 && total > 1) owed.push(day);
  }
  for (const day of owed) {
    const next = parseIso(day);
    do next.setDate(next.getDate() + 1); while (isWeekend(next) || off.has(isoDate(next)));
    off.add(isoDate(next));
  }

  const work = new Set(decree?.transfers?.work || []);
  const result = new Set([...off].filter((day) => day.startsWith(`${year}-`) && !isWeekend(parseIso(day)) && !work.has(day)));
  cache.set(year, result);
  return result;
}

/** Working days of the month on the five-day week: weekdays minus non-working holidays, plus transferred working weekends. */
export function workingDaysInMonth(year: number, month: number): number {
  const off = nonWorkingWeekdays(year);
  const workWeekends = new Set(HOLIDAY_DECREES[year]?.transfers?.work || []);
  const days = new Date(year, month, 0).getDate();
  let count = 0;
  for (let day = 1; day <= days; day += 1) {
    const iso = `${year}-${pad(month)}-${pad(day)}`;
    const weekend = isWeekend(new Date(year, month - 1, day));
    if (weekend ? workWeekends.has(iso) : !off.has(iso)) count += 1;
  }
  return count;
}

/** Warning text when the year's Novruz/Ramazan/Qurban decision is not in the calendar yet; empty when it is. */
export function workCalendarNotice(year: number): string {
  if (HOLIDAY_DECREES[year]) return '';
  return `${year}-ci il üçün Ramazan və Qurban bayramı günləri təqvimə əlavə edilməyib (Nazirlər Kabinetinin qərarı gözlənilir). `
    + 'Norma sabit bayramlar və 20–24 mart Novruz günləri ilə hesablanır; həmin aylarda yoxlayın.';
}
