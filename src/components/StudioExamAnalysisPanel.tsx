"use client";

import { useMemo, useRef, useState } from "react";
import {
  BarChart3,
  FileUp,
  FolderOpen,
  History,
  Loader2,
  Sparkles,
  Trash2,
} from "lucide-react";
import ExamAnalysisReport from "./ExamAnalysisReport";
import { supabase } from "../lib/supabase";
import { readSource, cropFigure, paddedFigureBox } from "../lib/typing-upload";
import { normalizeProblems } from "../lib/typing-model";
import {
  aggregateExamAnalysisReport,
  findLibraryCandidates,
  type ExamProblemInput,
} from "../lib/exam-analyzer";
import { deleteExamAnalysis, saveExamAnalysis } from "../lib/studio-library";
import type { GeneratedMathProblem } from "../lib/ai-copilot";
import type {
  AnalyzedExamProblem,
  ExamAnalysisReportData,
  LibraryDocument,
} from "../types/exam-analysis";
import styles from "./AiProblemStudio.module.css";

interface StudioExamAnalysisPanelProps {
  academyName: string;
  libraryDocs: LibraryDocument[];
  savedAnalyses: ExamAnalysisReportData[];
  onSavedAnalysesChange: (items: ExamAnalysisReportData[]) => void;
  activeReport: ExamAnalysisReportData | null;
  onActiveReportChange: (report: ExamAnalysisReportData | null) => void;
  examProblems: GeneratedMathProblem[];
  onOpenLibrary: () => void;
  onSpawnVariantFromProblem: (problem: AnalyzedExamProblem) => void;
}

