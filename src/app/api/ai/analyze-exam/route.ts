import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { EXAM_ANALYSIS_MODELS } from "../../../../lib/typing-model";
import {
  buildHeuristicProblemAnalysis,
  difficultyToTier,
  inferQuestionType,
  parsePointsValue,
  type ExamProblemInput,
} from "../../../../lib/exam-analyzer";
import type {
  AnalyzedExamProblem,
  ExamAnalysisNarrative,
  ExamDnaScores,
  ExamQuestionType,
  LibraryCandidateMatch,
  TransformLevel,
} from "../../../../types/exam-analysis";

export const maxDuration = 60;

interface AnalyzeProblemPayload extends ExamProblemInput {
  candidates?: LibraryCandidateMatch[];
}

interface AnalyzeExamRequestBody {
  title?: string;
  schoolName?: string;
  grade?: string;
  subject?: string;
  examYear?: number;
  examTerm?: string;
  examDurationMinutes?: number;
  librarySummary?: Array<{ id: string; title: string; category: string; problemCount: number }>;
  problems: AnalyzeProblemPayload[];
}

function sanitizeQuestionType(value: unknown, fallback: ExamQuestionType): ExamQuestionType {
  if (value === "객관식" || value === "단답형" || value === "서술형") return value;
  return fallback;
}

function sanitizeTransformLevel(value: unknown, fallback: TransformLevel): TransformLevel {
  if (value === "twin" || value === "modified" || value === "applied" || value === "none") return value;
  return fallback;
}

function clampDifficulty(value: unknown, fallback: 1 | 2 | 3 | 4 | 5): 1 | 2 | 3 | 4 | 5 {
  const n = Number(value);
  if (Number.isFinite(n) && n >= 1 && n <= 5) return Math.round(n) as 1 | 2 | 3 | 4 | 5;
  return fallback;
}

