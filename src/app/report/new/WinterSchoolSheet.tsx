/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import dayjs from 'dayjs';
import {
  Check,
  Clock,
  Eraser,
  Flag,
  ListChecks,
  Megaphone,
  Plus,
  RotateCcw,
  Smartphone,
  Snowflake,
  Sparkles,
  X,
} from 'lucide-react';
import type { Template, TitlePosition } from './templates';
import {
  WINTER_SLOTS_PER_HOUR,
  WINTER_SUBJECTS,
  WINTER_SUBJECT_MAP,
  WINTER_TRACKER_HOURS,
  computeWinterStudyStats,
  createEmptyWinterPlanner,
  cycleTaskStatus,
  formatStudyDuration,
  formatStudyDurationKor,
  timeSlotKey,
  winterPlannerKey,
  type WinterAttendance,
  type WinterFocusLevel,
  type WinterPlannerData,
  type WinterPlannerStore,
  type WinterSubjectId,
  type WinterTask,
} from './winter-planner';
import styles from './winter-planner.module.css';

const korWeekdays = ['일', '월', '화', '수', '목', '금', '토'] as const;
const focusCycle: WinterFocusLevel[] = ['상', '중', '하'];
const attendanceCycle: WinterAttendance[] = ['출석', '지각', '결석', ''];

export interface WinterSheetStudentSummary {
  id: string;
  name: string;
  grade: string;
  group: string;
  start: string;
  end: string;
  dateLabel: string;
}

function CrystalFlake({ cx, cy, r, opacity = 0.85 }: { cx: number; cy: number; r: number; opacity?: number }) {
  const arms = [0, 60, 120];
  return (
    <g transform={`translate(${cx} ${cy})`} opacity={opacity} stroke="#ffffff" strokeLinecap="round">
      {arms.map(deg => (
        <g key={deg} transform={`rotate(${deg})`}>
          <line x1={-r} y1={0} x2={r} y2={0} strokeWidth={Math.max(1, r * 0.13)} />
          <line x1={r * 0.55} y1={0} x2={r * 0.82} y2={-r * 0.28} strokeWidth={Math.max(0.8, r * 0.1)} />
          <line x1={r * 0.55} y1={0} x2={r * 0.82} y2={r * 0.28} strokeWidth={Math.max(0.8, r * 0.1)} />
          <line x1={-r * 0.55} y1={0} x2={-r * 0.82} y2={-r * 0.28} strokeWidth={Math.max(0.8, r * 0.1)} />
          <line x1={-r * 0.55} y1={0} x2={-r * 0.82} y2={r * 0.28} strokeWidth={Math.max(0.8, r * 0.1)} />
        </g>
      ))}
    </g>
  );
}

function WinterBackdropSvg() {
  const snowDots: [number, number, number, number][] = [
    [28, 34, 3.2, 0.75], [76, 86, 2.4, 0.55], [134, 26, 2.8, 0.7], [202, 54, 4, 0.45],
    [325, 22, 3, 0.6], [472, 28, 2.5, 0.65], [568, 42, 3.8, 0.5], [648, 86, 2.6, 0.6],
    [712, 30, 3.4, 0.75], [768, 72, 2.8, 0.65], [18, 178, 3.2, 0.55], [776, 198, 3.5, 0.55],
    [16, 360, 2.8, 0.48], [778, 415, 3, 0.5], [22, 610, 3.4, 0.45], [772, 650, 2.8, 0.5],
    [18, 880, 3.2, 0.55], [776, 920, 3.5, 0.5], [110, 128, 2.2, 0.5], [685, 134, 2.4, 0.5],
    [258, 118, 2.5, 0.5], [538, 116, 2.8, 0.55], [398, 14, 2.2, 0.6], [44, 1068, 3.2, 0.6],
    [742, 1084, 2.8, 0.6],
  ];

  const crystals: [number, number, number, number][] = [
    [42, 64, 16, 0.78], [166, 46, 12, 0.65], [274, 28, 14, 0.72],
    [522, 32, 15, 0.72], [634, 52, 12, 0.62], [744, 48, 18, 0.8],
    [104, 146, 11, 0.5], [696, 152, 13, 0.55], [24, 490, 11, 0.45],
    [770, 520, 12, 0.45], [34, 1018, 11, 0.5], [756, 1012, 13, 0.5],
  ];

  return (
    <svg
      className={styles.backdropSvg}
      viewBox="0 0 794 1123"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="winterSkyGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2e4d69" />
          <stop offset="28%" stopColor="#497090" />
          <stop offset="62%" stopColor="#7ba4bf" />
          <stop offset="86%" stopColor="#b9d6e7" />
          <stop offset="100%" stopColor="#deedf6" />
        </linearGradient>
        <linearGradient id="snowHillBack" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#d7eaf4" stopOpacity="0.88" />
          <stop offset="100%" stopColor="#b8d5e7" stopOpacity="0.95" />
        </linearGradient>
        <linearGradient id="snowHillFront" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f3f9fd" stopOpacity="0.96" />
          <stop offset="100%" stopColor="#d9ebf5" stopOpacity="0.98" />
        </linearGradient>
      </defs>

      <rect width="794" height="1123" fill="url(#winterSkyGrad)" />

      {/* Soft distant mountains */}
      <path d="M0 780 Q140 695 290 758 T620 740 T794 768 L794 1123 L0 1123 Z" fill="#638aa6" opacity="0.34" />
      <path d="M0 865 Q210 800 410 858 T794 845 L794 1123 L0 1123 Z" fill="url(#snowHillBack)" />
      <path d="M0 985 Q185 942 395 992 T794 965 L794 1123 L0 1123 Z" fill="url(#snowHillFront)" />

      {/* Frosted winter tree silhouettes framing left & right edges */}
      <g stroke="#1f3b52" strokeLinecap="round" fill="none" opacity="0.45">
        {/* Right frosted tree */}
        <path d="M792 980 Q762 760 778 520 Q785 370 760 220" strokeWidth="10" />
        <path d="M775 430 Q742 375 724 345" strokeWidth="4.5" />
        <path d="M770 305 Q740 260 718 228" strokeWidth="3.5" />
        <path d="M768 620 Q736 575 716 545" strokeWidth="4.5" />
        {/* Left frosted tree */}
        <path d="M4 990 Q24 810 14 630 Q8 510 24 380" strokeWidth="8" />
        <path d="M16 550 Q42 505 64 475" strokeWidth="3.5" />
        <path d="M18 730 Q48 690 66 665" strokeWidth="4" />
      </g>
      {/* Snow frost highlights on branches */}
      <g stroke="#e8f5fc" strokeLinecap="round" fill="none" opacity="0.65">
        <path d="M760 222 Q740 185 712 162" strokeWidth="2.4" />
        <path d="M770 302 Q742 257 720 226" strokeWidth="2.2" />
        <path d="M775 428 Q744 374 726 344" strokeWidth="2.2" />
        <path d="M16 548 Q42 503 64 473" strokeWidth="2" />
      </g>

      {/* Delicate snowflakes & snow dots */}
      {crystals.map(([cx, cy, r, op], i) => (
        <CrystalFlake key={`c-${i}`} cx={cx} cy={cy} r={r} opacity={op} />
      ))}
      {snowDots.map(([cx, cy, r, op], i) => (
        <circle key={`d-${i}`} cx={cx} cy={cy} r={r} fill="#ffffff" opacity={op} />
      ))}
    </svg>
  );
}

