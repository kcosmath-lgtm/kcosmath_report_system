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

test('isSameTabBroadcast filters same-tab BroadcastChannel messages and accepts external ones', () => {
  const { STORAGE_TAB_ID, isSameTabBroadcast } = require('../src/lib/report-storage.ts');
  assert.equal(typeof STORAGE_TAB_ID, 'string');
  assert.ok(STORAGE_TAB_ID.length > 0);
  assert.equal(isSameTabBroadcast({ type: 'changed', source: STORAGE_TAB_ID }), true);
  assert.equal(isSameTabBroadcast({ type: 'changed', source: 'another-tab' }), false);
  assert.equal(isSameTabBroadcast('changed'), false);
  assert.equal(isSameTabBroadcast(null), false);
});

test('StudentSidebar ignores focus/visibility changes and skips duplicate onBatchSelect emissions', async () => {
  const previous = {
    window: global.window,
    document: global.document,
    BroadcastChannel: global.BroadcastChannel,
  };
  global.window = new EventTarget();
  global.document = new EventTarget();
  global.document.visibilityState = 'visible';
  global.BroadcastChannel = undefined;

  const originalLoad = Module._load;
  let loadCalls = 0;
  let currentRoster = [
    {
      id: 'class-1',
      group: '중2 A반',
      students: [
        { id: 'stu-1', name: '김민수', grade: '중2', version: 1 },
        { id: 'stu-2', name: '이서연', grade: '중2', version: 1 },
      ],
    },
  ];
  const { STORAGE_TAB_ID, isSameTabBroadcast } = require('../src/lib/report-storage.ts');

  Module._load = function (request, parent, isMain) {
    if (request.endsWith('.css')) return new Proxy({}, { get: (_, k) => String(k) });
    if (request === '../../lib/report-storage' || request === './report-storage') {
      return {
        STORAGE_TAB_ID,
        isSameTabBroadcast,
        loadStudents: async () => {
          loadCalls++;
          return JSON.parse(JSON.stringify(currentRoster));
        },
      };
    }
    return originalLoad.call(this, request, parent, isMain);
  };

  delete require.cache[require.resolve('../src/components/layout/Sidebar.tsx')];
  const StudentSidebar = require('../src/components/layout/Sidebar.tsx').default;

  const emitted = [];
  let root;
  try {
    await act(async () => {
      root = create(
        React.createElement(StudentSidebar, {
          isOpen: true,
          onClose() {},
          onBatchSelect(list) {
            emitted.push(list);
          },
        })
      );
    });
    assert.equal(loadCalls, 1);

    // Select whole class
    const classCheckbox = root.root.findByProps({ 'aria-label': '중2 A반 전체 선택' });
    await act(async () => {
      classCheckbox.props.onChange();
    });
    const emitCountAfterSelect = emitted.length;
    assert.equal(emitted[emitted.length - 1].length, 2);

    // Focus and visibilitychange should NOT reload students or re-emit selection
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    assert.equal(loadCalls, 1);
    assert.equal(emitted.length, emitCountAfterSelect);

    // Roster refresh with identical selected students should reload sidebar once, but NOT re-emit onBatchSelect
    await act(async () => {
      window.dispatchEvent(new Event('cosmath-roster-changed'));
    });
    assert.equal(loadCalls, 2);
    assert.equal(emitted.length, emitCountAfterSelect);

    // Roster refresh where a selected student's name actually changed SHOULD emit updated selection
    currentRoster = [
      {
        id: 'class-1',
        group: '중2 A반',
        students: [
          { id: 'stu-1', name: '김민수(개명)', grade: '중2', version: 2 },
          { id: 'stu-2', name: '이서연', grade: '중2', version: 1 },
        ],
      },
    ];
    await act(async () => {
      window.dispatchEvent(new Event('cosmath-roster-changed'));
    });
    assert.equal(loadCalls, 3);
    assert.equal(emitted.length, emitCountAfterSelect + 1);
    assert.equal(emitted[emitted.length - 1][0].name, '김민수(개명)');
  } finally {
    if (root) await act(async () => root.unmount());
    Module._load = originalLoad;
    Object.assign(global, previous);
  }
});
