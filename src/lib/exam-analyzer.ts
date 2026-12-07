import { classifyMathProblemMeta } from "./math-geometry-engine";
import type {
  AnalyzedExamProblem,
  ExamAnalysisNarrative,
  ExamAnalysisReportData,
  ExamAnalysisSummary,
  ExamDnaScores,
  ExamQuestionType,
  LibraryCandidateMatch,
  LibraryCategory,
  LibraryDocument,
  LibraryProblem,
  SchoolTrendPoint,
  SourceMatchSlice,
  TransformLevel,
  UnitBreakdownItem,
} from "../types/exam-analysis";

export interface ExamProblemInput {
  id?: string;
  number: string;
  points?: string;
  question: string;
  boxContent?: string;
  choices?: string[];
  figure?: string;
  hasFigure?: boolean;
  sourcePage?: number;
}

const MATH_CONCEPT_TERMS = [
  "다항식",
  "나머지정리",
  "인수정리",
  "인수분해",
  "복소수",
  "이차방정식",
  "판별식",
  "근과 계수",
  "이차함수",
  "최댓값",
  "최솟값",
  "연립방정식",
  "부등식",
  "절댓값",
  "직선의 방정식",
  "원의 방정식",
  "접선",
  "도형의 이동",
  "대칭이동",
  "평행이동",
  "집합",
  "명제",
  "필요충분조건",
  "산술평균",
  "기하평균",
  "합성함수",
  "역함수",
  "유리함수",
  "무리함수",
  "경우의 수",
  "순열",
  "조합",
  "행렬",
  "지수",
  "로그",
  "지수함수",
  "로그함수",
  "삼각함수",
  "사인법칙",
  "코사인법칙",
  "외접원",
  "내접원",
  "수열",
  "등차수열",
  "등비수열",
  "귀납적",
  "수학적 귀납법",
  "극한",
  "연속",
  "미분계수",
  "도함수",
  "극대",
  "극소",
  "변곡점",
  "삼차함수",
  "사차함수",
  "부정적분",
  "정적분",
  "넓이",
  "속도",
  "가속도",
  "급수",
  "치환적분",
  "부분적분",
  "확률",
  "조건부확률",
  "독립시행",
  "이항분포",
  "정규분포",
  "신뢰구간",
  "포물선",
  "타원",
  "쌍곡선",
  "벡터",
  "내적",
  "공간도형",
  "정사영",
  "삼수선",
  "닮음",
  "합동",
  "피타고라스",
  "삼각비",
  "원주각",
  "중심각",
];