function SnowmanLeftSvg() {
  return (
    <svg width="46" height="54" viewBox="0 0 48 56" aria-hidden="true">
      {/* Arms */}
      <line x1="12" y1="32" x2="3" y2="25" stroke="#5b3e31" strokeWidth="2" strokeLinecap="round" />
      <line x1="36" y1="32" x2="45" y2="26" stroke="#5b3e31" strokeWidth="2" strokeLinecap="round" />
      {/* Body */}
      <circle cx="24" cy="40" r="13" fill="#ffffff" stroke="#d5e5f2" strokeWidth="1.2" />
      <circle cx="24" cy="22" r="9.5" fill="#ffffff" stroke="#d5e5f2" strokeWidth="1.2" />
      {/* Red beanie */}
      <path d="M15 16 Q24 6 33 16 Z" fill="#e54d42" />
      <rect x="14" y="14.5" width="20" height="3.5" rx="1.8" fill="#ffffff" stroke="#e2e8f0" strokeWidth="0.6" />
      <circle cx="24" cy="9" r="2.6" fill="#ffffff" />
      {/* Face */}
      <circle cx="20.8" cy="21" r="1.3" fill="#1e293b" />
      <circle cx="27.2" cy="21" r="1.3" fill="#1e293b" />
      <polygon points="24,22.5 29.5,24 24,25.2" fill="#f97316" />
      <circle cx="18.2" cy="23.5" r="1.5" fill="#fda4af" opacity="0.7" />
      <circle cx="29.8" cy="23.5" r="1.5" fill="#fda4af" opacity="0.7" />
      {/* Buttons */}
      <circle cx="24" cy="36" r="1.5" fill="#334e68" />
      <circle cx="24" cy="42" r="1.5" fill="#334e68" />
    </svg>
  );
}

function SnowmanRightSvg() {
  return (
    <svg width="46" height="54" viewBox="0 0 48 56" aria-hidden="true">
      {/* Arms & teal mittens */}
      <line x1="12" y1="32" x2="4" y2="27" stroke="#5b3e31" strokeWidth="2" strokeLinecap="round" />
      <circle cx="3.5" cy="26.5" r="2.6" fill="#14b8a6" />
      <line x1="36" y1="32" x2="44" y2="27" stroke="#5b3e31" strokeWidth="2" strokeLinecap="round" />
      <circle cx="44.5" cy="26.5" r="2.6" fill="#14b8a6" />
      {/* Body */}
      <circle cx="24" cy="40" r="13" fill="#ffffff" stroke="#d5e5f2" strokeWidth="1.2" />
      <circle cx="24" cy="22" r="9.5" fill="#ffffff" stroke="#d5e5f2" strokeWidth="1.2" />
      {/* Warm yellow hat */}
      <path d="M15.5 15.5 Q24 6.5 32.5 15.5 Z" fill="#f59e0b" />
      <rect x="14.5" y="14.2" width="19" height="3.2" rx="1.6" fill="#fef3c7" />
      <circle cx="24" cy="9" r="2.4" fill="#fbbf24" />
      {/* Scarf */}
      <rect x="16" y="28.5" width="16" height="3.6" rx="1.8" fill="#f59e0b" />
      <path d="M27 31 L30 38 L26 38 Z" fill="#d97706" />
      {/* Face */}
      <circle cx="20.8" cy="21" r="1.3" fill="#1e293b" />
      <circle cx="27.2" cy="21" r="1.3" fill="#1e293b" />
      <path d="M21.5 25 Q24 27 26.5 25" fill="none" stroke="#1e293b" strokeWidth="1.2" strokeLinecap="round" />
      <polygon points="24,22 28.8,23.2 24,24.4" fill="#f97316" />
      {/* Buttons */}
      <circle cx="24" cy="39" r="1.4" fill="#334e68" />
      <circle cx="24" cy="44" r="1.4" fill="#334e68" />
    </svg>
  );
}

