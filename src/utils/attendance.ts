import type { DaySchedule, EmployeeCategory, HolidayItem } from './workScheduleConfig';

/** The one set of rules for what a day counts as: present, late, absent and so on. */

export type DayState = 'present' | 'late' | 'absent' | 'leave' | 'off' | 'holiday' | 'waiting' | 'none';

export interface AttendanceLogRow {
  id: string | number;
  employee_id: string;
  work_date: string;
  check_in?: string | null;
  check_out?: string | null;
  status?: string | null;
  break_duration?: number | null;
}

export interface DayResult {
  state: DayState;
  checkIn: string;
  checkOut: string;
  workedMins: number;
  lateMins: number;
  missingCheckOut: boolean;
}

export const toMinutes = (time?: string | null): number | null => {
  if (!time) return null;
  const [h, m] = time.split(':').map(Number);
  return Number.isNaN(h) || Number.isNaN(m) ? null : h * 60 + m;
};

export const hoursText = (mins: number) => (mins > 0 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : '—');

export const holidayOn = (date: string, category: EmployeeCategory, holidays: HolidayItem[]) =>
  holidays.find(h =>
    (!h.targetCategory || h.targetCategory === 'All' || h.targetCategory === category) &&
    date >= h.startDate && date <= (h.endDate || h.startDate));

export function evaluateDay(input: {
  date: string;
  today: string;
  nowMins: number;
  category: EmployeeCategory;
  schedule: DaySchedule[];
  holidays: HolidayItem[];
  log?: AttendanceLogRow;
  onLeave: boolean;
  joined?: string | null;
}): DayResult {
  const { date, today, nowMins, category, schedule, holidays, log, onLeave, joined } = input;
  const inMins = toMinutes(log?.check_in);
  const outMins = toMinutes(log?.check_out);
  const result: DayResult = {
    state: 'none',
    checkIn: log?.check_in?.slice(0, 5) || '',
    checkOut: log?.check_out?.slice(0, 5) || '',
    workedMins: 0,
    lateMins: 0,
    missingCheckOut: false,
  };

  const [y, m, d] = date.split('-').map(Number);
  const day = schedule.find(s => s.dayOfWeek === new Date(y, m - 1, d).getDay());
  const holiday = holidayOn(date, category, holidays);
  const free = !!holiday || !!day?.isOffDay;

  if (inMins !== null) {
    const start = toMinutes(day?.startTime) ?? 0;
    result.lateMins = !free && inMins > start ? inMins - start : 0;
    result.state = result.lateMins ? 'late' : 'present';
    const end = outMins ?? (date === today ? nowMins : null);
    result.workedMins = end === null ? 0 : Math.max(0, end - inMins - Number(log?.break_duration || 0));
    result.missingCheckOut = outMins === null && date < today;
    return result;
  }

  if (joined && date < joined) return result;
  if (holiday) result.state = 'holiday';
  else if (day?.isOffDay) result.state = 'off';
  else if (onLeave || log?.status === 'On Leave') result.state = 'leave';
  else if (log?.status === 'Absent') result.state = 'absent';
  else if (date > today) result.state = 'none';
  // Today is not an absence until the working day is over
  else if (date === today && nowMins <= (toMinutes(day?.endTime) ?? 24 * 60)) result.state = 'waiting';
  else result.state = 'absent';
  return result;
}
