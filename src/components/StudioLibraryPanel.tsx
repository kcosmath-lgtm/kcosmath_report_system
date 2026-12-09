"use client";
/* eslint-disable @next/next/no-img-element */

import { useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  FilePlus2,
  FileUp,
  FolderOpen,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import TypingMath from "./TypingMath";
import { supabase } from "../lib/supabase";
import { readSource, cropFigure, paddedFigureBox } from "../lib/typing-upload";
import { normalizeProblems, type ExamProblem } from "../lib/typing-model";
import {
  buildLibraryProblemsFromExtracted,
  deleteLibraryDocument,
  saveLibraryDocument,
} from "../lib/studio-library";
import type { GeneratedMathProblem } from "../lib/ai-copilot";
import {
  LIBRARY_CATEGORY_LABELS,
  type LibraryCategory,
  type LibraryDocument,
  type LibraryProblem,
} from "../types/exam-analysis";
import styles from "./AiProblemStudio.module.css";

interface StudioLibraryPanelProps {
  libraryDocs: LibraryDocument[];
  onLibraryDocsChange: (docs: LibraryDocument[]) => void;
  savedProblems: GeneratedMathProblem[];
  examProblems: GeneratedMathProblem[];
  onAddProblemToExam: (problem: GeneratedMathProblem) => void;
  onAddLibraryProblemToExam: (problem: LibraryProblem, doc: LibraryDocument) => void;
  onSpawnVariantFromLibraryProblem: (problem: LibraryProblem, doc: LibraryDocument) => void;
  onDeleteSavedProblem: (id: string) => void;
  onGoToAnalysis?: () => void;
}

function parsePageRange(input: string, totalPages: number): number[] {
  const trimmed = input.trim();
  if (!trimmed) return Array.from({ length: totalPages }, (_, i) => i);
  const picked = new Set<number>();
  for (const part of trimmed.split(",")) {
    const seg = part.trim();
    const rangeMatch = seg.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const a = Math.max(1, Number(rangeMatch[1]));
      const b = Math.min(totalPages, Number(rangeMatch[2]));
      for (let p = Math.min(a, b); p <= Math.max(a, b); p++) picked.add(p - 1);
    } else if (/^\d+$/.test(seg)) {
      const p = Number(seg);
      if (p >= 1 && p <= totalPages) picked.add(p - 1);
    }
  }
  return picked.size > 0
    ? Array.from(picked).sort((a, b) => a - b)
    : Array.from({ length: totalPages }, (_, i) => i);
}