function AutoGrowComment({
  value,
  placeholder,
  onChange,
}: {
  value: string;
  placeholder: string;
  onChange: (next: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const lineCount = Math.max(2, value.split('\n').length);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(44, el.scrollHeight)}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      className={styles.feedbackTextarea}
      rows={lineCount}
      value={value}
      placeholder={placeholder}
      onKeyDown={e => e.stopPropagation()}
      onChange={e => {
        const el = e.currentTarget;
        el.style.height = 'auto';
        el.style.height = `${Math.max(44, el.scrollHeight)}px`;
        onChange(e.target.value);
      }}
    />
  );
}

function nextSubject(current: WinterSubjectId): WinterSubjectId {
  const idx = WINTER_SUBJECTS.findIndex(s => s.id === current);
  return WINTER_SUBJECTS[(idx + 1) % WINTER_SUBJECTS.length].id;
}

export default function WinterSchoolSheet({
  student,
  template,
  period,
  periodKor,
  winterStore,
  onEditWinterPlanner,
  customAccentStyle,
}: {
  student: WinterSheetStudentSummary;
  template: Template;
  period: 'day' | 'week' | 'month';
  periodKor: string;
  winterStore?: WinterPlannerStore;
  onEditWinterPlanner?: (studentId: string, date: string, next: WinterPlannerData) => void;
  customAccentStyle?: CSSProperties;
}) {
  const [activeBrush, setActiveBrush] = useState<WinterSubjectId | 'erase'>('math');
  const dragModeRef = useRef<{ mode: 'paint' | 'erase'; subject: WinterSubjectId } | null>(null);

  useEffect(() => {
    const stopDrag = () => {
      dragModeRef.current = null;
    };
    window.addEventListener('mouseup', stopDrag);
    return () => window.removeEventListener('mouseup', stopDrag);
  }, []);

  const storedToday = winterStore?.[winterPlannerKey(student.id, student.end)];
  const planner: WinterPlannerData = storedToday ?? createEmptyWinterPlanner();
  const editable = Boolean(onEditWinterPlanner);

  const commit = (patch: Partial<WinterPlannerData> | ((prev: WinterPlannerData) => WinterPlannerData)) => {
    if (!onEditWinterPlanner) return;
    const next = typeof patch === 'function' ? patch(planner) : { ...planner, ...patch };
    onEditWinterPlanner(student.id, student.end, next);
  };

  // Period aggregation for week / month
  const periodDays: { date: string; data: WinterPlannerData }[] = [];
  if (period !== 'day' && winterStore) {
    const prefix = `${student.id}:`;
    for (const [k, v] of Object.entries(winterStore)) {
      if (!k.startsWith(prefix)) continue;
      const d = k.slice(prefix.length);
      if (d >= student.start && d <= student.end) {
        periodDays.push({ date: d, data: v });
      }
    }
    periodDays.sort((a, b) => a.date.localeCompare(b.date));
  }

  const todayStats = computeWinterStudyStats(planner);

  const periodAgg = (() => {
    if (period === 'day') return null;
    const subjectMinutes: Record<WinterSubjectId, number> = {
      math: 0,
      korean: 0,
      english: 0,
      science: 0,
      etc: 0,
    };
    let totalMinutes = 0;
    let taskTotal = 0;
    let taskDone = 0;
    let taskPartial = 0;
    let attendedDays = 0;
    let recordedAttDays = 0;
    const dailyRows = periodDays.map(({ date, data }) => {
      const st = computeWinterStudyStats(data);
      totalMinutes += st.totalMinutes;
      taskTotal += st.taskTotal;
      taskDone += st.taskDone;
      taskPartial += st.taskPartial;
      if (data.attendance) {
        recordedAttDays += 1;
        if (data.attendance === '출석') attendedDays += 1;
      }
      for (const item of st.bySubject) {
        subjectMinutes[item.subject.id] += item.minutes;
      }
      return { date, totalMinutes: st.totalMinutes, bySubject: st.bySubject, data };
    });
    const activeDays = dailyRows.filter(r => r.totalMinutes > 0).length;
    const avgMinutes = activeDays > 0 ? Math.round(totalMinutes / activeDays) : 0;
    const bySubject = WINTER_SUBJECTS.map(subject => {
      const minutes = subjectMinutes[subject.id];
      const percent = totalMinutes > 0 ? Math.round((minutes / totalMinutes) * 100) : 0;
      return { subject, minutes, percent };
    }).filter(item => item.minutes > 0);
    const taskRate = taskTotal > 0 ? Math.round(((taskDone + taskPartial * 0.5) / taskTotal) * 100) : null;
    const attRate = recordedAttDays > 0 ? Math.round((attendedDays / recordedAttDays) * 100) : null;
    return { totalMinutes, activeDays, avgMinutes, bySubject, taskTotal, taskDone, taskPartial, taskRate, attendedDays, recordedAttDays, attRate, dailyRows };
  })();

  const displayStats = period === 'day' ? todayStats : {
    totalMinutes: periodAgg?.totalMinutes ?? 0,
    bySubject: periodAgg?.bySubject ?? [],
    taskTotal: periodAgg?.taskTotal ?? 0,
    taskDone: periodAgg?.taskDone ?? 0,
    taskPartial: periodAgg?.taskPartial ?? 0,
    taskRate: periodAgg?.taskRate ?? null,
  };

  // Header metadata (centered by default for winter stationery aesthetic)
  const academyTitle = template.academyName?.trim() || '';
  const titlePrefix = academyTitle ? `${academyTitle} ` : '';
  const defaultBadge = period === 'day' ? 'WINTER STUDY PLANNER' : period === 'week' ? 'WINTER WEEKLY PLANNER' : 'WINTER MONTHLY PLANNER';
  const cycleBadge = template.customBadge !== undefined ? template.customBadge.trim() : defaultBadge;
  const defaultSubTitle = academyTitle ? `${academyTitle} · 자습 스터디 플래너` : '자습 스터디 플래너';
  const subTitleText = template.customSubTitle !== undefined ? template.customSubTitle.trim() : defaultSubTitle;
  const defaultHeadline =
    period === 'day'
      ? `${titlePrefix}윈터스쿨 일일 자습 플래너`
      : period === 'week'
        ? `${titlePrefix}윈터스쿨 주간 자습 리포트`
        : `${titlePrefix}윈터스쿨 월간 자습 리포트`;
  const reportHeadline = template.customTitle !== undefined ? template.customTitle.trim() : defaultHeadline;
  const titlePos: TitlePosition = template.titlePosition || 'center';

  const logoHeight = Math.max(20, Math.min(120, template.logoSize ?? 38));
  const logoStyle: CSSProperties = {
    maxHeight: logoHeight,
    height: logoHeight,
    maxWidth: Math.round(logoHeight * 3.8),
    width: 'auto',
  };

  const endDay = dayjs(student.end);
  const formattedDateWithDow =
    period === 'day' && endDay.isValid()
      ? `${endDay.format('YYYY.MM.DD')} (${korWeekdays[endDay.day()]})`
      : student.dateLabel;

  // Task handlers
  const addTask = (subject: WinterSubjectId) => {
    commit(prev => ({
      ...prev,
      tasks: [...prev.tasks, { id: `wt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, subject, text: '', status: 'todo' }],
    }));
  };

  const updateTask = (taskId: string, patch: Partial<WinterTask>) => {
    commit(prev => ({
      ...prev,
      tasks: prev.tasks.map(t => (t.id === taskId ? { ...t, ...patch } : t)),
    }));
  };

  const removeTask = (taskId: string) => {
    commit(prev => ({
      ...prev,
      tasks: prev.tasks.filter(t => t.id !== taskId),
    }));
  };

  // Time tracker handlers
  const applySlot = (key: string, mode: 'paint' | 'erase', subject: WinterSubjectId) => {
    commit(prev => {
      const nextSlots = { ...prev.timeSlots };
      if (mode === 'erase') {
        if (!(key in nextSlots)) return prev;
        delete nextSlots[key];
      } else {
        if (nextSlots[key] === subject) return prev;
        nextSlots[key] = subject;
      }
      return { ...prev, timeSlots: nextSlots };
    });
  };

  const handleSlotMouseDown = (key: string) => {
    if (!editable) return;
    const current = planner.timeSlots[key];
    if (activeBrush === 'erase' || current === activeBrush) {
      dragModeRef.current = { mode: 'erase', subject: current || 'math' };
      applySlot(key, 'erase', current || 'math');
    } else {
      dragModeRef.current = { mode: 'paint', subject: activeBrush };
      applySlot(key, 'paint', activeBrush);
    }
  };

  const handleSlotMouseEnter = (key: string) => {
    if (!editable || !dragModeRef.current) return;
    applySlot(key, dragModeRef.current.mode, dragModeRef.current.subject);
  };

  const toggleWholeHour = (hour: number) => {
    if (!editable) return;
    commit(prev => {
      const keys = Array.from({ length: WINTER_SLOTS_PER_HOUR }, (_, i) => timeSlotKey(hour, i));
      const nextSlots = { ...prev.timeSlots };
      if (activeBrush === 'erase' || keys.every(k => nextSlots[k] === activeBrush)) {
        for (const k of keys) delete nextSlots[k];
      } else {
        for (const k of keys) nextSlots[k] = activeBrush;
      }
      return { ...prev, timeSlots: nextSlots };
    });
  };

  const clearAllSlots = () => {
    commit({ timeSlots: {} });
  };

  const attColorStyle: CSSProperties =
    planner.attendance === '출석'
      ? { background: '#dcfce7', color: '#15803d' }
      : planner.attendance === '지각'
        ? { background: '#fef3c7', color: '#b45309' }
        : planner.attendance === '결석'
          ? { background: '#fee2e2', color: '#b91c1c' }
          : { background: '#f1f5f9', color: '#64748b' };

  return (
    <article
      className={styles.sheet}
      data-sheet
      data-theme="winterschool"
      data-period={period}
      data-orientation={template.orientation}
      style={customAccentStyle}
    >
      <WinterBackdropSvg />

      <div className={styles.inner}>
        {/* 1. Centered Winter Header with Snowman Duo */}
        <header className={styles.header} data-title-pos={titlePos}>
          {template.logoDataUrl && (
            <div className={styles.logoWrap}>
              <img src={template.logoDataUrl} alt={academyTitle || '학원 로고'} className={styles.logoImg} style={logoStyle} />
            </div>
          )}

          <div className={styles.heroTitleRow}>
            <span className={styles.snowmanWrap}><SnowmanLeftSvg /></span>
            <div className={styles.titleStack}>
              {(cycleBadge || subTitleText) && (
                <div className={styles.eyebrowRow}>
                  {cycleBadge && (
                    <span className={styles.cycleBadge}>
                      <Snowflake size={10} style={{ display: 'inline', verticalAlign: '-1px', marginRight: 3 }} />
                      {cycleBadge}
                    </span>
                  )}
                  {subTitleText && <span className={styles.subTitle}>{subTitleText}</span>}
                </div>
              )}
              {reportHeadline && <h2 className={styles.mainTitle}>{reportHeadline}</h2>}
            </div>
            <span className={styles.snowmanWrap}><SnowmanRightSvg /></span>
          </div>

          <div className={styles.metaPill}>
            <strong className={styles.studentName}>
              {student.name} <small>({student.grade} · {student.group})</small>
            </strong>
            <span className={styles.metaDivider}>|</span>
            <span className={styles.dateLine}>Date · {formattedDateWithDow}</span>
            {editable ? (
              <input
                type="text"
                className={styles.ddayInput}
                value={planner.dDayLabel}
                placeholder="D-Day / 주차"
                data-export-hide={planner.dDayLabel.trim() ? undefined : 'true'}
                onKeyDown={e => e.stopPropagation()}
                onChange={e => commit({ dDayLabel: e.target.value })}
              />
            ) : (
              planner.dDayLabel.trim() && <span className={styles.ddayInput}>{planner.dDayLabel.trim()}</span>
            )}
          </div>
        </header>

        {/* 2. Study Goals Frosted Card */}
        <section className={styles.goalCard}>
          <span className={styles.goalTag}>
            <Snowflake size={13} color="#466c8a" /> Study Goals · 오늘의 학습 목표
          </span>
          <div className={styles.goalRow}>
            <i className={styles.goalSquare} aria-hidden="true" />
            {editable ? (
              <input
                type="text"
                aria-label="오늘의 학습 목표"
                className={styles.goalInput}
                value={planner.goalText}
                placeholder="오늘의 자습 목표를 입력하세요 (예: 수학Ⅰ 기출 2단원 완주 + 영단어 Day 15 암기)"
                onKeyDown={e => e.stopPropagation()}
                onChange={e => commit({ goalText: e.target.value })}
              />
            ) : (
              <span className={styles.goalInput}>{planner.goalText || '오늘 세운 계획을 끝까지 완주하는 하루!'}</span>
            )}
            <i className={styles.goalSquare} aria-hidden="true" />
          </div>
        </section>

        {/* 3. Centered 4 KPI Summary Cards */}
        <section className={styles.kpiGrid} aria-label="윈터스쿨 자습 요약">
          <div className={`${styles.kpiCard} ${styles.kpiCardPrimary}`}>
            <span className={styles.kpiLabel}>
              <Clock size={11} /> {period === 'day' ? '총 순공시간' : `${periodKor} 누적 순공`}
            </span>
            <strong className={styles.kpiBig}>{formatStudyDuration(displayStats.totalMinutes)}</strong>
            <span className={styles.kpiSub}>
              {period === 'day'
                ? displayStats.totalMinutes > 0
                  ? `${formatStudyDurationKor(displayStats.totalMinutes)} (${displayStats.totalMinutes / 10}칸)`
                  : '타임트래커 색칠 시 자동 합산'
                : `자습 기록 ${periodAgg?.activeDays ?? 0}일 · 평균 ${formatStudyDurationKor(periodAgg?.avgMinutes ?? 0)}`}
            </span>
          </div>

          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>
              {period === 'day' ? '등원 · 하원' : `${periodKor} 자습 출석`}
              {period === 'day' && (
                <button
                  type="button"
                  className={styles.attPill}
                  style={attColorStyle}
                  disabled={!editable}
                  title="클릭하여 출석 / 지각 / 결석 / 미기록 변경"
                  onClick={() => {
                    const idx = attendanceCycle.indexOf(planner.attendance);
                    commit({ attendance: attendanceCycle[(idx + 1) % attendanceCycle.length] });
                  }}
                >
                  {planner.attendance || '미기록'}
                </button>
              )}
            </span>
            {period === 'day' ? (
              <>
                <div className={styles.timeRangeRow}>
                  {editable ? (
                    <>
                      <input
                        type="text"
                        aria-label="등원 시간"
                        className={styles.timeInput}
                        value={planner.checkIn}
                        placeholder="09:00"
                        onKeyDown={e => e.stopPropagation()}
                        onChange={e => commit({ checkIn: e.target.value })}
                      />
                      <span style={{ fontSize: 11, fontWeight: 800, color: '#8da9bf' }}>~</span>
                      <input
                        type="text"
                        aria-label="하원 시간"
                        className={styles.timeInput}
                        value={planner.checkOut}
                        placeholder="18:00"
                        onKeyDown={e => e.stopPropagation()}
                        onChange={e => commit({ checkOut: e.target.value })}
                      />
                    </>
                  ) : (
                    <strong style={{ fontSize: 14, fontWeight: 900, color: '#1e3a5f' }}>
                      {planner.checkIn || '09:00'} ~ {planner.checkOut || '18:00'}
                    </strong>
                  )}
                </div>
                <span className={styles.kpiSub}>자습실 입·퇴실 시간</span>
              </>
            ) : (
              <>
                <strong className={styles.kpiBig} style={{ color: '#15803d' }}>
                  {periodAgg?.attendedDays ?? 0}일
                </strong>
                <span className={styles.kpiSub}>
                  {periodAgg && periodAgg.recordedAttDays > 0
                    ? `출석률 ${periodAgg.attRate ?? 0}% (기록 ${periodAgg.recordedAttDays}일)`
                    : '기간 내 자습 기록 없음'}
                </span>
              </>
            )}
          </div>

          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>
              <ListChecks size={11} /> 계획 달성률
            </span>
            <strong className={styles.kpiBig} style={{ color: '#1e3a5f' }}>
              {displayStats.taskRate !== null ? `${displayStats.taskRate}%` : '-'}
            </strong>
            <div className={styles.miniBar}>
              <div className={styles.miniBarFill} style={{ width: `${displayStats.taskRate ?? 0}%` }} />
            </div>
            <span className={styles.kpiSub}>
              {displayStats.taskTotal > 0
                ? `완료 ${displayStats.taskDone} · 진행 ${displayStats.taskPartial} / ${displayStats.taskTotal}`
                : '계획 항목 미등록'}
            </span>
          </div>

          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>
              <Sparkles size={11} /> 자습 태도 · 테스트
            </span>
            <div className={styles.statusToggleRow}>
              <button
                type="button"
                className={`${styles.chipBtn} ${
                  planner.focusLevel === '상'
                    ? styles.chipBtnGood
                    : planner.focusLevel === '중'
                      ? styles.chipBtnWarn
                      : styles.chipBtnBad
                }`}
                disabled={!editable}
                onClick={() => {
                  const idx = focusCycle.indexOf(planner.focusLevel);
                  commit({ focusLevel: focusCycle[(idx + 1) % focusCycle.length] });
                }}
                title="클릭하여 집중도(상/중/하) 변경"
              >
                집중도 {planner.focusLevel}
              </button>
              <button
                type="button"
                className={`${styles.chipBtn} ${planner.phoneSubmitted ? styles.chipBtnGood : styles.chipBtnWarn}`}
                disabled={!editable}
                onClick={() => commit({ phoneSubmitted: !planner.phoneSubmitted })}
                title="클릭하여 휴대폰 제출 상태 변경"
              >
                <Smartphone size={10} />
                {planner.phoneSubmitted ? '폰 제출' : '폰 미제출'}
              </button>
            </div>
            <span className={styles.testScoreRow}>
              당일 테스트:
              {editable ? (
                <input
                  type="text"
                  aria-label="당일 테스트 점수"
                  className={styles.testScoreInput}
                  value={planner.testScore}
                  placeholder="미응시"
                  onKeyDown={e => e.stopPropagation()}
                  onChange={e => commit({ testScore: e.target.value })}
                />
              ) : (
                <strong style={{ color: planner.testScore.trim() ? '#1e3a5f' : '#6b89a3' }}>
                  {planner.testScore.trim() || '미응시'}
                </strong>
              )}
            </span>
          </div>
        </section>

        {/* 4. Main 2-Column Frosted White Stationery Card */}
        <section className={styles.mainCardShell}>
          {/* Left Column: Subject Tasks Checklist + Subject Time Breakdown */}
          <div className={styles.colPane}>
            <div className={styles.cardHead}>
              <h3 className={styles.cardHeadTitle}>
                <Snowflake size={14} color="#466c8a" />
                {period === 'day' ? 'Subject · 과목별 자습 계획' : `${periodKor} 주요 학습 계획`}
              </h3>
              <span className={styles.cardHeadSub}>
                {editable ? '과목 뱃지·체크박스 클릭으로 전환' : `${displayStats.taskDone}/${displayStats.taskTotal} 완료`}
              </span>
            </div>

            {editable && (
              <div className={styles.taskToolbar} data-export-hide="true">
                <div className={styles.quickAddGroup}>
                  {WINTER_SUBJECTS.map(subj => (
                    <button
                      key={subj.id}
                      type="button"
                      className={styles.quickAddBtn}
                      style={{ background: subj.soft, borderColor: subj.border, color: subj.text }}
                      onClick={() => addTask(subj.id)}
                    >
                      <Plus size={10} /> {subj.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className={styles.taskList}>
              {planner.tasks.length === 0 ? (
                <div className={styles.emptyTasks}>
                  {editable
                    ? '위 과목 버튼(+ 수학, + 국어, + 영어, + 탐구)을 눌러 오늘의 자습 계획을 추가하세요.'
                    : '등록된 자습 계획 항목이 없습니다.'}
                </div>
              ) : (
                planner.tasks.map(task => {
                  const subj = WINTER_SUBJECT_MAP[task.subject] ?? WINTER_SUBJECT_MAP.math;
                  const isEmptyRow = !task.text.trim();
                  return (
                    <div
                      key={task.id}
                      className={`${styles.taskRow} ${editable ? '' : styles.taskRowReadonly}`}
                      data-export-hide={isEmptyRow ? 'true' : undefined}
                    >
                      <button
                        type="button"
                        className={styles.subjectBadgeBtn}
                        style={{ background: subj.soft, borderColor: subj.border, color: subj.text }}
                        disabled={!editable}
                        title="클릭하여 과목 변경"
                        onClick={() => updateTask(task.id, { subject: nextSubject(task.subject) })}
                      >
                        {subj.label}
                      </button>

                      {editable ? (
                        <input
                          type="text"
                          aria-label={`${subj.label} 학습 내용`}
                          className={`${styles.taskTextInput} ${task.status === 'done' ? styles.taskTextInputDone : ''}`}
                          value={task.text}
                          placeholder={`${subj.label} 교재 · 단원 · 목표 분량 입력`}
                          onKeyDown={e => e.stopPropagation()}
                          onChange={e => updateTask(task.id, { text: e.target.value })}
                        />
                      ) : (
                        <span className={`${styles.taskTextInput} ${task.status === 'done' ? styles.taskTextInputDone : ''}`}>
                          {task.text}
                        </span>
                      )}

                      <button
                        type="button"
                        aria-label={`${task.text || subj.label} 완료 상태 변경`}
                        className={styles.statusBoxBtn}
                        disabled={!editable}
                        title="클릭하여 완료 / 진행중 / 미완료 전환"
                        style={
                          task.status === 'done'
                            ? { background: subj.color, borderColor: subj.color, color: '#ffffff' }
                            : task.status === 'partial'
                              ? { background: subj.soft, borderColor: subj.color, color: subj.text }
                              : { background: '#ffffff', borderColor: '#9ab7ce', color: '#94a3b8' }
                        }
                        onClick={() => updateTask(task.id, { status: cycleTaskStatus(task.status) })}
                      >
                        {task.status === 'done' ? <Check size={12} strokeWidth={3} /> : task.status === 'partial' ? '△' : ''}
                      </button>

                      {editable && (
                        <button
                          type="button"
                          aria-label="항목 삭제"
                          className={styles.removeTaskBtn}
                          data-export-hide="true"
                          onClick={() => removeTask(task.id)}
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Subject Time Distribution Breakdown */}
            <div className={styles.breakdownBox}>
              <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 10.5, fontWeight: 800, color: '#355a78' }}>과목별 순공시간 분포</span>
                <span style={{ fontSize: 10, fontWeight: 900, color: 'var(--theme-accent, #2c5278)' }}>
                  · 총 {formatStudyDurationKor(displayStats.totalMinutes)}
                </span>
              </div>
              <div className={styles.breakdownBar}>
                {displayStats.bySubject.length > 0 ? (
                  displayStats.bySubject.map(item => (
                    <div
                      key={item.subject.id}
                      style={{ width: `${item.percent}%`, background: item.subject.color }}
                      title={`${item.subject.label} ${formatStudyDurationKor(item.minutes)} (${item.percent}%)`}
                    />
                  ))
                ) : (
                  <div style={{ width: '100%', background: '#e2edf5' }} />
                )}
              </div>
              <div className={styles.breakdownLegend}>
                {displayStats.bySubject.length > 0 ? (
                  displayStats.bySubject.map(item => (
                    <span key={item.subject.id} className={styles.breakdownChip}>
                      <i className={styles.breakdownDot} style={{ background: item.subject.color }} />
                      {item.subject.label} {formatStudyDurationKor(item.minutes)} ({item.percent}%)
                    </span>
                  ))
                ) : (
                  <span style={{ fontSize: 10, color: '#7c99b2' }}>
                    타임트래커에 과목별 자습 시간을 색칠하면 분포가 자동 표시됩니다.
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Motemote 10-Minute Time Tracker (day) OR Period Study Time Bars (week/month) */}
          <div className={`${styles.colPane} ${styles.colPaneRight}`}>
            <div className={styles.cardHead}>
              <h3 className={styles.cardHeadTitle}>
                <Snowflake size={14} color="#466c8a" />
                {period === 'day' ? 'Schedule · 10분 타임트래커' : `${periodKor} 일별 순공시간 추이`}
              </h3>
              <span className={styles.cardHeadSub}>
                {period === 'day' ? `총 ${formatStudyDuration(todayStats.totalMinutes)}` : `총 ${formatStudyDuration(displayStats.totalMinutes)}`}
              </span>
            </div>

            {period === 'day' ? (
              <>
                {editable && (
                  <>
                    <div className={styles.paletteRow} data-export-hide="true" role="group" aria-label="타임트래커 과목 브러시">
                      {WINTER_SUBJECTS.map(subj => (
                        <button
                          key={subj.id}
                          type="button"
                          className={`${styles.brushBtn} ${activeBrush === subj.id ? styles.brushBtnActive : ''}`}
                          style={{ background: subj.soft, borderColor: subj.border, color: subj.text }}
                          aria-pressed={activeBrush === subj.id}
                          onClick={() => setActiveBrush(subj.id)}
                        >
                          <i className={styles.breakdownDot} style={{ background: subj.color }} />
                          {subj.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        className={`${styles.brushBtn} ${activeBrush === 'erase' ? styles.brushBtnActive : ''}`}
                        aria-pressed={activeBrush === 'erase'}
                        onClick={() => setActiveBrush('erase')}
                      >
                        <Eraser size={10} /> 지우개
                      </button>
                      {todayStats.totalMinutes > 0 && (
                        <button type="button" className={styles.clearSlotsBtn} onClick={clearAllSlots} title="타임트래커 전체 초기화">
                          <RotateCcw size={10} /> 초기화
                        </button>
                      )}
                    </div>
                    <p className={styles.trackerHint} data-export-hide="true">
                      10분 칸 클릭·드래그 색칠 · 왼쪽 시(09~22) 클릭=1시간 일괄
                    </p>
                  </>
                )}

                <table className={styles.trackerTable} aria-label="10분 단위 스터디 타임트래커">
                  <thead>
                    <tr>
                      <th>HR</th>
                      <th>10</th>
                      <th>20</th>
                      <th>30</th>
                      <th>40</th>
                      <th>50</th>
                      <th>60</th>
                    </tr>
                  </thead>
                  <tbody>
                    {WINTER_TRACKER_HOURS.map(hour => {
                      const hourStr = String(hour).padStart(2, '0');
                      return (
                        <tr key={hour}>
                          <td
                            className={styles.trackerHourCell}
                            onClick={() => toggleWholeHour(hour)}
                            title={`${hourStr}시 1시간 일괄 채우기/지우기`}
                          >
                            {hourStr}
                          </td>
                          {Array.from({ length: WINTER_SLOTS_PER_HOUR }, (_, slotIdx) => {
                            const key = timeSlotKey(hour, slotIdx);
                            const filledSubject = planner.timeSlots[key];
                            const meta = filledSubject ? WINTER_SUBJECT_MAP[filledSubject] : null;
                            return (
                              <td
                                key={key}
                                data-slot={key}
                                data-subject={filledSubject || ''}
                                className={`${styles.trackerSlotCell} ${slotIdx === 2 ? styles.trackerSlotHalf : ''}`}
                                onMouseDown={e => {
                                  e.preventDefault();
                                  handleSlotMouseDown(key);
                                }}
                                onMouseEnter={() => handleSlotMouseEnter(key)}
                                title={`${hourStr}:${String(slotIdx * 10).padStart(2, '0')} ~ ${hourStr}:${String((slotIdx + 1) * 10).padStart(2, '0')}${meta ? ` (${meta.label})` : ''}`}
                              >
                                {meta && <span className={styles.trackerSlotFill} style={{ background: meta.color }} />}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            ) : (
              <div className={styles.periodBars}>
                {periodAgg && periodAgg.dailyRows.length > 0 ? (
                  periodAgg.dailyRows.slice(-14).map(row => {
                    const maxMin = Math.max(360, ...periodAgg.dailyRows.map(r => r.totalMinutes));
                    return (
                      <div key={row.date} className={styles.periodBarRow}>
                        <span className={styles.periodBarDate}>
                          {dayjs(row.date).format('M/D')} ({korWeekdays[dayjs(row.date).day()]})
                        </span>
                        <div className={styles.periodBarTrack}>
                          {row.bySubject.map(item => (
                            <div
                              key={item.subject.id}
                              style={{
                                width: `${(item.minutes / maxMin) * 100}%`,
                                background: item.subject.color,
                              }}
                              title={`${item.subject.label} ${formatStudyDurationKor(item.minutes)}`}
                            />
                          ))}
                        </div>
                        <span className={styles.periodBarVal}>{formatStudyDuration(row.totalMinutes)}</span>
                      </div>
                    );
                  })
                ) : (
                  <div className={styles.emptyTasks}>
                    이 기간에 저장된 윈터스쿨 자습 기록이 없습니다. 일일 보고서에서 날짜별 타임트래커를 입력하면 자동으로 누적됩니다.
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* 5. Bottom Notes & Next Plan Frosted White Card */}
        <footer className={styles.bottomCard}>
          <div className={styles.cardHead} style={{ paddingBottom: 4 }}>
            <h3 className={styles.cardHeadTitle}>
              <Snowflake size={14} color="#466c8a" />
              Notes · 담당 선생님 자습 피드백
            </h3>
          </div>

          {editable ? (
            <AutoGrowComment
              value={planner.feedback}
              placeholder={`${student.name} 학생의 자습 집중도·계획 이행 상태·보완할 과목에 대한 선생님 코멘트를 입력하세요.`}
              onChange={val => commit({ feedback: val })}
            />
          ) : (
            <p style={{ margin: 0, fontSize: 11.5, lineHeight: 1.55, color: '#1e3a5f', textAlign: 'center', whiteSpace: 'pre-line' }}>
              {planner.feedback ||
                `${student.name} 학생은 오늘 총 ${formatStudyDurationKor(displayStats.totalMinutes)} 동안 계획에 맞춰 성실하게 자습을 진행했습니다.`}
            </p>
          )}

          <div className={styles.nextGoalRow}>
            <span className={styles.nextGoalLabel}>
              <Flag size={11} style={{ display: 'inline', verticalAlign: '-1px', marginRight: 3 }} />
              내일 자습 계획
            </span>
            {editable ? (
              <input
                type="text"
                aria-label="내일 자습 계획"
                className={styles.nextGoalInput}
                value={planner.tomorrowGoal}
                placeholder="내일 이어서 진행할 자습 범위나 과제를 입력하세요"
                onKeyDown={e => e.stopPropagation()}
                onChange={e => commit({ tomorrowGoal: e.target.value })}
              />
            ) : (
              <span className={styles.nextGoalInput}>
                {planner.tomorrowGoal || '계획표에 따라 오답 복습 및 다음 단원 자습 진행'}
              </span>
            )}
          </div>
        </footer>

        {template.footerNotice?.trim() && (
          <div className={styles.footerNotice}>
            <Megaphone size={13} />
            <span>{template.footerNotice.trim()}</span>
          </div>
        )}
      </div>
    </article>
  );
}