const LATEX_STRUCTURE_TOKENS: Array<{ pattern: RegExp; token: string }> = [
  { pattern: /\\int/g, token: "op:integral" },
  { pattern: /\\lim/g, token: "op:limit" },
  { pattern: /\\sum/g, token: "op:sigma" },
  { pattern: /\\sin|\\cos|\\tan/g, token: "op:trig" },
  { pattern: /\\log|\\ln/g, token: "op:log" },
  { pattern: /\\sqrt/g, token: "op:sqrt" },
  { pattern: /\\(?:d|t)?frac/g, token: "op:frac" },
  { pattern: /f'\(|g'\(|\\frac\{d/g, token: "op:deriv" },
  { pattern: /\^3|\^\{3\}/g, token: "deg:cubic" },
  { pattern: /\^4|\^\{4\}/g, token: "deg:quartic" },
  { pattern: /\^2|\^\{2\}/g, token: "deg:quad" },
  { pattern: /\|[^|]+\|/g, token: "op:abs" },
  { pattern: /\\overline|\\angle|\\triangle|△|∠/g, token: "op:geom" },
  { pattern: /\\vec|\\overrightarrow/g, token: "op:vector" },
  { pattern: /ㄱ\.\s*[\s\S]*ㄴ\./, token: "fmt:gnd" },
  { pattern: /\(가\)[\s\S]*\(나\)/, token: "fmt:gana" },
];

export const SOURCE_SLICE_COLORS = [
  "#4c9aff",
  "#111827",
  "#3eb795",
  "#f9a84d",
  "#6366f1",
  "#ec4899",
  "#0ea5e9",
  "#84cc16",
];

export const UNMATCHED_SLICE_COLOR = "#cbd5e1";

function normalizeMathForMatching(text: string): string {
  return String(text || "")
    .replace(/\$\$?/g, " ")
    .replace(/\\(?:display|text|script)style/g, " ")
    .replace(/\\(?:left|right|,|;|!|quad|qquad)/g, " ")
    .replace(/[+-]?\d+(?:\.\d+)?/g, " N ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function extractMathKeywords(
  question: string,
  boxContent = "",
  choices: string[] = [],
  unit = ""
): string[] {
  const combined = `${unit} ${question} ${boxContent} ${choices.join(" ")}`;
  const found = new Set<string>();

  for (const term of MATH_CONCEPT_TERMS) {
    if (combined.includes(term)) found.add(term);
  }
  for (const rule of LATEX_STRUCTURE_TOKENS) {
    if (rule.pattern.test(combined)) found.add(rule.token);
    rule.pattern.lastIndex = 0;
  }

  // Extract 2+ char Korean content tokens (excluding common filler endings)
  const stopWords = new Set([
    "다음",
    "그림과",
    "같이",
    "대하여",
    "구하시오",
    "값은",
    "옳은",
    "것만을",
    "보기에서",
    "고른",
    "것은",
    "때",
    "단",
    "상수",
    "실수",
    "자연수",
    "정수",
    "모든",
    "만족시키는",
    "만족시킬",
    "조건을",
    "두",
    "세",
    "한",
    "점",
    "값",
  ]);
  const koreanWords = combined.match(/[가-힣]{2,8}/g) || [];
  for (const word of koreanWords) {
    if (!stopWords.has(word)) {
      found.add(word);
    }
  }

  return Array.from(found).slice(0, 32);
}

export function buildConceptSummary(
  question: string,
  boxContent = "",
  unit = "",
  keywords: string[] = []
): string {
  const coreTerms = keywords.filter(k => !k.startsWith("op:") && !k.startsWith("deg:") && !k.startsWith("fmt:")).slice(0, 4);
  const ops = keywords
    .filter(k => k.startsWith("op:") || k.startsWith("fmt:"))
    .map(k =>
      k
        .replace("op:integral", "정적분")
        .replace("op:limit", "극한")
        .replace("op:sigma", "급수/시그마")
        .replace("op:trig", "삼각함수")
        .replace("op:log", "로그")
        .replace("op:deriv", "미분")
        .replace("op:geom", "도형/기하")
        .replace("op:abs", "절댓값")
        .replace("fmt:gnd", "합답형(ㄱㄴㄷ)")
        .replace("fmt:gana", "조건형(가·나)")
    )
    .slice(0, 3);
  const parts = [unit || "수학", ...coreTerms, ...ops].filter(Boolean);
  const unique = Array.from(new Set(parts));
  const lead = unique.join(" · ");
  const snippet = `${question} ${boxContent}`.replace(/\s+/g, " ").trim().slice(0, 65);
  return lead ? `${lead} — ${snippet}` : snippet;
}

export function parsePointsValue(pointsStr?: string, questionType: ExamQuestionType = "객관식"): number {
  const text = String(pointsStr || "").trim();
  const match = text.match(/(\d+(?:\.\d+)?)/);
  if (match) {
    const val = Number(match[1]);
    if (Number.isFinite(val) && val > 0 && val <= 30) return Math.round(val * 10) / 10;
  }
  if (questionType === "서술형") return 6;
  if (questionType === "단답형") return 5;
  return 4;
}

export function inferQuestionType(problem: ExamProblemInput): ExamQuestionType {
  const numText = String(problem.number || "");
  const qText = `${problem.question || ""} ${problem.boxContent || ""}`;
  const validChoices = (problem.choices || []).filter(c => String(c || "").trim().length > 0);
  if (/서술|논술|서\d+/.test(numText)) return "서술형";
  if (/풀이\s*과정을?\s*(?:자세히\s*)?(?:쓰시오|서술|적으시오)|서술하시오|증명하시오|과정을\s*포함하여/.test(qText)) {
    return "서술형";
  }
  if (validChoices.length >= 2) return "객관식";
  if (/구하시오|구하여라|값은\??/.test(qText)) return "단답형";
  return validChoices.length > 0 ? "객관식" : "단답형";
}

function buildCharTrigrams(str: string): Set<string> {
  const clean = str.replace(/\s+/g, "");
  const grams = new Set<string>();
  if (clean.length < 3) {
    if (clean) grams.add(clean);
    return grams;
  }
  for (let i = 0; i <= clean.length - 3; i++) {
    grams.add(clean.slice(i, i + 3));
  }
  return grams;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const v of a) {
    if (b.has(v)) inter++;
  }
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

export function computeProblemSimilarity(
  examProblem: ExamProblemInput,
  examUnit: string,
  examKeywords: string[],
  libraryProblem: LibraryProblem
): number {
  const examKwSet = new Set(examKeywords);
  const libKwSet = new Set(
    libraryProblem.keywords?.length
      ? libraryProblem.keywords
      : extractMathKeywords(
          libraryProblem.question,
          libraryProblem.boxContent,
          libraryProblem.choices,
          libraryProblem.unit
        )
  );

  // Separate structural math operators from general keywords
  const examStruct = new Set(Array.from(examKwSet).filter(k => k.includes(":")));
  const libStruct = new Set(Array.from(libKwSet).filter(k => k.includes(":")));
  const examTerms = new Set(Array.from(examKwSet).filter(k => !k.includes(":")));
  const libTerms = new Set(Array.from(libKwSet).filter(k => !k.includes(":")));

  const normExam = normalizeMathForMatching(`${examProblem.question} ${examProblem.boxContent || ""}`);
  const normLib = normalizeMathForMatching(`${libraryProblem.question} ${libraryProblem.boxContent || ""}`);

  if (normExam && normExam === normLib) return 99;

  const trigramSim = jaccardSimilarity(buildCharTrigrams(normExam), buildCharTrigrams(normLib));
  const termSim = jaccardSimilarity(examTerms, libTerms);
  const structSim = examStruct.size > 0 && libStruct.size > 0 ? jaccardSimilarity(examStruct, libStruct) : termSim * 0.5;

  const sameUnitBonus =
    examUnit && libraryProblem.unit && (examUnit === libraryProblem.unit || examUnit.includes(libraryProblem.unit) || libraryProblem.unit.includes(examUnit))
      ? 0.12
      : 0;

  const weighted = trigramSim * 0.44 + termSim * 0.34 + structSim * 0.14 + sameUnitBonus;
  return Math.max(0, Math.min(99, Math.round(weighted * 100)));
}

export function findLibraryCandidates(
  examProblem: ExamProblemInput,
  libraryProblems: LibraryProblem[],
  gradeNum = 1,
  subjectHint = "",
  topK = 3
): LibraryCandidateMatch[] {
  if (!libraryProblems.length) return [];
  const safeGrade = (gradeNum === 2 ? 2 : gradeNum === 3 ? 3 : 1) as 1 | 2 | 3;
  const meta = classifyMathProblemMeta(
    examProblem.question,
    examProblem.boxContent || "",
    examProblem.choices || [],
    safeGrade,
    subjectHint
  );
  const examKeywords = extractMathKeywords(
    examProblem.question,
    examProblem.boxContent || "",
    examProblem.choices || [],
    meta.unit
  );

  const scored: LibraryCandidateMatch[] = [];
  for (const libProb of libraryProblems) {
    const score = computeProblemSimilarity(examProblem, meta.unit, examKeywords, libProb);
    if (score >= 16) {
      scored.push({
        problemId: libProb.id,
        documentId: libProb.documentId,
        documentTitle: libProb.documentTitle,
        category: libProb.category,
        problemNumber: libProb.number,
        sourcePage: libProb.sourcePage,
        unit: libProb.unit,
        question: libProb.question,
        boxContent: libProb.boxContent,
        figure: libProb.figure,
        conceptSummary: libProb.conceptSummary,
        preScore: score,
      });
    }
  }

  scored.sort((a, b) => b.preScore - a.preScore);
  return scored.slice(0, topK);
}

export function difficultyToTier(diff: number): "하" | "중" | "상" {
  if (diff <= 2) return "하";
  if (diff === 3) return "중";
  return "상";
}

export function buildHeuristicProblemAnalysis(
  problem: ExamProblemInput,
  index: number,
  totalCount: number,
  candidates: LibraryCandidateMatch[],
  gradeNum = 1,
  subjectHint = ""
): AnalyzedExamProblem {
  const questionType = inferQuestionType(problem);
  const points = parsePointsValue(problem.points, questionType);
  const safeGrade = (gradeNum === 2 ? 2 : gradeNum === 3 ? 3 : 1) as 1 | 2 | 3;
  const meta = classifyMathProblemMeta(
    problem.question,
    problem.boxContent || "",
    problem.choices || [],
    safeGrade,
    subjectHint
  );
  const hasFigure = Boolean(problem.figure || problem.hasFigure || /그림|그래프|오른쪽\s*그림|좌표평면/.test(problem.question));
  const hasBoxConditions = Boolean((problem.boxContent || "").trim().length > 0 || /\(가\)|\(나\)|ㄱ\./.test(problem.question));

  // Position-aware difficulty estimation (later objective / descriptive problems skew harder)
  const relPos = totalCount > 1 ? index / (totalCount - 1) : 0.5;
  let diffScore =
    meta.difficulty === "킬러" ? 5 : meta.difficulty === "상" ? 4 : meta.difficulty === "중" ? 3 : 2;
  if (hasBoxConditions && diffScore < 4) diffScore += 1;
  if (questionType === "서술형" && relPos > 0.7 && diffScore < 5) diffScore = Math.min(5, diffScore + 1);
  if (relPos < 0.25 && !hasBoxConditions && diffScore > 2) diffScore = 2;
  const difficulty = Math.max(1, Math.min(5, Math.round(diffScore))) as 1 | 2 | 3 | 4 | 5;

  const estimatedMinutes =
    difficulty === 5 ? 5.5 : difficulty === 4 ? 3.8 : difficulty === 3 ? 2.5 : difficulty === 2 ? 1.6 : 1.0;

  const topCandidate = candidates[0];
  let transformLevel: TransformLevel = "none";
  let matched: LibraryCandidateMatch | null = null;
  let transformNote = "라이브러리 내 유사 문항 없음 (자체 출제 또는 미등록 자료)";

  if (topCandidate) {
    if (topCandidate.preScore >= 64) {
      transformLevel = "twin";
      matched = topCandidate;
      transformNote = `${topCandidate.documentTitle} ${topCandidate.problemNumber}번과 수식·조건 구조가 매우 유사한 쌍둥이/숫자 변형 문항입니다.`;
    } else if (topCandidate.preScore >= 42) {
      transformLevel = "modified";
      matched = topCandidate;
      transformNote = `${topCandidate.documentTitle} ${topCandidate.problemNumber}번의 핵심 조건을 일부 변경하거나 확장한 변형 문항입니다.`;
    } else if (topCandidate.preScore >= 28) {
      transformLevel = "applied";
      matched = topCandidate;
      transformNote = `${topCandidate.documentTitle} ${topCandidate.problemNumber}번과 동일한 풀이 아이디어를 응용한 유형입니다.`;
    }
  }

  const keywords = extractMathKeywords(problem.question, problem.boxContent || "", problem.choices || [], meta.unit);
  const conceptLabels = keywords.filter(k => !k.includes(":")).slice(0, 3);

  return {
    id: problem.id || `exam-p-${index + 1}`,
    number: problem.number?.trim() || String(index + 1),
    questionType,
    points,
    pointsLabel: problem.points?.trim() || `${points}점`,
    question: problem.question,
    boxContent: problem.boxContent || "",
    choices: problem.choices || [],
    figure: problem.figure,
    hasFigure,
    hasBoxConditions,
    unit: meta.unit || subjectHint || "공통 단원",
    subUnit: conceptLabels[0] || meta.unit || "핵심 개념",
    difficulty,
    difficultyTier: difficultyToTier(difficulty),
    estimatedMinutes: Math.round(estimatedMinutes * 10) / 10,
    coreConcept: conceptLabels.length > 0 ? conceptLabels.join(" · ") : meta.unit,
    solvingStrategy: hasBoxConditions
      ? "제시된 조건을 단계별로 식 변환한 뒤 반례·경계값을 점검하는 추론형 접근이 필요합니다."
      : hasFigure
        ? "도형·그래프의 대칭성과 좌표 관계를 먼저 식으로 옮긴 뒤 계산하는 전략이 효율적입니다."
        : "핵심 개념 공식을 정확히 적용하고 부호·범위 조건을 확인하며 빠르게 처리해야 합니다.",
    trapPoint:
      questionType === "서술형"
        ? "최종 답만 적지 말고 정의역·경계 조건 및 중간 식 전개 과정을 누락 없이 기재해야 감점을 피합니다."
        : hasBoxConditions
          ? "보기 조건의 등호 포함 여부와 예외 케이스(특수값) 누락에 주의해야 합니다."
          : "계산 과정의 부호 실수 및 조건 단서(자연수·양수 범위) 확인이 중요합니다.",
    matchedDocumentId: matched?.documentId ?? null,
    matchedDocumentTitle: matched?.documentTitle ?? null,
    matchedCategory: matched?.category ?? null,
    matchedProblemId: matched?.problemId ?? null,
    matchedProblemNumber: matched?.problemNumber ?? null,
    matchedProblemQuestion: matched?.question,
    matchedProblemBoxContent: matched?.boxContent,
    matchedProblemFigure: matched?.figure,
    matchedSourcePage: matched?.sourcePage,
    similarityScore: matched ? matched.preScore : 0,
    transformLevel,
    transformNote,
  };
}

function clampScore(v: number): number {
  return Math.max(5, Math.min(100, Math.round(v)));
}

export function aggregateExamAnalysisReport(params: {
  id?: string;
  title: string;
  schoolName: string;
  grade: string;
  subject: string;
  examYear: number;
  examTerm: string;
  examDurationMinutes: number;
  academyName: string;
  modelUsed: string;
  libraryDocs: LibraryDocument[];
  problems: AnalyzedExamProblem[];
  aiDna?: Partial<ExamDnaScores> | null;
  aiNarrative?: Partial<ExamAnalysisNarrative> | null;
  previousAnalyses?: ExamAnalysisReportData[];
}): ExamAnalysisReportData {
  const problems = params.problems;
  const totalProblems = problems.length;
  const totalPointsRaw = problems.reduce((acc, p) => acc + (Number(p.points) || 0), 0);
  const totalPoints = Math.round(totalPointsRaw * 10) / 10;

  let objectiveCount = 0;
  let shortAnswerCount = 0;
  let descriptiveCount = 0;
  let objectivePoints = 0;
  let shortAnswerPoints = 0;
  let descriptivePoints = 0;
  let linkedProblemCount = 0;
  let linkedPoints = 0;
  let hardProblemCount = 0;
  let hardPoints = 0;
  let diffSum = 0;
  let estimatedTotalMinutes = 0;
  let figureCount = 0;
  let boxCount = 0;

  const sourceMap = new Map<
    string,
    {
      documentId: string;
      documentTitle: string;
      category: LibraryCategory | "unmatched";
      problemCount: number;
      pointsSum: number;
      twinCount: number;
      modifiedCount: number;
      appliedCount: number;
    }
  >();

  const unitMap = new Map<
    string,
    {
      unit: string;
      problemCount: number;
      pointsSum: number;
      easyCount: number;
      mediumCount: number;
      hardCount: number;
      easyPoints: number;
      mediumPoints: number;
      hardPoints: number;
      diffSum: number;
    }
  >();

  for (const p of problems) {
    const pts = Number(p.points) || 0;
    if (p.questionType === "객관식") {
      objectiveCount++;
      objectivePoints += pts;
    } else if (p.questionType === "서술형") {
      descriptiveCount++;
      descriptivePoints += pts;
    } else {
      shortAnswerCount++;
      shortAnswerPoints += pts;
    }

    diffSum += p.difficulty;
    estimatedTotalMinutes += Number(p.estimatedMinutes) || 2;
    if (p.hasFigure) figureCount++;
    if (p.hasBoxConditions) boxCount++;

    if (p.difficulty >= 4) {
      hardProblemCount++;
      hardPoints += pts;
    }

    const isLinked = Boolean(p.matchedDocumentId && p.transformLevel !== "none");
    if (isLinked) {
      linkedProblemCount++;
      linkedPoints += pts;
    }

    const srcKey = isLinked && p.matchedDocumentId ? p.matchedDocumentId : "__unmatched__";
    const srcEntry = sourceMap.get(srcKey) || {
      documentId: srcKey,
      documentTitle: isLinked && p.matchedDocumentTitle ? p.matchedDocumentTitle : "미매칭(자체·신유형)",
      category: (isLinked && p.matchedCategory ? p.matchedCategory : "unmatched") as LibraryCategory | "unmatched",
      problemCount: 0,
      pointsSum: 0,
      twinCount: 0,
      modifiedCount: 0,
      appliedCount: 0,
    };
    srcEntry.problemCount++;
    srcEntry.pointsSum += pts;
    if (p.transformLevel === "twin") srcEntry.twinCount++;
    else if (p.transformLevel === "modified") srcEntry.modifiedCount++;
    else if (p.transformLevel === "applied") srcEntry.appliedCount++;
    sourceMap.set(srcKey, srcEntry);

    const unitKey = (p.unit || "기타 단원").trim();
    const uEntry = unitMap.get(unitKey) || {
      unit: unitKey,
      problemCount: 0,
      pointsSum: 0,
      easyCount: 0,
      mediumCount: 0,
      hardCount: 0,
      easyPoints: 0,
      mediumPoints: 0,
      hardPoints: 0,
      diffSum: 0,
    };
    uEntry.problemCount++;
    uEntry.pointsSum += pts;
    uEntry.diffSum += p.difficulty;
    if (p.difficulty <= 2) {
      uEntry.easyCount++;
      uEntry.easyPoints += pts;
    } else if (p.difficulty === 3) {
      uEntry.mediumCount++;
      uEntry.mediumPoints += pts;
    } else {
      uEntry.hardCount++;
      uEntry.hardPoints += pts;
    }
    unitMap.set(unitKey, uEntry);
  }

  const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

  const rawSlices = Array.from(sourceMap.values()).sort((a, b) => {
    if (a.documentId === "__unmatched__") return 1;
    if (b.documentId === "__unmatched__") return -1;
    return b.pointsSum - a.pointsSum;
  });

  let colorIdx = 0;
  const sourceSlices: SourceMatchSlice[] = rawSlices.map(s => ({
    documentId: s.documentId,
    documentTitle: s.documentTitle,
    category: s.category,
    problemCount: s.problemCount,
    problemPct: pct(s.problemCount, totalProblems),
    pointsSum: Math.round(s.pointsSum * 10) / 10,
    pointsPct: pct(s.pointsSum, totalPoints),
    color: s.documentId === "__unmatched__" ? UNMATCHED_SLICE_COLOR : SOURCE_SLICE_COLORS[colorIdx++ % SOURCE_SLICE_COLORS.length],
    twinCount: s.twinCount,
    modifiedCount: s.modifiedCount,
    appliedCount: s.appliedCount,
  }));

  const unitBreakdown: UnitBreakdownItem[] = Array.from(unitMap.values())
    .map(u => ({
      unit: u.unit,
      problemCount: u.problemCount,
      pointsSum: Math.round(u.pointsSum * 10) / 10,
      pointsPct: pct(u.pointsSum, totalPoints),
      easyCount: u.easyCount,
      mediumCount: u.mediumCount,
      hardCount: u.hardCount,
      easyPoints: Math.round(u.easyPoints * 10) / 10,
      mediumPoints: Math.round(u.mediumPoints * 10) / 10,
      hardPoints: Math.round(u.hardPoints * 10) / 10,
      avgDifficulty: Math.round((u.diffSum / Math.max(1, u.problemCount)) * 10) / 10,
    }))
    .sort((a, b) => b.pointsSum - a.pointsSum);

  const avgDifficulty = totalProblems > 0 ? Math.round((diffSum / totalProblems) * 100) / 100 : 0;
  const examDurationMinutes = Math.max(20, params.examDurationMinutes || 50);
  const roundedEstMinutes = Math.round(estimatedTotalMinutes * 10) / 10;

  const killerNumbers = problems
    .filter(p => p.difficulty >= 5 || (p.difficulty >= 4 && p.points >= 5))
    .slice(0, 6)
    .map(p => `${p.number}번`);
  const fallbackKillers =
    killerNumbers.length > 0
      ? killerNumbers
      : [...problems]
          .sort((a, b) => b.difficulty * 10 + b.points - (a.difficulty * 10 + a.points))
          .slice(0, 3)
          .map(p => `${p.number}번`);

  const topLinkedSlice = sourceSlices.find(s => s.documentId !== "__unmatched__") || null;

  const summary: ExamAnalysisSummary = {
    totalProblems,
    totalPoints,
    objectiveCount,
    shortAnswerCount,
    descriptiveCount,
    objectivePoints: Math.round(objectivePoints * 10) / 10,
    shortAnswerPoints: Math.round(shortAnswerPoints * 10) / 10,
    descriptivePoints: Math.round(descriptivePoints * 10) / 10,
    descriptivePointsPct: pct(descriptivePoints, totalPoints),
    avgDifficulty,
    estimatedTotalMinutes: roundedEstMinutes,
    examDurationMinutes,
    linkedProblemCount,
    linkedProblemPct: pct(linkedProblemCount, totalProblems),
    linkedPoints: Math.round(linkedPoints * 10) / 10,
    linkedPointsPct: pct(linkedPoints, totalPoints),
    hardProblemCount,
    hardPoints: Math.round(hardPoints * 10) / 10,
    hardPointsPct: pct(hardPoints, totalPoints),
    killerNumbers: fallbackKillers,
    topMatchedSourceTitle: topLinkedSlice?.documentTitle ?? null,
    topMatchedSourcePct: topLinkedSlice?.pointsPct ?? 0,
  };

  // Compute objective DNA baseline & blend with AI DNA when provided
  const baseDna: ExamDnaScores = {
    calculation: clampScore(45 + avgDifficulty * 9 + (shortAnswerCount + descriptiveCount) * 2),
    reasoning: clampScore(25 + avgDifficulty * 12 + (hardProblemCount / Math.max(1, totalProblems)) * 30),
    visualGeometry: clampScore(18 + (figureCount / Math.max(1, totalProblems)) * 95),
    conditionComplexity: clampScore(20 + (boxCount / Math.max(1, totalProblems)) * 95),
    timePressure: clampScore((roundedEstMinutes / examDurationMinutes) * 82),
    libraryLinkage: clampScore(summary.linkedPointsPct),
  };

  const dna: ExamDnaScores = {
    calculation: clampScore(params.aiDna?.calculation ?? baseDna.calculation),
    reasoning: clampScore(params.aiDna?.reasoning ?? baseDna.reasoning),
    visualGeometry: clampScore(params.aiDna?.visualGeometry ?? baseDna.visualGeometry),
    conditionComplexity: clampScore(params.aiDna?.conditionComplexity ?? baseDna.conditionComplexity),
    timePressure: clampScore(params.aiDna?.timePressure ?? baseDna.timePressure),
    libraryLinkage: baseDna.libraryLinkage, // Always exact from actual library linkage
  };

  // Build Same-School Trend Line from previous saved analyses + library school_exam docs
  const normalizedSchool = params.schoolName.trim().toLowerCase();
  const trendMap = new Map<string, SchoolTrendPoint>();
  let previousSchoolDna: ExamDnaScores | null = null;
  let previousSchoolLabel: string | null = null;

  if (normalizedSchool) {
    const prevSaved = (params.previousAnalyses || [])
      .filter(a => a.id !== params.id && a.schoolName.trim().toLowerCase() === normalizedSchool)
      .sort((a, b) => a.examYear - b.examYear || a.createdAt.localeCompare(b.createdAt));

    for (const prev of prevSaved) {
      const label = `${prev.examYear} ${prev.examTerm || "기출"}`.trim();
      trendMap.set(`${prev.examYear}-${prev.examTerm}-${prev.id}`, {
        id: prev.id,
        label,
        examYear: prev.examYear,
        examTerm: prev.examTerm,
        avgDifficulty: prev.summary.avgDifficulty,
        descriptivePointsPct: prev.summary.descriptivePointsPct,
        libraryLinkagePct: prev.summary.linkedPointsPct,
        hardPointsPct: prev.summary.hardPointsPct,
        totalPoints: prev.summary.totalPoints,
        problemCount: prev.summary.totalProblems,
      });
      previousSchoolDna = prev.dna;
      previousSchoolLabel = label;
    }

    // Also include library school_exam docs from the same school if not already represented
    for (const doc of params.libraryDocs) {
      if (doc.category !== "school_exam" || !doc.schoolName) continue;
      if (doc.schoolName.trim().toLowerCase() !== normalizedSchool) continue;
      if (!doc.problems.length) continue;
      const docYear = doc.examYear || new Date(doc.createdAt).getFullYear();
      const docTerm = doc.examTerm || doc.title;
      const alreadyHasYearTerm = Array.from(trendMap.values()).some(
        pt => pt.examYear === docYear && pt.examTerm === docTerm
      );
      if (alreadyHasYearTerm || (docYear === params.examYear && docTerm === params.examTerm)) continue;

      const dPts = doc.problems.reduce((s, p) => s + parsePointsValue(p.points, inferQuestionType(p)), 0);
      const descPts = doc.problems
        .filter(p => inferQuestionType(p) === "서술형")
        .reduce((s, p) => s + parsePointsValue(p.points, "서술형"), 0);
      const hardPts = doc.problems
        .filter(p => p.difficulty >= 4)
        .reduce((s, p) => s + parsePointsValue(p.points, inferQuestionType(p)), 0);
      const avgDiff =
        Math.round((doc.problems.reduce((s, p) => s + p.difficulty, 0) / doc.problems.length) * 100) / 100;

      trendMap.set(`lib-${doc.id}`, {
        id: doc.id,
        label: `${docYear} ${docTerm}`.trim(),
        examYear: docYear,
        examTerm: docTerm,
        avgDifficulty: avgDiff,
        descriptivePointsPct: pct(descPts, dPts),
        libraryLinkagePct: 0,
        hardPointsPct: pct(hardPts, dPts),
        totalPoints: Math.round(dPts * 10) / 10,
        problemCount: doc.problems.length,
      });
    }
  }

  const currentLabel = `${params.examYear} ${params.examTerm || "이번 시험"}`.trim();
  const currentId = params.id || `analysis-${Date.now()}`;
  trendMap.set(`current-${currentId}`, {
    id: currentId,
    label: currentLabel,
    examYear: params.examYear,
    examTerm: params.examTerm,
    avgDifficulty: summary.avgDifficulty,
    descriptivePointsPct: summary.descriptivePointsPct,
    libraryLinkagePct: summary.linkedPointsPct,
    hardPointsPct: summary.hardPointsPct,
    totalPoints: summary.totalPoints,
    problemCount: summary.totalProblems,
    isCurrent: true,
  });

  const schoolTrend = Array.from(trendMap.values()).sort(
    (a, b) => a.examYear - b.examYear || (a.isCurrent ? 1 : b.isCurrent ? -1 : a.label.localeCompare(b.label))
  );

  const libraryProblemCount = params.libraryDocs.reduce((sum, d) => sum + d.problems.length, 0);
  const topUnit = unitBreakdown[0];
  const defaultHeadline =
    summary.linkedPointsPct >= 40 && summary.topMatchedSourceTitle
      ? `${summary.topMatchedSourceTitle} 중심 연계(${summary.linkedPointsPct}%) · ${topUnit?.unit || params.subject} 집중 변별 시험`
      : `평균 난이도 ${summary.avgDifficulty}/5.0 · ${topUnit?.unit || params.subject} 고배점 변별 중심 시험`;

  const defaultOverall =
    libraryProblemCount > 0
      ? `총 ${summary.totalProblems}문항(${summary.totalPoints}점) 중 학원 라이브러리 등록 자료와 배점 기준 ${summary.linkedPointsPct}%(${summary.linkedProblemCount}문항)가 연계되었습니다. 특히 ${summary.killerNumbers.join(", ")} 문항이 상위권 등급을 가르는 핵심 변별 구간으로 분석됩니다.`
      : `총 ${summary.totalProblems}문항(${summary.totalPoints}점), 객관식 ${summary.objectiveCount}문항·서술/단답 ${summary.shortAnswerCount + summary.descriptiveCount}문항 구성입니다. 라이브러리에 학교 부교재나 기출 PDF를 추가하면 교재별 연계율과 변형 패턴까지 자동으로 대조됩니다.`;

  const defaultStyleProfile =
    summary.descriptivePointsPct >= 25
      ? `서술형 배점 비중이 ${summary.descriptivePointsPct}%로 높아 식 전개 완성도와 조건 명시가 점수에 직결되는 출제 성향입니다.`
      : `객관식·단답형 중심 구성으로 중반부 계산 속도와 ${topUnit?.unit || "핵심 단원"} 개념 응용력이 체감 난이도를 좌우합니다.`;

  const defaultTimeStrategy = `예상 총 풀이 시간은 약 ${summary.estimatedTotalMinutes}분(기준 ${summary.examDurationMinutes}분)입니다. 앞부분 기본 문항을 20분 이내에 처리하고 변별 문항(${summary.killerNumbers.slice(0, 3).join(", ")})에 최소 15분 이상 확보하는 전략이 필요합니다.`;

  const narrative: ExamAnalysisNarrative = {
    headline: params.aiNarrative?.headline?.trim() || defaultHeadline,
    overallReview: params.aiNarrative?.overallReview?.trim() || defaultOverall,
    styleProfile: params.aiNarrative?.styleProfile?.trim() || defaultStyleProfile,
    timeStrategy: params.aiNarrative?.timeStrategy?.trim() || defaultTimeStrategy,
    grade1Strategy:
      params.aiNarrative?.grade1Strategy?.trim() ||
      `변별 핵심 문항(${summary.killerNumbers.slice(0, 3).join(", ")})의 조건 변형 패턴과 서술형 감점 방지 루틴을 집중 훈련해야 1등급 안정권 확보가 가능합니다.`,
    grade23Strategy:
      params.aiNarrative?.grade23Strategy?.trim() ||
      `${topUnit?.unit || "최다 출제 단원"}의 중·중상 문항 실수를 제로화하고, 라이브러리 연계율이 높은 자료를 최소 2회독하여 중반부 풀이 시간을 단축해야 합니다.`,
    nextExamActionPlan:
      Array.isArray(params.aiNarrative?.nextExamActionPlan) && params.aiNarrative!.nextExamActionPlan!.length > 0
        ? params.aiNarrative!.nextExamActionPlan!
        : [
            summary.topMatchedSourceTitle
              ? `최다 연계 자료(${summary.topMatchedSourceTitle})의 오답·유사 변형 집중 반복`
              : "학교 부교재·프린트를 라이브러리에 등록해 기출 변형 패턴 누적 추적",
            `최고 배점 단원(${topUnit?.unit || params.subject}, ${topUnit?.pointsPct || 0}%) 심화 유형 클리닉 구성`,
            `기준 시간(${summary.examDurationMinutes}분) 실전 타임어택 모의 훈련으로 후반부 시간 병목 해소`,
          ],
  };

  return {
    id: currentId,
    title: params.title.trim() || `${params.schoolName || "학교"} ${params.subject} 시험지 분석 리포트`,
    schoolName: params.schoolName.trim(),
    grade: params.grade || "고1",
    subject: params.subject || "공통수학",
    examYear: params.examYear || new Date().getFullYear(),
    examTerm: params.examTerm || "1학기 중간",
    examDurationMinutes,
    academyName: params.academyName || "유니데스크 수학연구소",
    modelUsed: params.modelUsed,
    libraryDocCount: params.libraryDocs.length,
    libraryProblemCount,
    summary,
    dna,
    previousSchoolDna,
    previousSchoolLabel,
    sourceSlices,
    unitBreakdown,
    problems,
    schoolTrend,
    narrative,
    createdAt: new Date().toISOString(),
  };
}
