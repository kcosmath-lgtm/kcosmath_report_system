import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createRequire, Module } from "node:module";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";

function loadTsModule(relPath, injected = {}) {
  const fullPath = fileURLToPath(new URL(relPath, import.meta.url));
  const code = readFileSync(fullPath, "utf8");
  const transpiled = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const m = new Module(fullPath);
  const localRequire = createRequire(fullPath);
  m.require = id => {
    if (Object.prototype.hasOwnProperty.call(injected, id)) return injected[id];
    return localRequire(id);
  };
  m.filename = fullPath;
  m.paths = Module._nodeModulePaths(path.dirname(fullPath));
  m._compile(transpiled, fullPath);
  return m.exports;
}

const geoEngine = loadTsModule("../src/lib/math-geometry-engine.ts");
const {
  aggregateExamAnalysisReport,
  buildHeuristicProblemAnalysis,
  extractMathKeywords,
  findLibraryCandidates,
  inferQuestionType,
  parsePointsValue,
} = loadTsModule("../src/lib/exam-analyzer.ts", {
  "./math-geometry-engine": geoEngine,
});

test("exam analyzer matches uploaded library problems and computes deterministic chart metrics", () => {
  const libraryDocs = [
    {
      id: "doc-olympos",
      title: "올림포스 공통수학1",
      category: "printout",
      schoolName: "대진고",
      examYear: 2026,
      grade: "고1",
      subject: "공통수학1",
      fileName: "olympos.pdf",
      fileType: "pdf",
      pageCount: 12,
      problemCount: 1,
      createdAt: "2026-04-01T00:00:00.000Z",
      updatedAt: "2026-04-01T00:00:00.000Z",
      problems: [
        {
          id: "lib-p1",
          documentId: "doc-olympos",
          documentTitle: "올림포스 공통수학1",
          category: "printout",
          number: "12",
          points: "4점",
          grade: "고1",
          subject: "공통수학1",
          unit: "다항식",
          difficulty: 3,
          question: "다항식 $P(x)=x^3+ax^2-4x+2$를 $x-1$로 나눈 나머지가 $5$일 때, $P(x)$를 $x+2$로 나눈 나머지는?",
          boxContent: "",
          choices: ["$1$", "$2$", "$3$", "$4$", "$5$"],
          conceptSummary: "다항식 · 나머지정리",
          keywords: extractMathKeywords(
            "다항식 $P(x)=x^3+ax^2-4x+2$를 $x-1$로 나눈 나머지가 $5$일 때, $P(x)$를 $x+2$로 나눈 나머지는?",
            "",
            [],
            "다항식"
          ),
          sourcePage: 14,
          createdAt: "2026-04-01T00:00:00.000Z",
        },
      ],
    },
    {
      id: "doc-prev-exam",
      title: "대진고 2025 1학기 중간",
      category: "school_exam",
      schoolName: "대진고",
      examYear: 2025,
      examTerm: "1학기 중간",
      grade: "고1",
      subject: "공통수학1",
      fileName: "daejin-2025.pdf",
      fileType: "pdf",
      pageCount: 4,
      problemCount: 1,
      createdAt: "2025-05-01T00:00:00.000Z",
      updatedAt: "2025-05-01T00:00:00.000Z",
      problems: [
        {
          id: "lib-p2",
          documentId: "doc-prev-exam",
          documentTitle: "대진고 2025 1학기 중간",
          category: "school_exam",
          number: "서1",
          points: "8점",
          grade: "고1",
          subject: "공통수학1",
          unit: "이차함수",
          difficulty: 4,
          question: "이차함수 $f(x)=x^2-2ax+3$의 최솟값이 $k$일 때 풀이 과정을 서술하시오.",
          boxContent: "",
          choices: [],
          conceptSummary: "이차함수 · 최솟값",
          keywords: extractMathKeywords(
            "이차함수 $f(x)=x^2-2ax+3$의 최솟값이 $k$일 때 풀이 과정을 서술하시오.",
            "",
            [],
            "이차함수"
          ),
          createdAt: "2025-05-01T00:00:00.000Z",
        },
      ],
    },
  ];

  const allLibProblems = libraryDocs.flatMap(d => d.problems);

  const examInputs = [
    {
      id: "q1",
      number: "1",
      points: "4.5점",
      question: "다항식 $P(x)=x^3+ax^2-6x+5$를 $x-1$로 나눈 나머지가 $9$일 때, $P(x)$를 $x+2$로 나눈 나머지는?",
      boxContent: "",
      choices: ["$-1$", "$1$", "$3$", "$5$", "$7$"],
    },
    {
      id: "q2",
      number: "서1",
      points: "8점",
      question: "복소수 $z$에 대하여 $z+\\bar{z}=4$를 만족시키는 조건을 풀이 과정을 포함하여 서술하시오.",
      boxContent: "(가) $|z|^2 = 10$\n(나) 허수부분은 양수이다.",
      choices: [],
    },
  ];

  assert.equal(inferQuestionType(examInputs[0]), "객관식");
  assert.equal(inferQuestionType(examInputs[1]), "서술형");
  assert.equal(parsePointsValue(examInputs[0].points, "객관식"), 4.5);

  const analyzed = examInputs.map((p, idx) => {
    const candidates = findLibraryCandidates(p, allLibProblems, 1, "공통수학1", 3);
    return buildHeuristicProblemAnalysis(p, idx, examInputs.length, candidates, 1, "공통수학1");
  });

  assert.equal(analyzed[0].matchedDocumentId, "doc-olympos");
  assert.ok(analyzed[0].similarityScore >= 60);
  assert.equal(analyzed[0].transformLevel, "twin");

  const report = aggregateExamAnalysisReport({
    title: "2026 대진고 1학기 중간고사 수학 분석",
    schoolName: "대진고",
    grade: "고1",
    subject: "공통수학1",
    examYear: 2026,
    examTerm: "1학기 중간",
    examDurationMinutes: 50,
    academyName: "코스매쓰",
    modelUsed: "heuristic-local",
    libraryDocs,
    problems: analyzed,
  });

  assert.equal(report.summary.totalProblems, 2);
  assert.equal(report.summary.totalPoints, 12.5);
  assert.equal(report.summary.linkedProblemCount, 1);
  assert.ok(report.sourceSlices.some(s => s.documentId === "doc-olympos" && s.twinCount === 1));
  assert.ok(report.unitBreakdown.length >= 1);
  assert.equal(report.schoolTrend.length, 2);
  assert.equal(report.schoolTrend[0].examYear, 2025);
  assert.equal(report.schoolTrend[1].examYear, 2026);
});