export async function POST(req: NextRequest) {
  let body: AnalyzeExamRequestBody;
  try {
    body = (await req.json()) as AnalyzeExamRequestBody;
  } catch {
    return NextResponse.json({ error: "올바른 JSON 요청이 필요합니다." }, { status: 400 });
  }

  if (!Array.isArray(body?.problems) || body.problems.length === 0) {
    return NextResponse.json({ error: "분석할 OCR 문항이 없습니다." }, { status: 400 });
  }

  const startedAt = Date.now();
  const TOTAL_BUDGET_MS = 44_000;

  // Non-blocking quota logging when authenticated (never stalls analysis latency)
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  const quotaPromise =
    token && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
      ? (async () => {
          try {
            const client = createClient(
              process.env.NEXT_PUBLIC_SUPABASE_URL!,
              process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
              {
                global: { headers: { Authorization: `Bearer ${token}` } },
                auth: { persistSession: false },
              }
            );
            await client.rpc("cosmath_consume_ai_quota", { p_action: "exam_analysis", p_units: 12 });
          } catch {
            // Proceed gracefully even if quota RPC is unavailable locally
          }
        })()
      : Promise.resolve();

  const gradeNum = Number((body.grade || "").match(/[123]/)?.[0] || 1);
  const subjectHint = String(body.subject || "공통수학");
  const problemsInput = body.problems.slice(0, 60);

  // Build deterministic heuristic baseline for every problem first (guarantees 100% completeness)
  const baselineProblems: AnalyzedExamProblem[] = problemsInput.map((p, idx) =>
    buildHeuristicProblemAnalysis(
      p,
      idx,
      problemsInput.length,
      Array.isArray(p.candidates) ? p.candidates : [],
      gradeNum,
      subjectHint
    )
  );

  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    return NextResponse.json({
      problems: baselineProblems,
      dna: null,
      narrative: null,
      modelUsed: "heuristic-local",
    });
  }

  // Text-only compact payload (OCR text + hasFigure flag; no base64 images for fast, reliable JSON inference)
  const hasCandidates = problemsInput.some(p => Array.isArray(p.candidates) && p.candidates.length > 0);
  const compactProblems = problemsInput.map((p, idx) => ({
    index: idx,
    number: p.number || String(idx + 1),
    points: p.points || "",
    question: String(p.question || "").slice(0, 520),
    boxContent: String(p.boxContent || "").slice(0, 320),
    choices: Array.isArray(p.choices) ? p.choices.slice(0, 5).map(c => String(c).slice(0, 90)) : [],
    hasFigure: Boolean(p.figure || p.hasFigure),
    ...(hasCandidates
      ? {
          candidates: Array.isArray(p.candidates)
            ? p.candidates.slice(0, 3).map(c => ({
                problemId: c.problemId,
                documentTitle: c.documentTitle,
                problemNumber: c.problemNumber,
                unit: c.unit,
                preScore: c.preScore,
                question: String(c.question || "").slice(0, 220),
              }))
            : [],
        }
      : {}),
  }));

  const libraryRule = hasCandidates
    ? `1. 라이브러리 매칭: 반드시 각 문항의 candidates 목록 안에서만 선택(없으면 matchedProblemId=null, transformLevel="none", similarityScore=0). twin(숫자변형 75~100), modified(조건변형 50~79), applied(발상응용 30~59). transformNote는 1문장.`
    : `1. 라이브러리 자료가 없으므로 모든 문항에 matchedProblemId=null, transformLevel="none", similarityScore=0, transformNote=""로 설정.`;

  const promptText = `대한민국 수학 내신 시험지 분석 전문가로서 아래 OCR 문항을 간결하고 정확하게 분석해 JSON만 반환하세요.

[시험 정보] ${body.title || "수학 시험지"} / ${body.schoolName || "미지정"} / ${body.grade || "고1"} ${subjectHint} / ${body.examYear || new Date().getFullYear()}년 ${body.examTerm || "정기고사"} (${body.examDurationMinutes || 50}분)

[규칙]
${libraryRule}
2. 난이도(1~5): 1기초, 2하, 3중, 4중상, 5상(킬러). 문항 0~${compactProblems.length - 1} 누락 금지.
3. 문항별 solvingStrategy·trapPoint는 각 1문장 이내로 핵심만 간결하게 작성.
4. dna는 0~100 정수 5개(calculation, reasoning, visualGeometry, conditionComplexity, timePressure).
5. narrative는 한국어로 간결·명확하게 작성.

[문항]
${JSON.stringify(compactProblems)}

출력 JSON 스키마(코드블록 금지):
{"problems":[{"index":0,"questionType":"객관식"|"단답형"|"서술형","points":4.2,"unit":"단원명","subUnit":"세부주제","difficulty":3,"estimatedMinutes":2.5,"coreConcept":"핵심개념","solvingStrategy":"풀이 전략 1문장","trapPoint":"실수 포인트 1문장","matchedProblemId":null,"similarityScore":0,"transformLevel":"none","transformNote":""}],"dna":{"calculation":70,"reasoning":75,"visualGeometry":45,"conditionComplexity":60,"timePressure":80},"narrative":{"headline":"한 줄 요약","overallReview":"총평 2~3문장","styleProfile":"출제 스타일 1~2문장","timeStrategy":"시간 안배 1~2문장","grade1Strategy":"1등급 전략 1~2문장","grade23Strategy":"2~3등급 전략 1~2문장","nextExamActionPlan":["전략1","전략2","전략3"]}}`;

  const modelsToTry = EXAM_ANALYSIS_MODELS;
  const attemptCapsMs = [20_000, 12_000, 9_000, 8_000, 8_000];
  const dynamicMaxOutputTokens = Math.min(8192, Math.max(2048, compactProblems.length * 360 + 1200));

  let aiParsed: {
    problems?: Array<Record<string, unknown>>;
    dna?: Partial<ExamDnaScores>;
    narrative?: Partial<ExamAnalysisNarrative>;
  } | null = null;
  let modelUsed = "heuristic-local";

  for (let i = 0; i < modelsToTry.length; i++) {
    const model = modelsToTry[i];
    const remainingMs = TOTAL_BUDGET_MS - (Date.now() - startedAt);
    if (remainingMs < 4_500) break;
    const timeoutMs = Math.min(attemptCapsMs[i] ?? 10_000, remainingMs);

    try {
      const generationConfig: Record<string, unknown> = {
        temperature: 0.15,
        maxOutputTokens: dynamicMaxOutputTokens,
        responseMimeType: "application/json",
      };
      if (model.startsWith("gemini-2.5-")) {
        generationConfig.thinkingConfig = { thinkingBudget: 0 };
      }

      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          contents: [{ parts: [{ text: promptText }] }],
          generationConfig,
        }),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts
        ?.filter((p: { thought?: boolean }) => !p.thought)
        .map((p: { text?: string }) => p.text ?? "")
        .join("");
      if (!rawText) continue;

      const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
      const start = cleaned.indexOf("{");
      const end = cleaned.lastIndexOf("}");
      const jsonStr = start !== -1 && end > start ? cleaned.slice(start, end + 1) : cleaned;
      const parsed = JSON.parse(jsonStr);
      if (parsed && typeof parsed === "object") {
        aiParsed = parsed;
        modelUsed = model;
        break;
      }
    } catch {
      // Try next fast Flash model within remaining time budget
    }
  }

  await Promise.race([quotaPromise, new Promise(resolve => setTimeout(resolve, 400))]);

  if (!aiParsed) {
    return NextResponse.json({
      problems: baselineProblems,
      dna: null,
      narrative: null,
      modelUsed: "heuristic-local",
    });
  }

  const aiByIndex = new Map<number, Record<string, unknown>>();
  if (Array.isArray(aiParsed.problems)) {
    for (const item of aiParsed.problems) {
      const idx = Number(item?.index);
      if (Number.isInteger(idx) && idx >= 0 && idx < baselineProblems.length) {
        aiByIndex.set(idx, item);
      }
    }
  }

  const mergedProblems: AnalyzedExamProblem[] = baselineProblems.map((base, idx) => {
    const ai = aiByIndex.get(idx);
    if (!ai) return base;

    const rawInput = problemsInput[idx];
    const candidates = Array.isArray(rawInput.candidates) ? rawInput.candidates : [];
    const questionType = sanitizeQuestionType(ai.questionType, inferQuestionType(rawInput));
    const aiPts = Number(ai.points);
    const points =
      Number.isFinite(aiPts) && aiPts > 0 && aiPts <= 30
        ? Math.round(aiPts * 10) / 10
        : parsePointsValue(rawInput.points, questionType);
    const difficulty = clampDifficulty(ai.difficulty, base.difficulty);
    const estMin = Number(ai.estimatedMinutes);
    const estimatedMinutes =
      Number.isFinite(estMin) && estMin >= 0.5 && estMin <= 15
        ? Math.round(estMin * 10) / 10
        : base.estimatedMinutes;

    // Strictly ground matchedProblemId to provided candidates to eliminate hallucinated citations
    const aiMatchedId = typeof ai.matchedProblemId === "string" ? ai.matchedProblemId.trim() : "";
    const matchedCand = aiMatchedId ? candidates.find(c => c.problemId === aiMatchedId) : null;
    const transformLevel = matchedCand
      ? sanitizeTransformLevel(ai.transformLevel, "modified")
      : "none";
    const aiSim = Number(ai.similarityScore);
    const similarityScore =
      matchedCand && transformLevel !== "none"
        ? Number.isFinite(aiSim) && aiSim > 0
          ? Math.max(20, Math.min(100, Math.round(aiSim)))
          : matchedCand.preScore
        : 0;

    return {
      ...base,
      questionType,
      points,
      pointsLabel: rawInput.points?.trim() || `${points}점`,
      unit: typeof ai.unit === "string" && ai.unit.trim() ? ai.unit.trim() : base.unit,
      subUnit: typeof ai.subUnit === "string" && ai.subUnit.trim() ? ai.subUnit.trim() : base.subUnit,
      difficulty,
      difficultyTier: difficultyToTier(difficulty),
      estimatedMinutes,
      coreConcept: typeof ai.coreConcept === "string" && ai.coreConcept.trim() ? ai.coreConcept.trim() : base.coreConcept,
      solvingStrategy:
        typeof ai.solvingStrategy === "string" && ai.solvingStrategy.trim()
          ? ai.solvingStrategy.trim()
          : base.solvingStrategy,
      trapPoint: typeof ai.trapPoint === "string" && ai.trapPoint.trim() ? ai.trapPoint.trim() : base.trapPoint,
      matchedDocumentId: matchedCand && transformLevel !== "none" ? matchedCand.documentId : null,
      matchedDocumentTitle: matchedCand && transformLevel !== "none" ? matchedCand.documentTitle : null,
      matchedCategory: matchedCand && transformLevel !== "none" ? matchedCand.category : null,
      matchedProblemId: matchedCand && transformLevel !== "none" ? matchedCand.problemId : null,
      matchedProblemNumber: matchedCand && transformLevel !== "none" ? matchedCand.problemNumber : null,
      matchedProblemQuestion: matchedCand && transformLevel !== "none" ? matchedCand.question : undefined,
      matchedProblemBoxContent: matchedCand && transformLevel !== "none" ? matchedCand.boxContent : undefined,
      matchedProblemFigure: matchedCand && transformLevel !== "none" ? matchedCand.figure : undefined,
      matchedSourcePage: matchedCand && transformLevel !== "none" ? matchedCand.sourcePage : undefined,
      similarityScore,
      transformLevel,
      transformNote:
        matchedCand && transformLevel !== "none"
          ? typeof ai.transformNote === "string" && ai.transformNote.trim()
            ? ai.transformNote.trim()
            : `${matchedCand.documentTitle} ${matchedCand.problemNumber}번 기반 변형 문항`
          : typeof ai.transformNote === "string" && ai.transformNote.trim()
            ? ai.transformNote.trim()
            : "라이브러리 내 직접 일치 문항 없음 (자체·신유형)",
    };
  });

  return NextResponse.json({
    problems: mergedProblems,
    dna: aiParsed.dna || null,
    narrative: aiParsed.narrative || null,
    modelUsed,
  });
}
