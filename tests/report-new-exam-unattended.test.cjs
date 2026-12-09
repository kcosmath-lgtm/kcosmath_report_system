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
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  if (node.children) return node.children.map(collectText).join(' ');
  return '';
}

function loadReportSheets() {
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request.endsWith('.css')) return new Proxy({}, { get: (_, k) => String(k) });
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    delete require.cache[require.resolve('../src/app/report/new/ReportSheets.tsx')];
    const ReportSheets = require('../src/app/report/new/ReportSheets.tsx').default;
    const { buildStructuredTemplate } = require('../src/app/report/new/templates.ts');
    return { ReportSheets, buildStructuredTemplate };
  } finally {
    Module._load = originalLoad;
  }
}

function makePreview({ todayExams = [], pastExams = [] } = {}) {
  const daily = [];
  if (pastExams.length > 0) {
    daily.push({
      id: 'daily-past',
      student_id: 'stu-1',
      record_date: '2026-12-07',
      attendance: '출석',
      reason: '',
      exams: pastExams,
      version: 1,
    });
  }
  daily.push({
    id: 'daily-today',
    student_id: 'stu-1',
    record_date: '2026-12-09',
    attendance: '출석',
    reason: '',
    exams: todayExams,
    version: 1,
  });
  return {
    id: 'stu-1',
    name: '김민수',
    grade: '중2',
    group: '중2 A반',
    start: '2026-12-09',
    end: '2026-12-09',
    daily,
    wrong: [],
    books: [],
    entries: [],
  };
}

test('saebom daily report shows 미응시 when today exam score is not entered even if past exams exist', async () => {
  const { ReportSheets, buildStructuredTemplate } = loadReportSheets();
  const template = buildStructuredTemplate({
    cycle: 'day',
    focus: 'balanced',
    theme: 'saebom',
    orientation: 'portrait',
    enabledKinds: ['attendance', 'grades', 'feedback'],
  });
  const preview = makePreview({
    todayExams: [],
    pastExams: [{ id: 'ex-1', name: '단원평가', score: 88, max_score: 100, scope: '', memo: '' }],
  });

  let root;
  await act(async () => {
    root = create(React.createElement(ReportSheets, { preview, template }));
  });
  const text = collectText(root.toJSON());
  assert.ok(text.includes('당일 테스트 결과'), 'should render today test summary label');
  assert.ok(text.includes('미응시'), 'should show 미응시 when today exam is missing');
  assert.ok(text.includes('당일 미응시'), 'should show 당일 미응시 in grades header');
  await act(async () => root.unmount());
});

test('saebom daily report shows score instead of 미응시 when today exam score is entered', async () => {
  const { ReportSheets, buildStructuredTemplate } = loadReportSheets();
  const template = buildStructuredTemplate({
    cycle: 'day',
    focus: 'balanced',
    theme: 'saebom',
    orientation: 'portrait',
    enabledKinds: ['attendance', 'grades', 'feedback'],
  });
  const preview = makePreview({
    todayExams: [{ id: 'ex-today', name: '일일테스트', score: 92, max_score: 100, scope: '', memo: '' }],
  });

  let root;
  await act(async () => {
    root = create(React.createElement(ReportSheets, { preview, template }));
  });
  const text = collectText(root.toJSON());
  assert.ok(text.includes('92점'), 'should render entered score');
  assert.ok(!text.includes('미응시'), 'should not show 미응시 when today exam exists');
  await act(async () => root.unmount());
});

test('miricheck daily report shows 당일 미응시 / 미응시 when today exam score is not entered', async () => {
  const { ReportSheets, buildStructuredTemplate } = loadReportSheets();
  const template = buildStructuredTemplate({
    cycle: 'day',
    focus: 'balanced',
    theme: 'miricheck',
    orientation: 'portrait',
    enabledKinds: ['attendance', 'grades', 'feedback'],
  });

  // Case 1: no exams at all
  let root;
  await act(async () => {
    root = create(React.createElement(ReportSheets, { preview: makePreview(), template }));
  });
  let text = collectText(root.toJSON());
  assert.ok(text.includes('당일 미응시'), 'should show 당일 미응시 in DayBody header');
  assert.ok(text.includes('미응시'), 'should show 미응시 in emptyBox');
  await act(async () => root.unmount());

  // Case 2: past exam exists, today exam missing
  await act(async () => {
    root = create(
      React.createElement(ReportSheets, {
        preview: makePreview({
          pastExams: [{ id: 'ex-1', name: '단원평가', score: 80, max_score: 100, scope: '', memo: '' }],
        }),
        template,
      })
    );
  });
  text = collectText(root.toJSON());
  assert.ok(text.includes('당일 미응시 · 최근 평균 80점'), 'should show 당일 미응시 alongside recent average');
  await act(async () => root.unmount());
});