test("exam analyzer works cleanly when custom library is completely empty", () => {
  const input = {
    id: "q1",
    number: "1",
    points: "4점",
    question: "이차방정식 $x^2 - 5x + 6 = 0$의 두 근의 합을 구하시오.",
    choices: ["$1$", "$2$", "$3$", "$4$", "$5$"],
  };
  const candidates = findLibraryCandidates(input, [], 1, "공통수학1", 3);
  assert.equal(candidates.length, 0);

  const analyzed = [buildHeuristicProblemAnalysis(input, 0, 1, candidates, 1, "공통수학1")];
  const report = aggregateExamAnalysisReport({
    title: "빈 라이브러리 테스트",
    schoolName: "테스트고",
    grade: "고1",
    subject: "공통수학1",
    examYear: 2026,
    examTerm: "1학기 중간",
    examDurationMinutes: 50,
    academyName: "테스트학원",
    modelUsed: "heuristic-local",
    libraryDocs: [],
    problems: analyzed,
  });

  assert.equal(report.libraryDocCount, 0);
  assert.equal(report.summary.linkedProblemCount, 0);
  assert.equal(report.dna.libraryLinkage, 5);
  assert.equal(report.sourceSlices.length, 1);
  assert.equal(report.sourceSlices[0].documentId, "__unmatched__");
});

test("studio library & exam analysis SQL migration isolates academy tenants with RLS", async () => {
  const db = new PGlite();
  const userA = "10000000-0000-4000-8000-000000000001";
  const userB = "10000000-0000-4000-8000-000000000002";
  const acadA = "20000000-0000-4000-8000-000000000001";
  const acadB = "20000000-0000-4000-8000-000000000002";
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY, email text);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      CREATE TABLE public.cosmath_academies(id uuid PRIMARY KEY, name text);
      CREATE TABLE public.cosmath_academy_members(user_id uuid PRIMARY KEY, academy_id uuid, role text);
      CREATE FUNCTION public.cosmath_current_academy_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT academy_id FROM cosmath_academy_members WHERE user_id=auth.uid() $$;
      INSERT INTO auth.users VALUES ('${userA}','a@test.com'),('${userB}','b@test.com');
      INSERT INTO cosmath_academies VALUES ('${acadA}','A학원'),('${acadB}','B학원');
      INSERT INTO cosmath_academy_members VALUES ('${userA}','${acadA}','owner'),('${userB}','${acadB}','owner');`);

    await db.exec(
      readFileSync(
        new URL("../supabase/migrations/202612070001_studio_library_and_analysis.sql", import.meta.url),
        "utf8"
      )
    );

    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [userA]);
    await db.exec("SET ROLE authenticated");
    await db.exec(
      `INSERT INTO public.cosmath_studio_library_docs(id, title, category, payload) VALUES ('doc-a','A학원 교재','workbook','{"id":"doc-a"}'::jsonb);`
    );
    const rowsA = await db.query("SELECT id FROM public.cosmath_studio_library_docs");
    assert.equal(rowsA.rows.length, 1);

    await db.exec("RESET ROLE");
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [userB]);
    await db.exec("SET ROLE authenticated");
    const rowsB = await db.query("SELECT id FROM public.cosmath_studio_library_docs");
    assert.equal(rowsB.rows.length, 0);
  } finally {
    await db.close();
  }
});
