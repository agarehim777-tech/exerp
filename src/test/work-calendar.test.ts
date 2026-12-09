import { describe, expect, it } from 'vitest';
import { nonWorkingWeekdays, workCalendarNotice, workingDaysInMonth } from '../shared/lib/workCalendar.ts';
import { calcPayroll, workDaysInMonth } from '../modules/hr/payroll.js';

const weekdayOff = (year: number) => [...nonWorkingWeekdays(year)].sort();

describe('2026 working-day calendar (Nazirlər Kabinetinin 362 nömrəli qərarı + Əmək Məcəlləsi 105)', () => {
  it('matches the announced non-working weekdays, including the transferred days off', () => {
    expect(weekdayOff(2026)).toEqual([
      '2026-01-01', '2026-01-02', '2026-01-20',
      // 8 mart is Sunday -> 9 mart (105.5)
      '2026-03-09',
      // Novruz 20–24 + Ramazan 20–21: weekend days and Ramazan on Novruz -> 25, 26, 27, 30 mart (105.5, 105.6)
      '2026-03-20', '2026-03-23', '2026-03-24', '2026-03-25', '2026-03-26', '2026-03-27', '2026-03-30',
      // 9 may is Saturday -> 11 may; Qurban 28 may on Müstəqillik günü -> 29 may
      '2026-05-11', '2026-05-27', '2026-05-28', '2026-05-29',
      '2026-06-15', '2026-06-26',
      // 8 noyabr is Sunday -> 10 noyabr (9 noyabr is itself a holiday)
      '2026-11-09', '2026-11-10',
      '2026-12-31',
    ]);
  });

  it('keeps 18 oktyabr, 12 and 17 noyabr as working days', () => {
    const off = nonWorkingWeekdays(2026);
    expect(off.has('2026-10-19')).toBe(false);
    expect(off.has('2026-11-12')).toBe(false);
    expect(off.has('2026-11-17')).toBe(false);
  });

  it('gives the monthly norm without holidays', () => {
    expect(workingDaysInMonth(2026, 2)).toBe(20);
    expect(workingDaysInMonth(2026, 3)).toBe(14);
    expect(workingDaysInMonth(2026, 5)).toBe(17);
    expect(workingDaysInMonth(2026, 11)).toBe(19);
    expect(workDaysInMonth(2026, 3)).toBe(14);
  });

  it('pays a full month of attendance in full in a holiday month', () => {
    const norm = workDaysInMonth(2026, 3);
    expect(calcPayroll({ baseSalary: 1000, workDays: norm, workedDays: norm }).gross).toBe(1000);
  });
});

describe('rules for other years', () => {
  it('moves weekend holidays and Qurban on a weekend to the following free weekdays (2024)', () => {
    const off = nonWorkingWeekdays(2024);
    // 15 iyun Saturday, Qurban 16 (Sunday)–17 iyun -> 18 and 19 iyun off
    expect(['2024-06-17', '2024-06-18', '2024-06-19'].every((day) => off.has(day))).toBe(true);
    // 20 yanvar 2024 is Saturday: the mourning day has no transfer
    expect(off.has('2024-01-22')).toBe(false);
  });

  it('carries 31 December on a weekend into January after New Year', () => {
    // 31 dekabr 2028 is Sunday; 1–2 yanvar 2029 are Monday–Tuesday -> 3 yanvar off
    expect(nonWorkingWeekdays(2029).has('2029-01-03')).toBe(true);
  });

  it('warns when the year has no Cabinet decision yet', () => {
    expect(workCalendarNotice(2026)).toBe('');
    expect(workCalendarNotice(2027)).toMatch(/2027-ci il üçün Ramazan və Qurban/);
    // Novruz 20–24 mart is still assumed for an undecided year
    expect(nonWorkingWeekdays(2027).has('2027-03-22')).toBe(true);
  });
});
