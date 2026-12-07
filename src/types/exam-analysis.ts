import type { MathGeoSpec } from "../lib/math-geometry-engine";

export type LibraryCategory =
  | "textbook"
  | "workbook"
  | "school_exam"
  | "printout"
  | "mock_exam"
  | "other";

export const LIBRARY_CATEGORY_LABELS: Record<LibraryCategory, string> = {
  textbook: "교과서·개념서",
  workbook: "시중 문제집",
  school_exam: "학교 기출",
  printout: "학교 부교재·프린트",
  mock_exam: "모의고사·학평",
  other: "기타 자료",
};

export interface LibrarySourceOrigin {
  id: string;
  tokenId?: string;
  documentId?: string;
  examTitle: string;
  sourceLabel: string;
  category?: LibraryCategory;
  year?: number;
  month?: number;
  grade: number;
  subject: string;
  number: string;
  points: string;
  difficulty: "하" | "중" | "상" | "킬러";
  intent?: string;
  unit: string;
  question: string;
  boxContent?: string;
  choices?: string[];
  answer?: string;
  solution?: string;
  figure?: string;
  geoSpec?: MathGeoSpec;
  sourcePage?: number;
}

export interface LibraryProblem {
  id: string;
  documentId: string;
  documentTitle: string;
  category: LibraryCategory;
  number: string;
  points?: string;
  grade: string;
  subject: string;
  unit: string;
  subUnit?: string;
  difficulty: 1 | 2 | 3 | 4 | 5;
  question: string;
  boxContent: string;
  choices: string[];
  tables?: Array<{ caption: string; rows: string[][] }>;
  figure?: string;
  answer?: string;
  solution?: string;
  conceptSummary: string;
  keywords: string[];
  sourcePage?: number;
  createdAt: string;
}

export interface LibraryDocument {
  id: string;
  title: string;
  category: LibraryCategory;
  schoolName?: string;
  examYear?: number;
  examTerm?: string;
  grade: string;
  subject: string;
  fileName: string;
  fileType: "pdf" | "image" | "json" | "manual";
  pageCount: number;
  problemCount: number;
  problems: LibraryProblem[];
  memo?: string;
  createdAt: string;
  updatedAt: string;
}

export type TransformLevel = "twin" | "modified" | "applied" | "none";

export const TRANSFORM_LEVEL_LABELS: Record<TransformLevel, string> = {
  twin: "쌍둥이·숫자 변형",
  modified: "조건·표현 변형",
  applied: "아이디어 응용",
  none: "자체·신유형",
};

export type ExamQuestionType = "객관식" | "단답형" | "서술형";

export interface LibraryCandidateMatch {
  problemId: string;
  documentId: string;
  documentTitle: string;
  category: LibraryCategory;
  problemNumber: string;
  sourcePage?: number;
  unit: string;
  question: string;
  boxContent?: string;
  figure?: string;
  conceptSummary: string;
  preScore: number; // 0-100 deterministic similarity
}

export interface AnalyzedExamProblem {
  id: string;
  number: string;
  questionType: ExamQuestionType;
  points: number;
  pointsLabel: string;
  question: string;
  boxContent: string;
  choices: string[];
  figure?: string;
  hasFigure: boolean;
  hasBoxConditions: boolean;
  unit: string;
  subUnit: string;
  difficulty: 1 | 2 | 3 | 4 | 5;
  difficultyTier: "하" | "중" | "상";
  estimatedMinutes: number;
  coreConcept: string;
  solvingStrategy: string;
  trapPoint: string;
  matchedDocumentId: string | null;
  matchedDocumentTitle: string | null;
  matchedCategory: LibraryCategory | null;
  matchedProblemId: string | null;
  matchedProblemNumber: string | null;
  matchedProblemQuestion?: string;
  matchedProblemBoxContent?: string;
  matchedProblemFigure?: string;
  matchedSourcePage?: number;
  similarityScore: number; // 0-100
  transformLevel: TransformLevel;
  transformNote: string;
}

export interface ExamDnaScores {
  calculation: number; // 계산량 (0-100)
  reasoning: number; // 사고력/추론 (0-100)
  visualGeometry: number; // 도형·그래프 비중 (0-100)
  conditionComplexity: number; // 보기/조건 복합도 (0-100)
  timePressure: number; // 시간 압박도 (0-100)
  libraryLinkage: number; // 라이브러리 연계도 (0-100)
}

export interface SourceMatchSlice {
  documentId: string; // "__unmatched__" for unmatched
  documentTitle: string;
  category: LibraryCategory | "unmatched";
  problemCount: number;
  problemPct: number;
  pointsSum: number;
  pointsPct: number;
  color: string;
  twinCount: number;
  modifiedCount: number;
  appliedCount: number;
}

export interface UnitBreakdownItem {
  unit: string;
  problemCount: number;
  pointsSum: number;
  pointsPct: number;
  easyCount: number;
  mediumCount: number;
  hardCount: number;
  easyPoints: number;
  mediumPoints: number;
  hardPoints: number;
  avgDifficulty: number;
}

export interface SchoolTrendPoint {
  id: string;
  label: string; // e.g. "2024 1학기 중간"
  examYear: number;
  examTerm: string;
  avgDifficulty: number;
  descriptivePointsPct: number;
  libraryLinkagePct: number;
  hardPointsPct: number;
  totalPoints: number;
  problemCount: number;
  isCurrent?: boolean;
}

export type AnalysisReportTheme = "editorial-blue" | "modern-mint";

export interface ExamAnalysisSummary {
  totalProblems: number;
  totalPoints: number;
  objectiveCount: number;
  shortAnswerCount: number;
  descriptiveCount: number;
  objectivePoints: number;
  shortAnswerPoints: number;
  descriptivePoints: number;
  descriptivePointsPct: number;
  avgDifficulty: number;
  estimatedTotalMinutes: number;
  examDurationMinutes: number;
  linkedProblemCount: number;
  linkedProblemPct: number;
  linkedPoints: number;
  linkedPointsPct: number;
  hardProblemCount: number;
  hardPoints: number;
  hardPointsPct: number;
  killerNumbers: string[];
  topMatchedSourceTitle: string | null;
  topMatchedSourcePct: number;
}

export interface ExamAnalysisNarrative {
  headline: string;
  overallReview: string;
  styleProfile: string;
  timeStrategy: string;
  grade1Strategy: string;
  grade23Strategy: string;
  nextExamActionPlan: string[];
}

export interface ExamAnalysisReportData {
  id: string;
  title: string;
  schoolName: string;
  grade: string;
  subject: string;
  examYear: number;
  examTerm: string;
  examDurationMinutes: number;
  academyName: string;
  modelUsed: string;
  libraryDocCount: number;
  libraryProblemCount: number;
  summary: ExamAnalysisSummary;
  dna: ExamDnaScores;
  previousSchoolDna?: ExamDnaScores | null;
  previousSchoolLabel?: string | null;
  sourceSlices: SourceMatchSlice[];
  unitBreakdown: UnitBreakdownItem[];
  problems: AnalyzedExamProblem[];
  schoolTrend: SchoolTrendPoint[];
  narrative: ExamAnalysisNarrative;
  createdAt: string;
}
