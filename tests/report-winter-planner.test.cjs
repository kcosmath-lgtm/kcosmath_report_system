const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');
const React = require('react');
const { create, act } = require('react-test-renderer');

global.IS_REACT_ACT_ENVIRONMENT = true;
for (const ext of ['.ts', '.tsx']) {
  require.extensions[ext] = (m, f) =>
    m._compile(
      ts.transpileModule(fs.readFileSync(f, 'utf8'), {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          esModuleInterop: true,
        },
      }).outputText,
      f
    );
}

function collectText(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ').replace(/\s+/g, ' ');
  if (node.children) return node.children.map(collectText).join(' ').replace(/\s+/g, ' ');
  return '';
}

function loadModules() {
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request.endsWith('.css')) return new Proxy({}, { get: (_, k) => String(k) });
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    for (const p of [
      '../src/app/report/new/winter-planner.ts',
      '../src/app/report/new/WinterSchoolSheet.tsx',
      '../src/app/report/new/ReportSheets.tsx',
      '../src/app/report/new/templates.ts',
    ]) {
      delete require.cache[require.resolve(p)];
    }
    const plannerMod = require('../src/app/report/new/winter-planner.ts');
    const ReportSheets = require('../src/app/report/new/ReportSheets.tsx').default;
    const templatesMod = require('../src/app/report/new/templates.ts');
    return { ...plannerMod, ReportSheets, ...templatesMod };
  } finally {
    Module._load = originalLoad;
  }
}

test('winter planner computes study duration, subject breakdown, and task completion rate', () => {
  const { computeWinterStudyStats, formatStudyDuration, formatStudyDurationKor, cycleTaskStatus, sanitizeWinterPlannerData } = loadModules();

  const stats = computeWinterStudyStats({
    checkIn: '09:00',
    checkOut: '18:00',
    dDayLabel: 'D-30',
    goalText: '수학 완주',
    tasks: [
      { id: 't1', subject: 'math', text: '쎈 수1 2단원', status: 'done' },
      { id: 't2', subject: 'english', text: '영단어 Day 10', status: 'partial' },
      { id: 't3', subject: 'korean', text: '비문학 3지문', status: 'todo' },
      { id: 't4', subject: 'etc', text: '   ', status: 'todo' }, // blank ignored
    ],
    timeSlots: {
      '09:0': 'math',
      '09:1': 'math',
      '09:2': 'math',
      '09:3': 'math',
      '09:4': 'math',
      '09:5': 'math', // 60m math
      '10:0': 'english',
      '10:1': 'english',
      '10:2': 'english', // 30m english
    },
    focusLevel: '상',
    phoneSubmitted: true,
    tomorrowGoal: '',
  });

  assert.equal(stats.totalMinutes, 90);
  assert.equal(formatStudyDuration(stats.totalMinutes), '1H 30M');
  assert.equal(formatStudyDurationKor(stats.totalMinutes), '1시간 30분');
  assert.equal(stats.bySubject.length, 2);
  assert.equal(stats.bySubject[0].subject.id, 'math');
  assert.equal(stats.bySubject[0].minutes, 60);
  assert.equal(stats.bySubject[1].subject.id, 'english');
  assert.equal(stats.bySubject[1].minutes, 30);
  assert.equal(stats.taskTotal, 3);
  assert.equal(stats.taskDone, 1);
  assert.equal(stats.taskPartial, 1);
  assert.equal(stats.taskRate, 50);

  assert.equal(cycleTaskStatus('todo'), 'done');
  assert.equal(cycleTaskStatus('done'), 'partial');
  assert.equal(cycleTaskStatus('partial'), 'todo');

  const sanitized = sanitizeWinterPlannerData({
    checkIn: '08:30',
    timeSlots: { '09:0': 'math', bad: 'math', '09:9': 'math', '10:0': 'invalid' },
  });
  assert.equal(sanitized.checkIn, '08:30');
  assert.deepEqual(sanitized.timeSlots, { '09:0': 'math' });
});

