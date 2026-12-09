export type WinterSubjectId = 'math' | 'korean' | 'english' | 'science' | 'etc';

export interface WinterSubjectMeta {
  id: WinterSubjectId;
  label: string;
  color: string;
  soft: string;
  border: string;
  text: string;
}

export const WINTER_SUBJECTS: WinterSubjectMeta[] = [
  { id: 'math', label: '수학', color: '#3b82f6', soft: '#eff6ff', border: '#bfdbfe', text: '#1d4ed8' },
  { id: 'korean', label: '국어', color: '#ef4444', soft: '#fef2f2', border: '#fecaca', text: '#b91c1c' },
  { id: 'english', label: '영어', color: '#f59e0b', soft: '#fffbeb', border: '#fde68a', text: '#b45309' },
  { id: 'science', label: '탐구', color: '#10b981', soft: '#ecfdf5', border: '#a7f3d0', text: '#047857' },
  { id: 'etc', label: '기타', color: '#8b5cf6', soft: '#f5f3ff', border: '#ddd6fe', text: '#6d28d9' },
];

export const WINTER_SUBJECT_MAP: Record<WinterSubjectId, WinterSubjectMeta> = {
  math: WINTER_SUBJECTS[0],
  korean: WINTER_SUBJECTS[1],
  english: WINTER_SUBJECTS[2],
  science: WINTER_SUBJECTS[3],
  etc: WINTER_SUBJECTS[4],
};

export type WinterTaskStatus = 'todo' | 'partial' | 'done';

export interface WinterTask {
  id: string;
  subject: WinterSubjectId;
  text: string;
  status: WinterTaskStatus;
}

export type WinterFocusLevel = '상' | '중' | '하';
export type WinterAttendance = '' | '출석' | '지각' | '결석';

export interface WinterPlannerData {
  attendance: WinterAttendance;
  checkIn: string;
  checkOut: string;
  dDayLabel: string;
  goalText: string;
  tasks: WinterTask[];
  /** Key format: `${hour}:${slotIndex}` where hour is 9..22 and slotIndex is 0..5 (10-minute blocks) */
  timeSlots: Record<string, WinterSubjectId>;
  focusLevel: WinterFocusLevel;
  phoneSubmitted: boolean;
  testScore: string;
  feedback: string;
  tomorrowGoal: string;
}

export type WinterPlannerStore = Record<string, WinterPlannerData>;

export const WINTER_TRACKER_HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22] as const;
export const WINTER_SLOTS_PER_HOUR = 6; // 10-minute blocks (Motemote Ten-Minute Planner)

export function winterPlannerKey(studentId: string, date: string): string {
  return `${studentId}:${date}`;
}

export function timeSlotKey(hour: number, slotIndex: number): string {
  return `${String(hour).padStart(2, '0')}:${slotIndex}`;
}

export function createEmptyWinterPlanner(): WinterPlannerData {
  return {
    attendance: '출석',
    checkIn: '09:00',
    checkOut: '18:00',
    dDayLabel: '',
    goalText: '',
    tasks: [],
    timeSlots: {},
    focusLevel: '상',
    phoneSubmitted: true,
    testScore: '',
    feedback: '',
    tomorrowGoal: '',
  };
}

export function cycleTaskStatus(status: WinterTaskStatus): WinterTaskStatus {
  if (status === 'todo') return 'done';
  if (status === 'done') return 'partial';
  return 'todo';
}

export function isValidWinterSubject(value: unknown): value is WinterSubjectId {
  return value === 'math' || value === 'korean' || value === 'english' || value === 'science' || value === 'etc';
}

export function computeWinterStudyStats(data: WinterPlannerData): {
  totalMinutes: number;
  bySubject: { subject: WinterSubjectMeta; minutes: number; percent: number }[];
  taskTotal: number;
  taskDone: number;
  taskPartial: number;
  taskRate: number | null;
} {
  const counts: Record<WinterSubjectId, number> = {
    math: 0,
    korean: 0,
    english: 0,
    science: 0,
    etc: 0,
  };

  let totalSlots = 0;
  for (const subject of Object.values(data.timeSlots || {})) {
    if (isValidWinterSubject(subject)) {
      counts[subject] += 1;
      totalSlots += 1;
    }
  }

  const totalMinutes = totalSlots * 10;
  const bySubject = WINTER_SUBJECTS.map(subject => {
    const minutes = counts[subject.id] * 10;
    const percent = totalMinutes > 0 ? Math.round((minutes / totalMinutes) * 100) : 0;
    return { subject, minutes, percent };
  }).filter(item => item.minutes > 0);

  const nonEmptyTasks = (data.tasks || []).filter(t => t.text.trim().length > 0);
  const taskTotal = nonEmptyTasks.length;
  const taskDone = nonEmptyTasks.filter(t => t.status === 'done').length;
  const taskPartial = nonEmptyTasks.filter(t => t.status === 'partial').length;
  const taskRate = taskTotal > 0 ? Math.round(((taskDone + taskPartial * 0.5) / taskTotal) * 100) : null;

  return {
    totalMinutes,
    bySubject,
    taskTotal,
    taskDone,
    taskPartial,
    taskRate,
  };
}

export function formatStudyDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${h}H ${String(m).padStart(2, '0')}M`;
}

export function formatStudyDurationKor(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0 && m === 0) return '0분';
  if (h === 0) return `${m}분`;
  if (m === 0) return `${h}시간`;
  return `${h}시간 ${m}분`;
}

export function sanitizeWinterPlannerData(raw: unknown): WinterPlannerData | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<WinterPlannerData>;
  const tasks: WinterTask[] = Array.isArray(obj.tasks)
    ? obj.tasks
        .filter((t): t is WinterTask => Boolean(t && typeof t === 'object' && typeof t.id === 'string'))
        .map(t => ({
          id: t.id,
          subject: isValidWinterSubject(t.subject) ? t.subject : 'math',
          text: typeof t.text === 'string' ? t.text : '',
          status: t.status === 'done' || t.status === 'partial' || t.status === 'todo' ? t.status : 'todo',
        }))
    : [];
  const timeSlots: Record<string, WinterSubjectId> = {};
  if (obj.timeSlots && typeof obj.timeSlots === 'object') {
    for (const [k, v] of Object.entries(obj.timeSlots)) {
      if (/^\d{2}:[0-5]$/.test(k) && isValidWinterSubject(v)) {
        timeSlots[k] = v;
      }
    }
  }
  return {
    attendance: obj.attendance === '' || obj.attendance === '출석' || obj.attendance === '지각' || obj.attendance === '결석' ? obj.attendance : '출석',
    checkIn: typeof obj.checkIn === 'string' ? obj.checkIn : '09:00',
    checkOut: typeof obj.checkOut === 'string' ? obj.checkOut : '18:00',
    dDayLabel: typeof obj.dDayLabel === 'string' ? obj.dDayLabel : '',
    goalText: typeof obj.goalText === 'string' ? obj.goalText : '',
    tasks,
    timeSlots,
    focusLevel: obj.focusLevel === '상' || obj.focusLevel === '중' || obj.focusLevel === '하' ? obj.focusLevel : '상',
    phoneSubmitted: typeof obj.phoneSubmitted === 'boolean' ? obj.phoneSubmitted : true,
    testScore: typeof obj.testScore === 'string' ? obj.testScore : '',
    feedback: typeof obj.feedback === 'string' ? obj.feedback : '',
    tomorrowGoal: typeof obj.tomorrowGoal === 'string' ? obj.tomorrowGoal : '',
  };
}