export default function StudioExamAnalysisPanel({
  academyName,
  libraryDocs,
  savedAnalyses,
  onSavedAnalysesChange,
  activeReport,
  onActiveReportChange,
  examProblems,
  onOpenLibrary,
  onSpawnVariantFromProblem,
}: StudioExamAnalysisPanelProps) {
  const [title, setTitle] = useState("");
  const [schoolName, setSchoolName] = useState("");
  const [grade, setGrade] = useState("고1");
  const [subject, setSubject] = useState("공통수학1");
  const [examYear, setExamYear] = useState(String(new Date().getFullYear()));
  const [examTerm, setExamTerm] = useState("1학기 중간고사");
  const [examDuration, setExamDuration] = useState("50");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [stepLabel, setStepLabel] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [showSetup, setShowSetup] = useState(!activeReport);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const allLibraryProblems = useMemo(
    () => libraryDocs.flatMap(doc => doc.problems),
    [libraryDocs]
  );

  function handleSelectExamFiles(files: FileList | null) {
    if (!files?.length) return;
    const list = Array.from(files);
    setSelectedFiles(list);
    if (!title.trim() && list[0]) {
      setTitle(list[0].name.replace(/\.[^.]+$/, ""));
    }
    setErrorMsg("");
  }

  async function runAnalysisPipeline(extractedProblems: ExamProblemInput[], fallbackTitle: string) {
    if (!extractedProblems.length) {
      throw new Error("분석할 문항이 없습니다. 시험지 파일을 다시 확인해 주세요.");
    }

    const gradeNum = Number((grade || "").match(/[123]/)?.[0] || 1);
    setStepLabel(
      `2/3 커스텀 라이브러리(${libraryDocs.length}권 · ${allLibraryProblems.length}문항)와 유사도 대조 중...`
    );

    const localCandidatesByIndex = extractedProblems.map(p =>
      findLibraryCandidates(p, allLibraryProblems, gradeNum, subject, 3)
    );

    // Strip base64 figure images before POSTing to /api/ai/analyze-exam (text-only fast inference)
    const payloadProblems = extractedProblems.map((p, idx) => ({
      id: p.id,
      number: p.number,
      points: p.points,
      question: p.question,
      boxContent: p.boxContent,
      choices: p.choices,
      hasFigure: Boolean(p.figure || p.hasFigure),
      sourcePage: p.sourcePage,
      candidates: localCandidatesByIndex[idx].map(c => ({
        problemId: c.problemId,
        documentId: c.documentId,
        documentTitle: c.documentTitle,
        category: c.category,
        problemNumber: c.problemNumber,
        sourcePage: c.sourcePage,
        unit: c.unit,
        question: c.question,
        boxContent: c.boxContent,
        conceptSummary: c.conceptSummary,
        preScore: c.preScore,
      })),
    }));

    setStepLabel("3/3 AI 정밀 시험지 분석 및 인포그래픽 리포트 생성 중...");
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token ?? "";

    const res = await fetch("/api/ai/analyze-exam", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        title: title.trim() || fallbackTitle,
        schoolName: schoolName.trim(),
        grade,
        subject,
        examYear: Number(examYear) || new Date().getFullYear(),
        examTerm: examTerm.trim() || "정기고사",
        examDurationMinutes: Number(examDuration) || 50,
        librarySummary: libraryDocs.map(d => ({
          id: d.id,
          title: d.title,
          category: d.category,
          problemCount: d.problems.length,
        })),
        problems: payloadProblems,
      }),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok || !Array.isArray(data?.problems)) {
      throw new Error(data?.error || `시험지 분석 요청 실패 (HTTP ${res.status})`);
    }

    // Re-attach local cropped figures & matched library figures for UI display
    const hydratedProblems: AnalyzedExamProblem[] = (data.problems as AnalyzedExamProblem[]).map((ap, idx) => {
      const localProb = extractedProblems[idx];
      const matchedLocalCand = ap.matchedProblemId
        ? localCandidatesByIndex[idx]?.find(c => c.problemId === ap.matchedProblemId)
        : undefined;
      return {
        ...ap,
        figure: ap.figure || localProb?.figure,
        matchedProblemFigure: ap.matchedProblemFigure || matchedLocalCand?.figure,
      };
    });

    const report = aggregateExamAnalysisReport({
      title: title.trim() || fallbackTitle,
      schoolName: schoolName.trim(),
      grade,
      subject,
      examYear: Number(examYear) || new Date().getFullYear(),
      examTerm: examTerm.trim() || "정기고사",
      examDurationMinutes: Number(examDuration) || 50,
      academyName,
      modelUsed: data.modelUsed || "gemini",
      libraryDocs,
      problems: hydratedProblems,
      aiDna: data.dna || null,
      aiNarrative: data.narrative || null,
      previousAnalyses: savedAnalyses,
    });

    const persisted = await saveExamAnalysis(report);
    onSavedAnalysesChange([persisted, ...savedAnalyses.filter(item => item.id !== persisted.id)]);
    onActiveReportChange(persisted);
    setShowSetup(false);
  }

  async function handleAnalyzeUploadedFiles() {
    if (busy) return;
    if (!selectedFiles.length) {
      setErrorMsg("분석할 학교 시험지 PDF·이미지 또는 타이핑 JSON 파일을 선택해 주세요.");
      return;
    }

    setBusy(true);
    setErrorMsg("");
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token ?? "";
      const extracted: ExamProblemInput[] = [];

      for (const file of selectedFiles) {
        if (file.name.toLowerCase().endsWith(".json")) {
          setStepLabel(`1/3 ${file.name} 문항 데이터 불러오는 중...`);
          const parsed = JSON.parse(await file.text());
          const rawList = Array.isArray(parsed?.problems)
            ? parsed.problems
            : Array.isArray(parsed?.doc?.problems)
              ? parsed.doc.problems
              : Array.isArray(parsed)
                ? parsed
                : [];
          const normalized = normalizeProblems(rawList);
          for (const p of normalized) {
            extracted.push({
              id: p.id,
              number: p.number,
              points: p.points,
              question: p.question,
              boxContent: p.boxContent,
              choices: p.choices,
              figure: p.figure,
              hasFigure: Boolean(p.figure || p.figureBox),
              sourcePage: p.sourcePage,
            });
          }
          continue;
        }

        setStepLabel(`1/3 ${file.name} 페이지 이미지 변환 중...`);
        const pages = await readSource(file);
        const pageResults: ExamProblemInput[][] = Array.from({ length: pages.length }, () => []);
        let completedPages = 0;
        const OCR_CONCURRENCY = 2;
        const NON_RETRYABLE_CODES = new Set([
          "GEMINI_API_KEY_INVALID",
          "GEMINI_BILLING_REQUIRED",
          "GEMINI_REGION_UNSUPPORTED",
          "GEMINI_IMAGE_INVALID",
          "GEMINI_SCHEMA_INVALID",
          "GEMINI_HTTP_401",
          "GEMINI_HTTP_403",
          "GEMINI_HTTP_404",
        ]);

        const extractPageWithRetry = async (base64: string, pageNum: number, pageName: string) => {
          const maxRetries = 2;
          for (let attempt = 0; attempt <= maxRetries; attempt++) {
            try {
              const res = await fetch("/api/typing/extract", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  ...(token ? { Authorization: `Bearer ${token}` } : {}),
                },
                body: JSON.stringify({ image: base64, mimeType: "image/jpeg" }),
              });
              const data = await res.json().catch(() => null);
              if (res.ok) return data;
              const code = typeof data?.code === "string" ? data.code : "";
              const isTransient =
                (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) &&
                !NON_RETRYABLE_CODES.has(code);
              if (isTransient && attempt < maxRetries) {
                const waitMs = 1600 * (attempt + 1);
                setStepLabel(`1/3 Gemini 일시 혼잡(${code || res.status}) — ${pageNum}쪽 자동 재시도 중 (${attempt + 1}/${maxRetries})...`);
                await new Promise(resolve => setTimeout(resolve, waitMs));
                continue;
              }
              throw new Error(data?.error || `${pageName} OCR 처리 실패 (HTTP ${res.status})`);
            } catch (err) {
              if (attempt < maxRetries && err instanceof TypeError) {
                await new Promise(resolve => setTimeout(resolve, 1600 * (attempt + 1)));
                continue;
              }
              throw err;
            }
          }
          throw new Error(`${pageName} OCR 처리에 실패했습니다.`);
        };

        for (let batchStart = 0; batchStart < pages.length; batchStart += OCR_CONCURRENCY) {
          const batch = pages.slice(batchStart, batchStart + OCR_CONCURRENCY);
          setStepLabel(
            `1/3 시험지 병렬 OCR 인식 중 (${completedPages + 1}~${Math.min(pages.length, batchStart + batch.length)}/${pages.length}쪽)...`
          );
          await Promise.all(
            batch.map(async (page, offset) => {
              const pageIdx = batchStart + offset;
              const base64 = page.image.includes(",") ? page.image.split(",")[1] : page.image;
              const data = await extractPageWithRetry(base64, pageIdx + 1, page.name);
              const items: ExamProblemInput[] = [];
              if (Array.isArray(data?.problems)) {
                const normalized = normalizeProblems(data.problems, pageIdx + 1);
                for (let pIdx = 0; pIdx < normalized.length; pIdx++) {
                  const p = normalized[pIdx];
                  let figure: string | undefined;
                  if (p.figureBox) {
                    try {
                      figure = await cropFigure(page.image, paddedFigureBox(p.figureBox));
                    } catch {
                      // ignore crop failure
                    }
                  }
                  items.push({
                    id: `ocr-${pageIdx + 1}-${p.number}-${pIdx + 1}`,
                    number: p.number,
                    points: p.points,
                    question: p.question,
                    boxContent: p.boxContent,
                    choices: p.choices,
                    figure,
                    hasFigure: Boolean(figure || p.figureBox),
                    sourcePage: pageIdx + 1,
                  });
                }
              }
              pageResults[pageIdx] = items;
              completedPages++;
            })
          );
        }
        for (const items of pageResults) {
          extracted.push(...items);
        }
      }

      await runAnalysisPipeline(
        extracted,
        selectedFiles[0]?.name.replace(/\.[^.]+$/, "") || `${schoolName || "학교"} 수학 시험지 분석`
      );
      setSelectedFiles([]);
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "시험지 분석 중 오류가 발생했습니다.");
    } finally {
      setBusy(false);
      setStepLabel("");
    }
  }

  async function handleAnalyzeCanvasProblems() {
    if (busy || !examProblems.length) return;
    setBusy(true);
    setErrorMsg("");
    try {
      const inputs: ExamProblemInput[] = examProblems.map((p, idx) => ({
        id: p.id,
        number: String(idx + 1),
        points: p.points || "",
        question: p.question,
        boxContent: p.boxContent || "",
        choices: p.choices || [],
        figure: p.figure,
        hasFigure: Boolean(p.figure || p.geoSpec),
      }));
      await runAnalysisPipeline(inputs, title.trim() || `${schoolName || "학교"} ${subject} 시험지 분석 리포트`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "시험지 분석 중 오류가 발생했습니다.");
    } finally {
      setBusy(false);
      setStepLabel("");
    }
  }

  async function handleDeleteSavedReport(id: string) {
    await deleteExamAnalysis(id);
    const next = savedAnalyses.filter(a => a.id !== id);
    onSavedAnalysesChange(next);
    if (activeReport?.id === id) {
      onActiveReportChange(next[0] || null);
      if (!next.length) setShowSetup(true);
    }
  }

  return (
    <div className={styles.canvasBody} style={{ gap: 14 }}>
      {/* Top Status & Quick Controls */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 8,
          padding: "10px 12px",
          borderRadius: 12,
          background: "#f8fafc",
          border: "1px solid #e2e8f0",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "#1e293b" }}>
          <BarChart3 size={15} color="#2563eb" />
          <span>
            대조 DB:{" "}
            <strong>
              라이브러리 {libraryDocs.length}권 ({allLibraryProblems.length}문항)
            </strong>
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <button type="button" className={styles.exportBtn} onClick={onOpenLibrary}>
            <FolderOpen size={13} /> 라이브러리 관리
          </button>
          <button
            type="button"
            className={styles.mockSpawnBtn}
            style={{ marginTop: 0, padding: "6px 12px" }}
            onClick={() => setShowSetup(v => !v)}
          >
            <Sparkles size={13} /> {showSetup && activeReport ? "입력창 접기" : "+ 새 시험지 분석"}
          </button>
        </div>
      </div>

      {/* Saved History Pills */}
      {savedAnalyses.length > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <span style={{ fontSize: 11.5, fontWeight: 800, color: "#64748b", display: "inline-flex", alignItems: "center", gap: 4 }}>
            <History size={12} /> 분석 이력:
          </span>
          {savedAnalyses.slice(0, 8).map(item => {
            const isActive = activeReport?.id === item.id;
            return (
              <div
                key={item.id}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  borderRadius: 999,
                  border: `1px solid ${isActive ? "#2563eb" : "#cbd5e1"}`,
                  background: isActive ? "#eff6ff" : "#ffffff",
                  padding: "3px 8px",
                  gap: 5,
                  fontSize: 11.5,
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    onActiveReportChange(item);
                    setShowSetup(false);
                  }}
                  style={{
                    border: "none",
                    background: "transparent",
                    cursor: "pointer",
                    fontWeight: isActive ? 800 : 600,
                    color: isActive ? "#1d4ed8" : "#334155",
                    padding: 0,
                  }}
                >
                  {item.title.slice(0, 22)}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteSavedReport(item.id)}
                  aria-label={`${item.title} 삭제`}
                  style={{ border: "none", background: "transparent", cursor: "pointer", color: "#94a3b8", padding: 0, display: "inline-flex" }}
                >
                  <Trash2 size={11} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Setup & Upload Form */}
      {(showSetup || !activeReport) && (
        <div
          style={{
            padding: 16,
            borderRadius: 16,
            border: "1.5px solid #dbeafe",
            background: "#ffffff",
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div style={{ fontSize: 14, fontWeight: 900, color: "#0f172a" }}>
            학교 시험지 OCR 정밀 분석
          </div>
          <p style={{ margin: 0, fontSize: 12, color: "#475569", lineHeight: 1.5 }}>
            학교 시험지 PDF·이미지를 올리면 OCR로 문항을 추출한 뒤, 커스텀 라이브러리의 교재·기출 DB와 대조하여
            <strong> 인포그래픽 분석 리포트(단원·난이도·교재 연계율·변형 강도·DNA 레이더)</strong>를 생성합니다.
          </p>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <input
              type="text"
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="리포트 제목 (예: 2026 대진고 고1 1학기 중간고사 수학 분석)"
              style={{
                gridColumn: "1 / -1",
                padding: "8px 10px",
                borderRadius: 8,
                border: "1px solid #cbd5e1",
                fontSize: 12.5,
              }}
            />
            <input
              type="text"
              value={schoolName}
              onChange={e => setSchoolName(e.target.value)}
              placeholder="학교명 (예: 대진고 — 누적 추이용)"
              style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 12 }}
            />
            <div style={{ display: "flex", gap: 6 }}>
              <input
                type="text"
                value={grade}
                onChange={e => setGrade(e.target.value)}
                placeholder="학년"
                style={{ width: "36%", padding: "8px 8px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 12 }}
              />
              <input
                type="text"
                value={subject}
                onChange={e => setSubject(e.target.value)}
                placeholder="과목 (예: 공통수학1)"
                style={{ flex: 1, padding: "8px 8px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 12 }}
              />
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                type="number"
                value={examYear}
                onChange={e => setExamYear(e.target.value)}
                placeholder="시행 연도"
                style={{ width: 82, padding: "8px 8px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 12 }}
              />
              <input
                type="text"
                value={examTerm}
                onChange={e => setExamTerm(e.target.value)}
                placeholder="1학기 중간고사"
                style={{ flex: 1, padding: "8px 8px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 12 }}
              />
            </div>
            <input
              type="number"
              value={examDuration}
              onChange={e => setExamDuration(e.target.value)}
              placeholder="기준 시험시간(분, 기본 50)"
              style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 12 }}
            />
          </div>

          <div
            onClick={() => fileInputRef.current?.click()}
            style={{
              border: "1.5px dashed #60a5fa",
              borderRadius: 12,
              padding: "16px 14px",
              textAlign: "center",
              background: "#f8fbff",
              cursor: "pointer",
              fontSize: 12.5,
              color: "#1e40af",
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,image/jpeg,image/png,image/webp,.json"
              multiple
              style={{ display: "none" }}
              onChange={e => handleSelectExamFiles(e.target.files)}
            />
            <FileUp size={20} style={{ margin: "0 auto 6px", display: "block" }} />
            {selectedFiles.length > 0 ? (
              <strong>선택된 시험지: {selectedFiles.map(f => f.name).join(", ")}</strong>
            ) : (
              <span>분석할 학교 시험지 PDF · 이미지 · 타이핑 JSON 업로드 (클릭)</span>
            )}
          </div>

          {errorMsg && (
            <div style={{ fontSize: 12, color: "#b91c1c", background: "#fef2f2", padding: "8px 10px", borderRadius: 8 }}>
              {errorMsg}
            </div>
          )}

          {busy && (
            <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12.5, color: "#1d4ed8", fontWeight: 800 }}>
              <Loader2 size={15} className="animate-spin" /> {stepLabel || "시험지 분석 중..."}
            </div>
          )}

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className={styles.mockSpawnBtn}
              style={{ flex: 1, marginTop: 0, padding: "10px 14px", fontSize: 13 }}
              disabled={busy || selectedFiles.length === 0}
              onClick={() => void handleAnalyzeUploadedFiles()}
            >
              {busy ? "OCR 및 리포트 분석 중..." : "✦ 업로드한 시험지 OCR 분석 리포트 생성"}
            </button>
            {examProblems.length > 0 && (
              <button
                type="button"
                className={styles.exportBtn}
                disabled={busy}
                onClick={() => void handleAnalyzeCanvasProblems()}
              >
                현재 시험지 캔버스({examProblems.length}문항) 바로 분석
              </button>
            )}
          </div>
        </div>
      )}

      {/* Rendered Infographic Analysis Report */}
      {activeReport && (
        <ExamAnalysisReport
          report={activeReport}
          onOpenLibrary={onOpenLibrary}
          onSpawnVariantFromProblem={onSpawnVariantFromProblem}
        />
      )}
    </div>
  );
}
