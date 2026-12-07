import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { REASONING_AGENT_MODELS } from "../../../../lib/typing-model";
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

  // Optional quota logging when authenticated (same pattern as /api/ai/agent)
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (token && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    try {
      const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false },
      });
      await client.rpc("cosmath_consume_ai_quota", { p_action: "exam_analysis", p_units: 12 });
    } catch {
      // Proceed gracefully even if quota RPC is unavailable locally
    }
  }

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

  // Build compact multimodal payload for Gemini reasoning model
  const compactProblems = problemsInput.map((p, idx) => ({
    index: idx,
    number: p.number || String(idx + 1),
    points: p.points || "",
    question: String(p.question || "").slice(0, 900),
    boxContent: String(p.boxContent || "").slice(0, 500),
    choices: Array.isArray(p.choices) ? p.choices.slice(0, 5).map(c => String(c).slice(0, 120)) : [],
    hasFigure: Boolean(p.figure || p.hasFigure),
    candidates: Array.isArray(p.candidates)
      ? p.candidates.slice(0, 3).map(c => ({
          problemId: c.problemId,
          documentId: c.documentId,
          documentTitle: c.documentTitle,
          category: c.category,
          problemNumber: c.problemNumber,
          unit: c.unit,
          preScore: c.preScore,
          question: String(c.question || "").slice(0, 380),
          conceptSummary: c.conceptSummary,
        }))
      : [],
  }));

  // Attach up to 4 cropped figure images for multimodal geometric/graph accuracy
  const figureParts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
  let attachedFigures = 0;
  for (let i = 0; i < problemsInput.length && attachedFigures < 4; i++) {
    const fig = problemsInput[i].figure;
    if (typeof fig === "string" && fig.startsWith("data:image/")) {
      const m = fig.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
      if (m && m[2].length < 450_000) {
        figureParts.push({ text: `[문항 ${problemsInput[i].number || i + 1}번 첨부 그림]` });
        figureParts.push({ inlineData: { mimeType: m[1], data: m[2] } });
        attachedFigures++;
      }
    }
  }

  const promptText = `당신은 대한민국 초·중·고 수학 내신 시험지 정밀 분석 전문가입니다.
아래 학교 시험지 OCR 문항 목록과, 학원 커스텀 라이브러리의 후보 유사 문항(candidates)을 정밀 대조하여 분석 결과를 JSON으로만 반환하세요.

[시험 메타]
- 제목: ${body.title || "학교 수학 시험지"}
- 학교명: ${body.schoolName || "미지정"}
- 학년/과목: ${body.grade || "고1"} ${subjectHint}
- 시행: ${body.examYear || new Date().getFullYear()}년 ${body.examTerm || "정기고사"} (시험시간 ${body.examDurationMinutes || 50}분)
- 등록된 라이브러리 자료: ${JSON.stringify(body.librarySummary || [])}

[중요 판정 원칙]
1. 라이브러리 후보 매칭(matchedProblemId / transformLevel / similarityScore):
   - 반드시 각 문항의 candidates 목록에 있는 자료 중에서만 선택하세요. 목록에 없는 교재명이나 문항을 지어내지 마세요.
   - candidates가 비어있거나 실제로 같은 단원일 뿐 풀이가 다르면 transformLevel="none", matchedProblemId=null, similarityScore=0으로 두세요.
   - "twin": 숫자·부호·기호만 바꾼 쌍둥이 변형 (similarityScore 75~100)
   - "modified": 조건 추가/삭제, 구하는 값 변경, 객관식↔서술형 전환 등 조건·표현 변형 (similarityScore 50~79)
   - "applied": 핵심 풀이 발상·구조를 응용한 유사 유형 (similarityScore 30~59)
   - transformNote에는 구체적으로 어떤 조건/숫자/구조가 변형되었는지 1~2문장으로 작성하세요.
2. 난이도(1~5): 1(기초), 2(하), 3(중), 4(중상·준킬러), 5(상·킬러). 배점, 조건 복합도, 계산·추론 단계를 종합 평가하세요.
3. 모든 문항(index 0 ~ ${compactProblems.length - 1})을 빠짐없이 반환하세요.
4. dna는 0~100 정수로 계산량(calculation), 사고력/추론(reasoning), 도형·그래프(visualGeometry), 보기/조건 복합도(conditionComplexity), 시간 압박도(timePressure)를 평가하세요.
5. narrative는 학부모·원장님이 바로 보고서로 쓸 수 있도록 전문적이고 명확한 한국어로 작성하세요.

[OCR 문항 및 라이브러리 후보]
${JSON.stringify(compactProblems)}

반드시 아래 JSON 스키마만 출력하세요(마크다운 코드블록 금지):
{
  "problems": [
    {
      "index": 0,
      "questionType": "객관식" | "단답형" | "서술형",
      "points": 4.2,
      "unit": "대단원 또는 중단원명",
      "subUnit": "세부 핵심 주제",
      "difficulty": 1,
      "estimatedMinutes": 2.5,
      "coreConcept": "핵심 개념 1~2개",
      "solvingStrategy": "핵심 풀이 전략 1문장",
      "trapPoint": "자주 나오는 실수/감점 포인트 1문장",
      "matchedProblemId": null,
      "similarityScore": 0,
      "transformLevel": "none",
      "transformNote": "변형 포인트 요약"
    }
  ],
  "dna": {
    "calculation": 70,
    "reasoning": 75,
    "visualGeometry": 45,
    "conditionComplexity": 60,
    "timePressure": 80
  },
  "narrative": {
    "headline": "시험 성격을 한 줄로 요약한 강렬한 헤드라인",
    "overallReview": "전체 총평 (3~4문장)",
    "styleProfile": "출제 스타일·교재 연계 특징 요약 (2문장)",
    "timeStrategy": "시간 안배 및 병목 구간 공략 (2문장)",
    "grade1Strategy": "1등급/최상위권 대비 전략 (2문장)",
    "grade23Strategy": "2~3등급/중상위권 대비 전략 (2문장)",
    "nextExamActionPlan": ["구체적 실행 전략 1", "구체적 실행 전략 2", "구체적 실행 전략 3"]
  }
}`;

  const modelsToTry = REASONING_AGENT_MODELS.slice(0, 3);
  let aiParsed: {
    problems?: Array<Record<string, unknown>>;
    dna?: Partial<ExamDnaScores>;
    narrative?: Partial<ExamAnalysisNarrative>;
  } | null = null;
  let modelUsed = "heuristic-local";

  for (const model of modelsToTry) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        signal: AbortSignal.timeout(48_000),
        body: JSON.stringify({
          contents: [{ parts: [{ text: promptText }, ...figureParts] }],
          generationConfig: {
            temperature: 0.15,
            maxOutputTokens: 16384,
            responseMimeType: "application/json",
          },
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
      // Try next reasoning model
    }
  }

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