export default function StudioLibraryPanel({
  libraryDocs,
  onLibraryDocsChange,
  savedProblems,
  examProblems,
  onAddProblemToExam,
  onAddLibraryProblemToExam,
  onSpawnVariantFromLibraryProblem,
  onDeleteSavedProblem,
  onGoToAnalysis,
}: StudioLibraryPanelProps) {
  const [tab, setTab] = useState<"custom" | "vault">("custom");
  const [categoryFilter, setCategoryFilter] = useState<LibraryCategory | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);

  // Upload form state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [docTitle, setDocTitle] = useState("");
  const [docCategory, setDocCategory] = useState<LibraryCategory>("workbook");
  const [docGrade, setDocGrade] = useState("고1");
  const [docSubject, setDocSubject] = useState("공통수학1");
  const [docSchoolName, setDocSchoolName] = useState("");
  const [docExamYear, setDocExamYear] = useState(String(new Date().getFullYear()));
  const [docExamTerm, setDocExamTerm] = useState("1학기 중간");
  const [pageRangeText, setPageRangeText] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [manualText, setManualText] = useState("");
  const [indexingBusy, setIndexingBusy] = useState(false);
  const [indexingProgress, setIndexingProgress] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const totalLibraryProblems = useMemo(
    () => libraryDocs.reduce((acc, d) => acc + d.problems.length, 0),
    [libraryDocs]
  );

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return libraryDocs.filter(doc => {
      if (categoryFilter !== "all" && doc.category !== categoryFilter) return false;
      if (!q) return true;
      if (`${doc.title} ${doc.schoolName || ""} ${doc.subject} ${doc.grade}`.toLowerCase().includes(q)) {
        return true;
      }
      return doc.problems.some(p =>
        `${p.number} ${p.unit} ${p.question} ${p.conceptSummary}`.toLowerCase().includes(q)
      );
    });
  }, [libraryDocs, categoryFilter, searchQuery]);

  function handleFileInputChange(files: FileList | null) {
    if (!files?.length) return;
    const arr = Array.from(files);
    setSelectedFiles(arr);
    if (!docTitle.trim() && arr[0]) {
      setDocTitle(arr[0].name.replace(/\.[^.]+$/, ""));
    }
    setErrorMsg("");
  }

  async function handleIndexAndSave() {
    if (indexingBusy) return;
    const hasFiles = selectedFiles.length > 0;
    const hasManual = manualText.trim().length > 0;
    if (!hasFiles && !hasManual) {
      setErrorMsg("PDF·이미지·JSON 파일을 선택하거나 문항 텍스트를 입력해 주세요.");
      return;
    }

    setIndexingBusy(true);
    setErrorMsg("");
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token ?? "";
      const extractedRaw: Array<
        Pick<ExamProblem, "number" | "points" | "question" | "boxContent" | "choices" | "tables" | "figure" | "sourcePage"> & {
          unit?: string;
          answer?: string;
          solution?: string;
        }
      > = [];
      let totalPages = 0;
      let detectedType: LibraryDocument["fileType"] = hasManual ? "manual" : "pdf";
      const fileNames: string[] = [];

      if (hasFiles) {
        for (const file of selectedFiles) {
          fileNames.push(file.name);
          if (file.name.toLowerCase().endsWith(".json")) {
            detectedType = "json";
            setIndexingProgress(`${file.name} JSON 문항 불러오는 중...`);
            const rawJson = JSON.parse(await file.text());
            const list = Array.isArray(rawJson?.problems)
              ? rawJson.problems
              : Array.isArray(rawJson?.doc?.problems)
                ? rawJson.doc.problems
                : Array.isArray(rawJson)
                  ? rawJson
                  : [];
            const normalized = normalizeProblems(list);
            for (const p of normalized) {
              extractedRaw.push({
                number: p.number,
                points: p.points,
                question: p.question,
                boxContent: p.boxContent,
                choices: p.choices,
                tables: p.tables,
                figure: p.figure,
                sourcePage: p.sourcePage,
              });
            }
            totalPages += Math.max(1, Math.ceil(normalized.length / 4));
            continue;
          }

          detectedType = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf") ? "pdf" : "image";
          setIndexingProgress(`${file.name} 페이지 렌더링 중...`);
          const pages = await readSource(file);
          const targetIndices = parsePageRange(pageRangeText, pages.length);
          totalPages += targetIndices.length;

          for (let idx = 0; idx < targetIndices.length; idx++) {
            const pageIndex = targetIndices[idx];
            const page = pages[pageIndex];
            setIndexingProgress(
              `${file.name} OCR 문항 추출 중 (${idx + 1}/${targetIndices.length}쪽 · p.${pageIndex + 1})...`
            );
            const base64 = page.image.includes(",") ? page.image.split(",")[1] : page.image;
            let data: { problems?: unknown[]; error?: string; code?: string } | null = null;
            for (let attempt = 0; attempt <= 2; attempt++) {
              const res = await fetch("/api/typing/extract", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  ...(token ? { Authorization: `Bearer ${token}` } : {}),
                },
                body: JSON.stringify({ image: base64, mimeType: "image/jpeg" }),
              });
              data = await res.json().catch(() => null);
              if (res.ok) break;
              const code = typeof data?.code === "string" ? data.code : "";
              const isTransient =
                (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) &&
                !["GEMINI_API_KEY_INVALID", "GEMINI_BILLING_REQUIRED", "GEMINI_REGION_UNSUPPORTED", "GEMINI_IMAGE_INVALID", "GEMINI_SCHEMA_INVALID", "GEMINI_HTTP_401", "GEMINI_HTTP_403", "GEMINI_HTTP_404"].includes(code);
              if (isTransient && attempt < 2) {
                setIndexingProgress(
                  `${file.name} Gemini 일시 혼잡(${code || res.status}) — p.${pageIndex + 1} 자동 재시도 중 (${attempt + 1}/2)...`
                );
                await new Promise(resolve => setTimeout(resolve, 1600 * (attempt + 1)));
                continue;
              }
              throw new Error(data?.error || `${page.name} OCR 처리 실패 (HTTP ${res.status})`);
            }
            if (Array.isArray(data?.problems)) {
              const normalized = normalizeProblems(data.problems, pageIndex + 1);
              for (const p of normalized) {
                let fig: string | undefined;
                if (p.figureBox) {
                  try {
                    fig = await cropFigure(page.image, paddedFigureBox(p.figureBox));
                  } catch {
                    // ignore crop errors
                  }
                }
                extractedRaw.push({
                  number: p.number,
                  points: p.points,
                  question: p.question,
                  boxContent: p.boxContent,
                  choices: p.choices,
                  tables: p.tables,
                  figure: fig,
                  sourcePage: pageIndex + 1,
                });
              }
            }
          }
        }
      }

      if (hasManual) {
        const blocks = manualText
          .split(/\n{2,}|(?=^\s*\d+[.)]\s+)/m)
          .map(b => b.trim())
          .filter(Boolean);
        blocks.forEach((block, i) => {
          const numMatch = block.match(/^\s*(\d+)[.)]\s*/);
          extractedRaw.push({
            number: numMatch ? numMatch[1] : String(extractedRaw.length + i + 1),
            points: "",
            question: numMatch ? block.slice(numMatch[0].length).trim() : block,
            boxContent: "",
            choices: [],
          });
        });
        totalPages = Math.max(totalPages, 1);
      }

      if (extractedRaw.length === 0) {
        throw new Error("추출된 문항이 없습니다. 파일 해상도나 페이지 범위를 확인해 주세요.");
      }

      const documentId = `lib-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const title = docTitle.trim() || fileNames[0]?.replace(/\.[^.]+$/, "") || "새 라이브러리 자료";
      const indexedProblems = buildLibraryProblemsFromExtracted({
        documentId,
        documentTitle: title,
        category: docCategory,
        grade: docGrade,
        subject: docSubject,
        problems: extractedRaw,
      });

      const newDoc: LibraryDocument = {
        id: documentId,
        title,
        category: docCategory,
        schoolName: docCategory === "school_exam" || docCategory === "printout" ? docSchoolName.trim() || undefined : undefined,
        examYear: Number(docExamYear) || undefined,
        examTerm: docCategory === "school_exam" ? docExamTerm.trim() || undefined : undefined,
        grade: docGrade,
        subject: docSubject,
        fileName: fileNames.join(", ") || "직접 입력",
        fileType: detectedType,
        pageCount: Math.max(1, totalPages),
        problemCount: indexedProblems.length,
        problems: indexedProblems,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const saved = await saveLibraryDocument(newDoc);
      onLibraryDocsChange([saved, ...libraryDocs.filter(d => d.id !== saved.id)]);
      setExpandedDocId(saved.id);
      setUploadOpen(false);
      setDocTitle("");
      setSelectedFiles([]);
      setManualText("");
      setPageRangeText("");
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "라이브러리 등록 중 오류가 발생했습니다.");
    } finally {
      setIndexingBusy(false);
      setIndexingProgress("");
    }
  }

  async function handleImportFromExamCanvas() {
    if (!examProblems.length || indexingBusy) return;
    setIndexingBusy(true);
    try {
      const documentId = `lib-canvas-${Date.now()}`;
      const title = docTitle.trim() || `시험지 캔버스 자료 (${new Date().toLocaleDateString("ko-KR")})`;
      const indexed = buildLibraryProblemsFromExtracted({
        documentId,
        documentTitle: title,
        category: docCategory,
        grade: docGrade,
        subject: docSubject,
        problems: examProblems.map((p, idx) => ({
          number: String(idx + 1),
          points: p.points || "",
          question: p.question,
          boxContent: p.boxContent || "",
          choices: p.choices || [],
          figure: p.figure,
          unit: p.unit,
          answer: p.answer,
          solution: p.solution,
        })),
      });
      const newDoc: LibraryDocument = {
        id: documentId,
        title,
        category: docCategory,
        schoolName: docSchoolName.trim() || undefined,
        examYear: Number(docExamYear) || new Date().getFullYear(),
        examTerm: docExamTerm.trim() || undefined,
        grade: docGrade,
        subject: docSubject,
        fileName: "시험지 캔버스 가져옴",
        fileType: "json",
        pageCount: Math.max(1, Math.ceil(indexed.length / 4)),
        problemCount: indexed.length,
        problems: indexed,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const saved = await saveLibraryDocument(newDoc);
      onLibraryDocsChange([saved, ...libraryDocs.filter(d => d.id !== saved.id)]);
      setExpandedDocId(saved.id);
      setUploadOpen(false);
    } finally {
      setIndexingBusy(false);
    }
  }

  async function handleDeleteDoc(id: string) {
    await deleteLibraryDocument(id);
    onLibraryDocsChange(libraryDocs.filter(d => d.id !== id));
    if (expandedDocId === id) setExpandedDocId(null);
  }

  return (
    <div className={styles.canvasBody}>
      <div className={styles.librarySwitch}>
        <button
          type="button"
          className={tab === "custom" ? styles.libSwitchActive : ""}
          onClick={() => setTab("custom")}
        >
          내 자료 라이브러리 ({libraryDocs.length}권 · {totalLibraryProblems}문항)
        </button>
        <button
          type="button"
          className={tab === "vault" ? styles.libSwitchActive : ""}
          onClick={() => setTab("vault")}
        >
          생성·저장 문항 ({savedProblems.length})
        </button>
      </div>

      {tab === "custom" ? (
        <div className={styles.mockArchiveList}>
          {/* Top action bar */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className={styles.mockSpawnBtn}
              style={{ marginTop: 0, display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 14px" }}
              onClick={() => setUploadOpen(v => !v)}
            >
              <FilePlus2 size={14} /> {uploadOpen ? "등록 창 닫기" : "+ 교재·시험지 파일 등록"}
            </button>
            {onGoToAnalysis && (
              <button
                type="button"
                className={styles.exportBtn}
                onClick={onGoToAnalysis}
              >
                📊 이 DB로 시험지 분석하기 →
              </button>
            )}
          </div>

          {/* Upload & Indexing Form */}
          {uploadOpen && (
            <div
              style={{
                padding: 14,
                borderRadius: 14,
                border: "1.5px solid #bfdbfe",
                background: "#f8fbff",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 800, color: "#0f172a", display: "flex", alignItems: "center", gap: 6 }}>
                <FileUp size={15} /> 커스텀 자료 라이브러리에 파일 추가
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <input
                  type="text"
                  value={docTitle}
                  onChange={e => setDocTitle(e.target.value)}
                  placeholder="자료명 (예: 올림포스 공통수학1, 대진고 2025 중간)"
                  style={{
                    gridColumn: "1 / -1",
                    padding: "8px 10px",
                    borderRadius: 8,
                    border: "1px solid #cbd5e1",
                    fontSize: 12.5,
                    background: "#ffffff",
                  }}
                />
                <select
                  value={docCategory}
                  onChange={e => setDocCategory(e.target.value as LibraryCategory)}
                  style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 12, background: "#ffffff" }}
                >
                  {(Object.keys(LIBRARY_CATEGORY_LABELS) as LibraryCategory[]).map(cat => (
                    <option key={cat} value={cat}>
                      {LIBRARY_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    type="text"
                    value={docGrade}
                    onChange={e => setDocGrade(e.target.value)}
                    placeholder="학년 (예: 고1)"
                    style={{ width: "42%", padding: "7px 8px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 12, background: "#ffffff" }}
                  />
                  <input
                    type="text"
                    value={docSubject}
                    onChange={e => setDocSubject(e.target.value)}
                    placeholder="과목 (예: 공통수학1)"
                    style={{ flex: 1, padding: "7px 8px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 12, background: "#ffffff" }}
                  />
                </div>
                {(docCategory === "school_exam" || docCategory === "printout") && (
                  <>
                    <input
                      type="text"
                      value={docSchoolName}
                      onChange={e => setDocSchoolName(e.target.value)}
                      placeholder="학교명 (예: 대진고 — 연도 추이 비교용)"
                      style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 12, background: "#ffffff" }}
                    />
                    <div style={{ display: "flex", gap: 6 }}>
                      <input
                        type="number"
                        value={docExamYear}
                        onChange={e => setDocExamYear(e.target.value)}
                        placeholder="연도"
                        style={{ width: 74, padding: "7px 8px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 12, background: "#ffffff" }}
                      />
                      <input
                        type="text"
                        value={docExamTerm}
                        onChange={e => setDocExamTerm(e.target.value)}
                        placeholder="1학기 중간"
                        style={{ flex: 1, padding: "7px 8px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 12, background: "#ffffff" }}
                      />
                    </div>
                  </>
                )}
              </div>

              <div
                onClick={() => fileInputRef.current?.click()}
                style={{
                  border: "1.5px dashed #93c5fd",
                  borderRadius: 10,
                  padding: "14px 12px",
                  textAlign: "center",
                  background: "#ffffff",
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
                  onChange={e => handleFileInputChange(e.target.files)}
                />
                {selectedFiles.length > 0 ? (
                  <strong>선택된 파일: {selectedFiles.map(f => f.name).join(", ")}</strong>
                ) : (
                  <span>📄 PDF · 이미지(JPG/PNG/WebP) · 타이핑 JSON 파일 선택 (클릭)</span>
                )}
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input
                  type="text"
                  value={pageRangeText}
                  onChange={e => setPageRangeText(e.target.value)}
                  placeholder="PDF 페이지 범위 (비우면 전체, 예: 1-5, 8)"
                  style={{ flex: 1, padding: "7px 9px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 12, background: "#ffffff" }}
                />
              </div>

              <details style={{ fontSize: 12, color: "#475569" }}>
                <summary style={{ cursor: "pointer", fontWeight: 700 }}>또는 텍스트/수식 문항 직접 붙여넣기</summary>
                <textarea
                  rows={4}
                  value={manualText}
                  onChange={e => setManualText(e.target.value)}
                  placeholder={"1. 다항식 $P(x)=x^3-2x+1$을 $x-1$로 나눈 나머지를 구하시오.\n\n2. 이차함수 $y=x^2-4x+k$의 최솟값이 $3$일 때..."}
                  style={{
                    width: "100%",
                    marginTop: 6,
                    padding: 8,
                    borderRadius: 8,
                    border: "1px solid #cbd5e1",
                    fontSize: 12,
                    fontFamily: "inherit",
                  }}
                />
              </details>

              {errorMsg && (
                <div style={{ fontSize: 12, color: "#b91c1c", background: "#fef2f2", padding: "7px 10px", borderRadius: 8 }}>
                  {errorMsg}
                </div>
              )}

              {indexingBusy && (
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#1d4ed8", fontWeight: 700 }}>
                  <Loader2 size={14} className="animate-spin" /> {indexingProgress || "문항 색인 생성 중..."}
                </div>
              )}

              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className={styles.mockSpawnBtn}
                  style={{ flex: 1, marginTop: 0 }}
                  disabled={indexingBusy}
                  onClick={() => void handleIndexAndSave()}
                >
                  {indexingBusy ? "OCR 추출 및 색인 중..." : "✦ OCR 추출 후 라이브러리에 저장"}
                </button>
                {examProblems.length > 0 && (
                  <button
                    type="button"
                    className={styles.exportBtn}
                    disabled={indexingBusy}
                    onClick={() => void handleImportFromExamCanvas()}
                  >
                    <Plus size={13} /> 현재 캔버스({examProblems.length}문항) 담기
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Category filter & search */}
          <div className={styles.mockFilterRow} style={{ flexWrap: "wrap" }}>
            <button
              type="button"
              className={categoryFilter === "all" ? styles.geoPresetChipActive : styles.geoPresetChip}
              onClick={() => setCategoryFilter("all")}
            >
              전체
            </button>
            {(["workbook", "printout", "school_exam", "textbook", "mock_exam"] as LibraryCategory[]).map(cat => (
              <button
                key={cat}
                type="button"
                className={categoryFilter === cat ? styles.geoPresetChipActive : styles.geoPresetChip}
                onClick={() => setCategoryFilter(cat)}
              >
                {LIBRARY_CATEGORY_LABELS[cat]}
              </button>
            ))}
            <div style={{ position: "relative", flex: 1, minWidth: 160 }}>
              <Search
                size={13}
                style={{ position: "absolute", left: 9, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }}
              />
              <input
                type="search"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="교재명·학교명·단원·수식 검색..."
                style={{ width: "100%", paddingLeft: 28 }}
              />
            </div>
          </div>

          {/* Empty state or Document List */}
          <div className={styles.vaultList}>
            {libraryDocs.length === 0 ? (
              <div
                style={{
                  padding: "32px 18px",
                  borderRadius: 16,
                  border: "1.5px dashed #cbd5e1",
                  background: "#f8fafc",
                  textAlign: "center",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 10,
                }}
              >
                <FolderOpen size={30} color="#64748b" />
                <strong style={{ fontSize: 14, color: "#0f172a" }}>비어 있는 커스텀 라이브러리입니다</strong>
                <p style={{ margin: 0, fontSize: 12.5, color: "#475569", lineHeight: 1.55, maxWidth: 360 }}>
                  시중 교재(쎈·올림포스·마플 등), 학교 부교재/프린트, 전년도 학교 기출 PDF를 등록해 두면
                  시험지 분석 시 <strong>교재별 연계율과 변형 강도</strong>가 자동으로 대조됩니다.
                </p>
                <button
                  type="button"
                  className={styles.mockSpawnBtn}
                  style={{ marginTop: 4, padding: "9px 16px" }}
                  onClick={() => setUploadOpen(true)}
                >
                  + 첫 번째 교재·시험지 파일 올리기
                </button>
              </div>
            ) : filteredDocs.length === 0 ? (
              <p className={styles.examEmptyState}>검색 조건에 맞는 라이브러리 자료가 없습니다.</p>
            ) : (
              filteredDocs.map(doc => {
                const isExpanded = expandedDocId === doc.id;
                return (
                  <div key={doc.id} className={styles.vaultCard}>
                    <div className={styles.vaultCardHeader}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <BookOpen size={13} color="#2563eb" />
                        <strong style={{ color: "#0f172a" }}>{doc.title}</strong>
                        <span
                          style={{
                            fontSize: 10.5,
                            fontWeight: 800,
                            padding: "2px 7px",
                            borderRadius: 999,
                            background: "#eff6ff",
                            color: "#1d4ed8",
                          }}
                        >
                          {LIBRARY_CATEGORY_LABELS[doc.category]}
                        </span>
                      </span>
                      <div className={styles.vaultCardActions}>
                        <button
                          type="button"
                          onClick={() => setExpandedDocId(curr => (curr === doc.id ? null : doc.id))}
                        >
                          {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />} 문항 ({doc.problems.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteDoc(doc.id)}
                          aria-label={`${doc.title} 삭제`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>

                    <div style={{ fontSize: 11.5, color: "#64748b", display: "flex", flexWrap: "wrap", gap: 8 }}>
                      <span>
                        {doc.grade} · {doc.subject}
                      </span>
                      {doc.schoolName && <span>🏫 {doc.schoolName}</span>}
                      {doc.examYear && (
                        <span>
                          📅 {doc.examYear} {doc.examTerm || ""}
                        </span>
                      )}
                      <span>📄 {doc.fileName}</span>
                    </div>

                    {isExpanded && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
                        {doc.problems.map(prob => (
                          <div
                            key={prob.id}
                            style={{
                              padding: "9px 10px",
                              borderRadius: 10,
                              background: "#f8fafc",
                              border: "1px solid #e2e8f0",
                              fontSize: 12.5,
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: 6,
                                marginBottom: 4,
                                fontSize: 11.5,
                                color: "#475569",
                              }}
                            >
                              <span>
                                <strong>{prob.number}번</strong> · {prob.unit} · 난이도 {prob.difficulty}/5
                                {prob.sourcePage ? ` · p.${prob.sourcePage}` : ""}
                              </span>
                              <div style={{ display: "flex", gap: 5 }}>
                                <button
                                  type="button"
                                  className={styles.exportBtn}
                                  style={{ padding: "3px 7px", fontSize: 11 }}
                                  onClick={() => onAddLibraryProblemToExam(prob, doc)}
                                >
                                  + 시험지
                                </button>
                                <button
                                  type="button"
                                  className={styles.mockSpawnBtn}
                                  style={{ marginTop: 0, padding: "3px 8px", fontSize: 11 }}
                                  onClick={() => onSpawnVariantFromLibraryProblem(prob, doc)}
                                >
                                  <Sparkles size={11} /> 변형
                                </button>
                              </div>
                            </div>
                            <TypingMath text={prob.question} />
                            {prob.figure && (
                              <img src={prob.figure} alt="라이브러리 그림" className={styles.examProblemThumb} />
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className={styles.vaultList}>
          {savedProblems.length === 0 ? (
            <p className={styles.examEmptyState}>아직 생성·저장된 문항이 없습니다.</p>
          ) : (
            savedProblems.map(item => (
              <div key={item.id} className={styles.vaultCard}>
                <div className={styles.vaultCardHeader}>
                  <span>
                    고{item.grade} {item.subject} · {item.unit} · {item.difficulty}
                  </span>
                  <div className={styles.vaultCardActions}>
                    <button type="button" onClick={() => onAddProblemToExam(item)}>
                      + 시험지 담기
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSavedProblem(item.id)}
                      aria-label="삭제"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
                <div className={styles.vaultCardQuestion}>
                  <TypingMath text={item.question} />
                </div>
                {item.figure && <img src={item.figure} alt="도형" className={styles.examProblemThumb} />}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