test('winterschool template renders Motemote-style daily planner with interactive slot painting', async () => {
  const previousWindow = global.window;
  global.window = new EventTarget();
  const { ReportSheets, buildStructuredTemplate, isTemplate, winterPlannerKey } = loadModules();

  const template = buildStructuredTemplate({
    cycle: 'day',
    focus: 'balanced',
    theme: 'winterschool',
    orientation: 'portrait',
    enabledKinds: ['attendance', 'homework', 'grades', 'progress', 'feedback'],
  });
  assert.equal(isTemplate(template), true);
  assert.equal(template.theme, 'winterschool');

  const preview = {
    id: 'stu-w1',
    name: '이서연',
    grade: '고1',
    group: '윈터자습반',
    start: '2026-12-09',
    end: '2026-12-09',
    daily: [
      {
        id: 'd1',
        student_id: 'stu-w1',
        record_date: '2026-12-09',
        attendance: '결석',
        reason: '',
        exams: [{ id: 'db-ex', name: '정규반시험', score: 99, max_score: 100, scope: '', memo: '' }],
        version: 1,
      },
    ],
    wrong: [
      {
        id: 'w1',
        student_id: 'stu-w1',
        record_date: '2026-12-09',
        total_wrong: 5,
        corrected_count: 2,
        completed: false,
        homework_status: 'X',
        memo: '기존 DB 피드백 절대 노출 금지',
        version: 1,
      },
    ],
    books: [],
    entries: [],
  };

  let store = {
    [winterPlannerKey('stu-w1', '2026-12-09')]: {
      attendance: '출석',
      checkIn: '09:00',
      checkOut: '21:00',
      dDayLabel: '윈터 1주차',
      goalText: '수학Ⅰ + 영어 독해 완주',
      tasks: [
        { id: 't1', subject: 'math', text: '마플시너지 수1 30문항', status: 'done' },
        { id: 't2', subject: 'english', text: '수능특강 2강', status: 'todo' },
      ],
      timeSlots: {
        '09:0': 'math',
        '09:1': 'math',
        '09:2': 'math',
        '09:3': 'math',
        '09:4': 'math',
        '09:5': 'math',
      },
      focusLevel: '상',
      phoneSubmitted: true,
      testScore: '',
      feedback: '윈터스쿨 전용 피드백',
      tomorrowGoal: '국어 비문학 4지문',
    },
  };

  const edits = [];
  let dbFeedbackCalls = 0;
  const onEditWinterPlanner = (studentId, date, next) => {
    edits.push({ studentId, date, next });
    store = { ...store, [winterPlannerKey(studentId, date)]: next };
  };
  const onEditFeedback = () => {
    dbFeedbackCalls += 1;
  };

  let root;
  try {
    await act(async () => {
      root = create(
        React.createElement(ReportSheets, {
          preview,
          template,
          winterStore: store,
          onEditWinterPlanner,
          onEditFeedback,
        })
      );
    });

    const text = collectText(root.toJSON());
    assert.ok(text.includes('윈터스쿨 일일 자습 플래너'));
    assert.ok(text.includes('1H 00M'));
    assert.ok(text.includes('50%'));
    assert.ok(text.includes('집중도 상'));
    assert.ok(text.includes('출석'), 'uses winter planner attendance, not regular DB attendance');
    assert.ok(!text.includes('기존 DB 피드백 절대 노출 금지'), 'never reads regular DB feedback');
    assert.ok(!text.includes('99점'), 'never reads regular DB exam score');

    // Editing feedback updates winterStore only and NEVER calls DB onEditFeedback
    const textarea = root.root.findByType('textarea');
    assert.equal(textarea.props.value, '윈터스쿨 전용 피드백');
    await act(async () => {
      textarea.props.onChange({ currentTarget: { style: {}, scrollHeight: 50 }, target: { value: '수정된 윈터 피드백' } });
    });
    assert.equal(dbFeedbackCalls, 0);
    assert.equal(store[winterPlannerKey('stu-w1', '2026-12-09')].feedback, '수정된 윈터 피드백');

    // Click slot 10:0 to paint with default 'math' brush
    const slot10_0 = root.root.findByProps({ 'data-slot': '10:0' });
    await act(async () => {
      slot10_0.props.onMouseDown({ preventDefault() {} });
    });
    assert.equal(edits[edits.length - 1].next.timeSlots['10:0'], 'math');

    // Re-render with updated store and verify 1H 10M
    await act(async () => {
      root.update(
        React.createElement(ReportSheets, {
          preview,
          template,
          winterStore: store,
          onEditWinterPlanner,
          onEditFeedback,
        })
      );
    });
    assert.ok(collectText(root.toJSON()).includes('1H 10M'));
  } finally {
    if (root) await act(async () => root.unmount());
    global.window = previousWindow;
  }
});

test('winterschool weekly report aggregates multiple days from winterStore', async () => {
  const previousWindow = global.window;
  global.window = new EventTarget();
  const { ReportSheets, buildStructuredTemplate, winterPlannerKey } = loadModules();

  const template = buildStructuredTemplate({
    cycle: 'week',
    focus: 'balanced',
    theme: 'winterschool',
    orientation: 'portrait',
    enabledKinds: ['attendance', 'progress', 'feedback'],
  });

  const preview = {
    id: 'stu-w2',
    name: '박지훈',
    grade: '고2',
    group: '윈터자습반',
    start: '2026-12-07',
    end: '2026-12-13',
    daily: [],
    wrong: [],
    books: [],
    entries: [],
  };

  const store = {
    [winterPlannerKey('stu-w2', '2026-12-07')]: {
      attendance: '출석',
      checkIn: '09:00',
      checkOut: '18:00',
      dDayLabel: '',
      goalText: '',
      tasks: [{ id: 'a', subject: 'math', text: '미적분', status: 'done' }],
      timeSlots: { '09:0': 'math', '09:1': 'math', '09:2': 'math' }, // 30m
      focusLevel: '상',
      phoneSubmitted: true,
      testScore: '',
      feedback: '',
      tomorrowGoal: '',
    },
    [winterPlannerKey('stu-w2', '2026-12-08')]: {
      attendance: '출석',
      checkIn: '09:00',
      checkOut: '18:00',
      dDayLabel: '',
      goalText: '',
      tasks: [{ id: 'b', subject: 'science', text: '물리학1', status: 'done' }],
      timeSlots: { '10:0': 'science', '10:1': 'science', '10:2': 'science' }, // 30m
      focusLevel: '상',
      phoneSubmitted: true,
      testScore: '',
      feedback: '',
      tomorrowGoal: '',
    },
  };

  let root;
  try {
    await act(async () => {
      root = create(React.createElement(ReportSheets, { preview, template, winterStore: store }));
    });
    const text = collectText(root.toJSON());
    assert.ok(text.includes('윈터스쿨 주간 자습 리포트'));
    assert.ok(text.includes('1H 00M'));
    assert.ok(text.includes('자습 기록 2일'));
    assert.ok(text.includes('100%'));
  } finally {
    if (root) await act(async () => root.unmount());
    global.window = previousWindow;
  }
});
