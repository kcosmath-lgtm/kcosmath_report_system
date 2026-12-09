"use client";
/* eslint-disable @next/next/no-img-element */

import { useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import { toBlob, toPng } from "html-to-image";
import { Download, FileArchive, Filter, Printer, Sparkles, X } from "lucide-react";
import TypingMath from "./TypingMath";
import {
  TRANSFORM_LEVEL_LABELS,
  type AnalysisReportTheme,
  type AnalyzedExamProblem,
  type ExamAnalysisReportData,
} from "../types/exam-analysis";
import styles from "./ExamAnalysisReport.module.css";

interface ExamAnalysisReportProps {
  report: ExamAnalysisReportData;
  onOpenLibrary?: () => void;
  onSpawnVariantFromProblem?: (problem: AnalyzedExamProblem) => void;
}

type DrillFilter =
  | { kind: "all" }
  | { kind: "linked" }
  | { kind: "hard" }
  | { kind: "source"; documentId: string; label: string }
  | { kind: "unit"; unit: string }
  | { kind: "problem"; problemId: string; label: string };

const PROBLEMS_PER_PAGE = 4;

const DNA_AXES: Array<{ key: keyof ExamAnalysisReportData["dna"]; label: string }> = [
  { key: "calculation", label: "계산량" },
  { key: "reasoning", label: "사고·추론" },
  { key: "visualGeometry", label: "도형·그래프" },
  { key: "conditionComplexity", label: "보기·조건" },
  { key: "timePressure", label: "시간 압박" },
  { key: "libraryLinkage", label: "교재 연계" },
];

function polarToCartesian(cx: number, cy: number, radius: number, angleRad: number) {
  return {
    x: cx + radius * Math.cos(angleRad),
    y: cy + radius * Math.sin(angleRad),
  };
}

function buildDonutArcPath(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startDeg: number,
  endDeg: number
): string {
  const safeEnd = endDeg - startDeg >= 359.9 ? startDeg + 359.85 : endDeg;
  const startRad = ((startDeg - 90) * Math.PI) / 180;
  const endRad = ((safeEnd - 90) * Math.PI) / 180;
  const p1 = polarToCartesian(cx, cy, outerR, startRad);
  const p2 = polarToCartesian(cx, cy, outerR, endRad);
  const p3 = polarToCartesian(cx, cy, innerR, endRad);
  const p4 = polarToCartesian(cx, cy, innerR, startRad);
  const largeArc = safeEnd - startDeg > 180 ? 1 : 0;
  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    "Z",
  ].join(" ");
}

export default function ExamAnalysisReport({
  report,
  onOpenLibrary,
  onSpawnVariantFromProblem,
}: ExamAnalysisReportProps) {
  const [theme, setTheme] = useState<AnalysisReportTheme>("editorial-blue");
  const [sourceMetric, setSourceMetric] = useState<"points" | "count">("points");
  const [flowMode, setFlowMode] = useState<"difficulty" | "minutes" | "trend">("difficulty");
  const [drillFilter, setDrillFilter] = useState<DrillFilter>({ kind: "all" });
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState("");
  const [exportingPageKey, setExportingPageKey] = useState<string | null>(null);
  const pagesContainerRef = useRef<HTMLDivElement>(null);

  const isEditorial = theme === "editorial-blue";
  const accentPrimary = isEditorial ? "#4c9aff" : "#3eb795";
  const accentSecondary = isEditorial ? "#111827" : "#f9a84d";
  const accentSoft = isEditorial ? "#c6defa" : "#fde1b8";

  const hasLibraryDocs = report.libraryDocCount > 0;
  const hasSchoolTrend = report.schoolTrend.length >= 2;

  const sourceColorMap = useMemo(() => {
    const map = new Map<string, string>();
    const palette = isEditorial
      ? ["#4c9aff", "#111827", "#7eb6ff", "#3b82f6", "#64748b", "#0f766e"]
      : ["#3eb795", "#f9a84d", "#74d4b9", "#ffd199", "#5c9ce6", "#9b87f5"];
    let idx = 0;
    for (const s of report.sourceSlices) {
      map.set(s.documentId, s.documentId === "__unmatched__" ? "#cbd5e1" : palette[idx++ % palette.length]);
    }
    return map;
  }, [report.sourceSlices, isEditorial]);

  const linkedSlicesOnly = useMemo(
    () => report.sourceSlices.filter(s => s.documentId !== "__unmatched__"),
    [report.sourceSlices]
  );

  const filteredProblems = useMemo(() => {
    return report.problems.filter(p => {
      if (drillFilter.kind === "all") return true;
      if (drillFilter.kind === "linked") return Boolean(p.matchedDocumentId && p.transformLevel !== "none");
      if (drillFilter.kind === "hard") return p.difficulty >= 4;
      if (drillFilter.kind === "source") {
        return drillFilter.documentId === "__unmatched__"
          ? !p.matchedDocumentId || p.transformLevel === "none"
          : p.matchedDocumentId === drillFilter.documentId;
      }
      if (drillFilter.kind === "unit") return p.unit === drillFilter.unit;
      if (drillFilter.kind === "problem") return p.id === drillFilter.problemId;
      return true;
    });
  }, [report.problems, drillFilter]);

  const transformTotals = useMemo(() => {
    let twin = 0;
    let modified = 0;
    let applied = 0;
    let none = 0;
    for (const p of report.problems) {
      if (p.transformLevel === "twin") twin++;
      else if (p.transformLevel === "modified") modified++;
      else if (p.transformLevel === "applied") applied++;
      else none++;
    }
    return { twin, modified, applied, none };
  }, [report.problems]);

  const problemPages = useMemo(() => {
    const chunks: AnalyzedExamProblem[][] = [];
    for (let i = 0; i < filteredProblems.length; i += PROBLEMS_PER_PAGE) {
      chunks.push(filteredProblems.slice(i, i + PROBLEMS_PER_PAGE));
    }
    if (chunks.length === 0) chunks.push([]);
    return chunks;
  }, [filteredProblems]);

  const totalPages = 2 + problemPages.length;
  const safeBaseTitle = report.title.replace(/[\\/:*?"<>|]/g, "_").trim() || "시험지_분석리포트";
  const exportBgColor = isEditorial ? "#f5f3ec" : "#f4f5f2";
  const exportFilter = (node: HTMLElement) => !(node instanceof HTMLElement && node.dataset.exportHide === "true");

  async function handleExportSinglePage(pageKey: string, fileSuffix: string) {
    if (!pagesContainerRef.current || exporting || exportingPageKey) return;
    const node = pagesContainerRef.current.querySelector<HTMLElement>(`[data-analysis-page="${pageKey}"]`);
    if (!node) return;
    setExportingPageKey(pageKey);
    try {
      await document.fonts.ready;
      const dataUrl = await toPng(node, {
        pixelRatio: 2,
        cacheBust: true,
        backgroundColor: exportBgColor,
        filter: exportFilter,
      });
      const link = document.createElement("a");
      link.download = `${safeBaseTitle}_${fileSuffix}.png`;
      link.href = dataUrl;
      link.click();
    } catch {
      window.print();
    } finally {
      setExportingPageKey(null);
    }
  }

  async function handleExportAllPagesZip() {
    if (!pagesContainerRef.current || exporting || exportingPageKey) return;
    const pageNodes = Array.from(pagesContainerRef.current.querySelectorAll<HTMLElement>("[data-analysis-page]"));
    if (pageNodes.length === 0) return;

    setExporting(true);
    setExportProgress(`페이지 준비 중 (0/${pageNodes.length})...`);
    try {
      await document.fonts.ready;
      if (pageNodes.length === 1) {
        const dataUrl = await toPng(pageNodes[0], {
          pixelRatio: 2,
          cacheBust: true,
          backgroundColor: exportBgColor,
          filter: exportFilter,
        });
        const link = document.createElement("a");
        link.download = `${safeBaseTitle}_p1.png`;
        link.href = dataUrl;
        link.click();
        return;
      }

      const zip = new JSZip();
      for (let i = 0; i < pageNodes.length; i++) {
        setExportProgress(`PNG 생성 중 (${i + 1}/${pageNodes.length})...`);
        const node = pageNodes[i];
        const slug = node.dataset.pageSlug || `p${i + 1}`;
        const blob = await toBlob(node, {
          pixelRatio: 2,
          cacheBust: true,
          backgroundColor: exportBgColor,
          filter: exportFilter,
        });
        if (!blob) throw new Error(`Page ${i + 1} export failed`);
        zip.file(`${String(i + 1).padStart(2, "0")}_${slug}.png`, blob);
      }

      setExportProgress("ZIP 압축 중...");
      const zipBlob = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(zipBlob);
      const link = document.createElement("a");
      link.download = `${safeBaseTitle}_${pageNodes.length}페이지.zip`;
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      window.print();
    } finally {
      setExporting(false);
      setExportProgress("");
    }
  }

  function renderSectionHeader(num: string, title: string, subtitle?: string, rightSlot?: React.ReactNode) {
    return (
      <>
        {isEditorial ? (
          <div className={styles.ribbonBadge}>
            <span>{num}</span>
          </div>
        ) : (
          <span className={styles.mintSectionNum}>SECTION {num}</span>
        )}
        <div className={styles.cardTitleRow}>
          <div>
            <h3 className={styles.cardTitle}>{title}</h3>
            {subtitle && <p className={styles.cardSubtitle}>{subtitle}</p>}
          </div>
          {rightSlot}
        </div>
      </>
    );
  }

  // Donut Chart Geometry (Section 03)
  const donutSegments = useMemo(() => {
    let cursor = 0;
    return report.sourceSlices
      .map(slice => {
        const pct = sourceMetric === "points" ? slice.pointsPct : slice.problemPct;
        const sweep = (pct / 100) * 360;
        const start = cursor;
        const end = cursor + sweep;
        cursor = end;
        return {
          ...slice,
          pct,
          start,
          end,
          color: sourceColorMap.get(slice.documentId) || slice.color,
        };
      })
      .filter(seg => seg.pct > 0);
  }, [report.sourceSlices, sourceMetric, sourceColorMap]);

  // Unit Stacked Horizontal Bar Chart (Section 01)
  const topUnits = useMemo(() => report.unitBreakdown.slice(0, 6), [report.unitBreakdown]);
  const maxUnitPoints = Math.max(10, ...topUnits.map(u => u.pointsSum));

  // Problem Flow Line/Bar Chart (Section 02)
  const flowPoints = report.problems;
  const maxFlowVal =
    flowMode === "minutes"
      ? Math.max(5, ...flowPoints.map(p => p.estimatedMinutes))
      : 5;

  // Radar Chart Geometry (Section 04)
  const radarCx = 140;
  const radarCy = 122;
  const radarR = 80;
  const buildRadarPolygon = (dna: ExamAnalysisReportData["dna"]) =>
    DNA_AXES.map((axis, i) => {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / DNA_AXES.length;
      const ratio = Math.max(0.08, Math.min(1, (dna[axis.key] || 0) / 100));
      const pt = polarToCartesian(radarCx, radarCy, radarR * ratio, angle);
      return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
    }).join(" ");

  return (
    <div className={styles.wrapper}>
      {/* Top Controls Bar (Not captured in PNG export) */}
      <div className={styles.toolbar}>
        <div className={styles.toolbarGroup}>
          <button
            type="button"
            className={`${styles.themeBtn} ${isEditorial ? styles.themeBtnActiveBlue : ""}`}
            onClick={() => setTheme("editorial-blue")}
          >
            01 에디토리얼 블루
          </button>
          <button
            type="button"
            className={`${styles.themeBtn} ${!isEditorial ? styles.themeBtnActiveMint : ""}`}
            onClick={() => setTheme("modern-mint")}
          >
            ✦ 모던 민트
          </button>
        </div>
        <div className={styles.toolbarGroup}>
          <button type="button" className={styles.actionBtn} onClick={() => window.print()}>
            <Printer size={13} /> PDF 인쇄 ({totalPages}p)
          </button>
          <button
            type="button"
            className={`${styles.actionBtn} ${styles.actionBtnPrimary}`}
            onClick={() => void handleExportAllPagesZip()}
            disabled={exporting || Boolean(exportingPageKey)}
          >
            <FileArchive size={13} /> {exporting ? exportProgress || "PNG 생성 중..." : `페이지별 PNG 저장 (${totalPages}장 ZIP)`}
          </button>
        </div>
      </div>

      {/* Multi-Page Infographic Sheets */}
      <div ref={pagesContainerRef} className={styles.pagesStack}>
        {/* ==================== PAGE 1: Header + Section 01 + 02 + 03 ==================== */}
        <div className={styles.pageBlock}>
          <div className={styles.pageControlBar} data-export-hide="true">
            <span className={styles.pageTag}>
              <span className={styles.pageTagNum}>Page 1 / {totalPages}</span>
              시험 개요 · 출제 흐름 · 교재 연계율
            </span>
            <button
              type="button"
              className={styles.actionBtn}
              disabled={exporting || Boolean(exportingPageKey)}
              onClick={() => void handleExportSinglePage("page-1", "p1_시험개요")}
            >
              <Download size={12} /> {exportingPageKey === "page-1" ? "저장 중..." : "1페이지 PNG 저장"}
            </button>
          </div>
          <div
            data-analysis-page="page-1"
            data-page-slug="시험개요_및_연계율"
            className={`${styles.reportCanvas} ${styles.pageSheet} ${isEditorial ? styles.themeEditorial : styles.themeMint}`}
          >
        {/* Report Header */}
        <header className={styles.reportHeader}>
          <span className={styles.editorialEyebrow}>
            {report.schoolName ? `${report.schoolName} · ` : ""}
            {report.examYear} {report.examTerm} · {report.grade} {report.subject}
          </span>
          <h2 className={isEditorial ? styles.editorialTitle : styles.mintTitle}>{report.title}</h2>
          <div className={styles.reportSubRow}>
            <span>
              Presented by <strong>{report.academyName}</strong>
            </span>
            <span>
              총 {report.summary.totalProblems}문항 ({report.summary.totalPoints}점) · 라이브러리{" "}
              {report.libraryDocCount}권({report.libraryProblemCount}문항) 대조 · {report.modelUsed}
            </span>
          </div>
          <div className={isEditorial ? styles.editorialRule : styles.mintRule} />
          <div className={styles.headlineStrip}>✦ {report.narrative.headline}</div>
        </header>

        <div className={styles.sectionsStack}>
          {/* SECTION 01: Exam Overview + Unit × Difficulty Stacked Horizontal Bar */}
          <section className={styles.card}>
            {renderSectionHeader(
              "01",
              "시험 개요 및 단원별 배점·난이도 분포",
              "단원 막대를 클릭하면 하단 문항별 근거 대조표가 해당 단원으로 필터링됩니다."
            )}
            <div className={styles.splitInner}>
              {isEditorial ? (
                <ul className={styles.kpiList}>
                  <li className={styles.kpiBullet}>
                    <span>• 총 문항 / 총 배점</span>
                    <strong>
                      {report.summary.totalProblems}문항 · {report.summary.totalPoints}점
                    </strong>
                  </li>
                  <li className={styles.kpiBullet}>
                    <span>• 객관식 / 단답·서술형</span>
                    <strong>
                      {report.summary.objectiveCount}문항 /{" "}
                      {report.summary.shortAnswerCount + report.summary.descriptiveCount}문항 (서술{" "}
                      {report.summary.descriptivePointsPct}%)
                    </strong>
                  </li>
                  <li className={styles.kpiBullet}>
                    <span>• 평균 난이도 / 고난도(상)</span>
                    <strong>
                      {report.summary.avgDifficulty} / 5.0 (상 {report.summary.hardPointsPct}%)
                    </strong>
                  </li>
                  <li className={styles.kpiBullet}>
                    <span>• 예상 소요시간</span>
                    <strong>
                      {report.summary.estimatedTotalMinutes}분 / 기준 {report.summary.examDurationMinutes}분
                    </strong>
                  </li>
                  <li className={styles.kpiBullet}>
                    <span>• 핵심 변별(킬러) 문항</span>
                    <strong>{report.summary.killerNumbers.join(", ")}</strong>
                  </li>
                </ul>
              ) : (
                <div className={styles.mintKpiGrid}>
                  <div className={styles.mintKpiItem}>
                    <span className={styles.mintKpiLabel}>✦ 총 문항 · 총 배점 · 서술형 비중</span>
                    <div className={styles.mintKpiPillTeal}>
                      <span>
                        {report.summary.totalProblems}문항 · {report.summary.totalPoints}점
                      </span>
                      <span>서술 {report.summary.descriptivePointsPct}%</span>
                    </div>
                  </div>
                  <div className={styles.mintKpiItem}>
                    <span className={styles.mintKpiLabel}>✦ 평균 난이도 · 예상 소요시간</span>
                    <div className={styles.mintKpiPillAmber}>
                      <span>난이도 {report.summary.avgDifficulty} / 5.0</span>
                      <span>
                        {report.summary.estimatedTotalMinutes}분 / {report.summary.examDurationMinutes}분
                      </span>
                    </div>
                  </div>
                  <div className={styles.mintKpiItem}>
                    <span className={styles.mintKpiLabel}>
                      ✦ 핵심 변별 문항: <strong>{report.summary.killerNumbers.join(", ")}</strong> (상{" "}
                      {report.summary.hardPointsPct}%)
                    </span>
                  </div>
                </div>
              )}

              {/* Unit × Difficulty Horizontal Stacked Bar SVG */}
              <div className={styles.chartBox}>
                <svg
                  className={styles.chartSvg}
                  viewBox={`0 0 420 ${Math.max(150, topUnits.length * 36 + 34)}`}
                  role="img"
                  aria-label="단원별 배점 및 난이도 분포 그래프"
                >
                  {topUnits.map((u, idx) => {
                    const y = 12 + idx * 34;
                    const barAreaX = 112;
                    const barMaxW = 246;
                    const wEasy = (u.easyPoints / maxUnitPoints) * barMaxW;
                    const wMed = (u.mediumPoints / maxUnitPoints) * barMaxW;
                    const wHard = (u.hardPoints / maxUnitPoints) * barMaxW;
                    const totalW = wEasy + wMed + wHard;
                    const label = u.unit.length > 10 ? `${u.unit.slice(0, 10)}…` : u.unit;
                    const isSelected = drillFilter.kind === "unit" && drillFilter.unit === u.unit;

                    return (
                      <g
                        key={u.unit}
                        className={styles.clickableSvg}
                        onClick={() =>
                          setDrillFilter(curr =>
                            curr.kind === "unit" && curr.unit === u.unit
                              ? { kind: "all" }
                              : { kind: "unit", unit: u.unit }
                          )
                        }
                      >
                        <text
                          x={barAreaX - 8}
                          y={y + 15}
                          textAnchor="end"
                          fontSize="11"
                          fontWeight={isSelected ? "800" : "600"}
                          fill={isSelected ? "#2563eb" : "#1e293b"}
                        >
                          {label}
                        </text>
                        <rect
                          x={barAreaX}
                          y={y + 2}
                          width={barMaxW}
                          height={20}
                          rx={isEditorial ? 2 : 7}
                          fill="rgba(148,163,184,0.16)"
                        />
                        {wEasy > 0 && (
                          <rect
                            x={barAreaX}
                            y={y + 2}
                            width={wEasy}
                            height={20}
                            rx={isEditorial ? 2 : 6}
                            fill={accentSoft}
                          />
                        )}
                        {wMed > 0 && (
                          <rect
                            x={barAreaX + wEasy}
                            y={y + 2}
                            width={wMed}
                            height={20}
                            rx={isEditorial ? 1 : 4}
                            fill={accentPrimary}
                          />
                        )}
                        {wHard > 0 && (
                          <rect
                            x={barAreaX + wEasy + wMed}
                            y={y + 2}
                            width={wHard}
                            height={20}
                            rx={isEditorial ? 2 : 6}
                            fill={accentSecondary}
                          />
                        )}
                        <text
                          x={barAreaX + Math.min(barMaxW + 6, totalW + 6)}
                          y={y + 16}
                          fontSize="11"
                          fontWeight="800"
                          fill="#0f172a"
                        >
                          {u.pointsSum}점 ({u.problemCount})
                        </text>
                      </g>
                    );
                  })}
                  {/* Legend at bottom */}
                  <g transform={`translate(112, ${topUnits.length * 34 + 16})`}>
                    <rect x={0} y={-8} width={10} height={10} rx={2} fill={accentSoft} />
                    <text x={14} y={1} fontSize="10.5" fill="#475569">
                      하(기초)
                    </text>
                    <rect x={70} y={-8} width={10} height={10} rx={2} fill={accentPrimary} />
                    <text x={84} y={1} fontSize="10.5" fill="#475569">
                      중(표준)
                    </text>
                    <rect x={140} y={-8} width={10} height={10} rx={2} fill={accentSecondary} />
                    <text x={154} y={1} fontSize="10.5" fill="#475569">
                      상(변별·킬러)
                    </text>
                  </g>
                </svg>
              </div>
            </div>
          </section>

          {/* SECTION 02 + 03: Two-Column Row */}
          <div className={styles.twoColRow}>
            {/* SECTION 02: Problem-by-Problem Difficulty/Time Flow + Same-School Trend Toggle */}
            <section className={styles.card}>
              {renderSectionHeader(
                "02",
                flowMode === "trend" ? "학교 연도별 출제 추이" : "문항별 난이도·병목 흐름",
                flowMode === "trend"
                  ? `${report.schoolName} 기출 누적 비교`
                  : "점을 클릭하면 해당 문항의 출처·변형 근거를 바로 확인합니다.",
                <div className={styles.miniToggle}>
                  <button
                    type="button"
                    className={flowMode === "difficulty" ? styles.miniToggleActive : ""}
                    onClick={() => setFlowMode("difficulty")}
                  >
                    난이도
                  </button>
                  <button
                    type="button"
                    className={flowMode === "minutes" ? styles.miniToggleActive : ""}
                    onClick={() => setFlowMode("minutes")}
                  >
                    시간
                  </button>
                  {hasSchoolTrend && (
                    <button
                      type="button"
                      className={flowMode === "trend" ? styles.miniToggleActive : ""}
                      onClick={() => setFlowMode("trend")}
                    >
                      연도추이
                    </button>
                  )}
                </div>
              )}

              {flowMode === "trend" && hasSchoolTrend ? (
                <div className={styles.chartBox}>
                  <svg
                    className={styles.chartSvg}
                    viewBox="0 0 340 190"
                    role="img"
                    aria-label="같은 학교 연도별 난이도 및 연계율 추이"
                  >
                    {[1, 2, 3, 4, 5].map(level => {
                      const y = 152 - ((level - 1) / 4) * 116;
                      return (
                        <g key={level}>
                          <line x1={32} y1={y} x2={322} y2={y} stroke="#cbd5e1" strokeDasharray="3 3" strokeWidth="1" />
                          <text x={24} y={y + 4} textAnchor="end" fontSize="10" fill="#64748b">
                            {level}.0
                          </text>
                        </g>
                      );
                    })}
                    {(() => {
                      const pts = report.schoolTrend.map((t, i) => {
                        const x =
                          report.schoolTrend.length === 1
                            ? 175
                            : 52 + (i * 250) / Math.max(1, report.schoolTrend.length - 1);
                        const y = 152 - ((Math.max(1, Math.min(5, t.avgDifficulty)) - 1) / 4) * 116;
                        return { ...t, x, y };
                      });
                      const pathD = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
                      const areaD = `${pathD} L ${pts[pts.length - 1].x.toFixed(1)} 152 L ${pts[0].x.toFixed(1)} 152 Z`;
                      return (
                        <>
                          <path d={areaD} fill={accentPrimary} fillOpacity="0.16" />
                          <path d={pathD} fill="none" stroke={accentPrimary} strokeWidth="2.5" />
                          {pts.map(p => (
                            <g key={p.id}>
                              <circle
                                cx={p.x}
                                cy={p.y}
                                r={p.isCurrent ? 6 : 4.5}
                                fill={p.isCurrent ? accentSecondary : accentPrimary}
                                stroke="#ffffff"
                                strokeWidth="1.8"
                              />
                              <text x={p.x} y={p.y - 10} textAnchor="middle" fontSize="10.5" fontWeight="800" fill="#0f172a">
                                {p.avgDifficulty}
                              </text>
                              <text x={p.x} y={172} textAnchor="middle" fontSize="9.5" fill="#475569">
                                {p.label.slice(0, 11)}
                              </text>
                            </g>
                          ))}
                        </>
                      );
                    })()}
                  </svg>
                </div>
              ) : (
                <div className={styles.chartBox}>
                  <svg
                    className={styles.chartSvg}
                    viewBox="0 0 360 194"
                    role="img"
                    aria-label="문항 번호별 난이도 및 소요시간 흐름 차트"
                  >
                    {[0.25, 0.5, 0.75, 1].map((ratio, idx) => {
                      const y = 152 - ratio * 120;
                      const labelVal =
                        flowMode === "minutes"
                          ? `${Math.round(maxFlowVal * ratio * 10) / 10}분`
                          : `${Math.round(1 + ratio * 4)}`;
                      return (
                        <g key={idx}>
                          <line x1={34} y1={y} x2={348} y2={y} stroke="#cbd5e1" strokeDasharray="3 3" strokeWidth="1" />
                          <text x={28} y={y + 3} textAnchor="end" fontSize="9.5" fill="#64748b">
                            {labelVal}
                          </text>
                        </g>
                      );
                    })}
                    <line x1={34} y1={152} x2={348} y2={152} stroke="#94a3b8" strokeWidth="1" />
                    {(() => {
                      const n = flowPoints.length;
                      if (!n) return null;
                      const pts = flowPoints.map((p, idx) => {
                        const x = n === 1 ? 190 : 48 + (idx * 288) / (n - 1);
                        const val = flowMode === "minutes" ? p.estimatedMinutes : p.difficulty;
                        const y = 152 - (val / maxFlowVal) * 120;
                        const dotColor = p.matchedDocumentId
                          ? sourceColorMap.get(p.matchedDocumentId) || accentPrimary
                          : p.difficulty >= 4
                            ? accentSecondary
                            : "#94a3b8";
                        return { p, x, y, val, dotColor };
                      });
                      const linePath = pts
                        .map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
                        .join(" ");
                      const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} 152 L ${pts[0].x.toFixed(1)} 152 Z`;

                      return (
                        <>
                          <path d={areaPath} fill={accentPrimary} fillOpacity="0.14" />
                          <path d={linePath} fill="none" stroke={accentPrimary} strokeWidth="2.2" />
                          {pts.map((pt, idx) => {
                            const showLabel = n <= 12 || idx % Math.ceil(n / 10) === 0 || idx === n - 1;
                            const isPicked = drillFilter.kind === "problem" && drillFilter.problemId === pt.p.id;
                            return (
                              <g
                                key={pt.p.id}
                                className={styles.clickableSvg}
                                onClick={() =>
                                  setDrillFilter(curr =>
                                    curr.kind === "problem" && curr.problemId === pt.p.id
                                      ? { kind: "all" }
                                      : { kind: "problem", problemId: pt.p.id, label: `${pt.p.number}번` }
                                  )
                                }
                              >
                                <circle
                                  cx={pt.x}
                                  cy={pt.y}
                                  r={isPicked ? 7 : pt.p.difficulty >= 5 ? 5.5 : 4.2}
                                  fill={pt.dotColor}
                                  stroke="#ffffff"
                                  strokeWidth="1.6"
                                />
                                {pt.p.difficulty >= 5 && (
                                  <text
                                    x={pt.x}
                                    y={pt.y - 9}
                                    textAnchor="middle"
                                    fontSize="9.5"
                                    fontWeight="900"
                                    fill={accentSecondary}
                                  >
                                    {pt.p.number}번
                                  </text>
                                )}
                                {showLabel && (
                                  <text x={pt.x} y={168} textAnchor="middle" fontSize="9.5" fill="#475569">
                                    {pt.p.number}
                                  </text>
                                )}
                              </g>
                            );
                          })}
                        </>
                      );
                    })()}
                  </svg>
                  <div className={styles.legendRow}>
                    <span>
                      예상 총 소요: <strong>{report.summary.estimatedTotalMinutes}분</strong>
                    </span>
                    <span>
                      고난도(4~5): <strong>{report.summary.hardProblemCount}문항</strong>
                    </span>
                  </div>
                </div>
              )}
            </section>

            {/* SECTION 03: Library Source Linkage Donut Chart */}
            <section className={styles.card}>
              {renderSectionHeader(
                "03",
                "라이브러리 교재·자료 연계율",
                hasLibraryDocs
                  ? "조각을 클릭하면 해당 자료와 매칭된 문항만 모아봅니다."
                  : "커스텀 라이브러리에 자료를 넣으면 연계 분석이 자동 활성화됩니다.",
                hasLibraryDocs ? (
                  <div className={styles.miniToggle}>
                    <button
                      type="button"
                      className={sourceMetric === "points" ? styles.miniToggleActive : ""}
                      onClick={() => setSourceMetric("points")}
                    >
                      배점 기준
                    </button>
                    <button
                      type="button"
                      className={sourceMetric === "count" ? styles.miniToggleActive : ""}
                      onClick={() => setSourceMetric("count")}
                    >
                      문항수
                    </button>
                  </div>
                ) : null
              )}

              {!hasLibraryDocs ? (
                <div className={styles.emptyLibraryBox}>
                  <strong>현재 등록된 라이브러리 자료가 0건입니다</strong>
                  학교 부교재, 시중 문제집, 전년도 기출 PDF를 라이브러리에 업로드하면 이 영역에 교재별 연계율
                  도넛 차트와 유사 문항 대조 결과가 자동으로 표시됩니다.
                  {onOpenLibrary && (
                    <div style={{ marginTop: 10 }}>
                      <button
                        type="button"
                        className={`${styles.actionBtn} ${styles.actionBtnPrimary}`}
                        onClick={onOpenLibrary}
                      >
                        라이브러리에 자료 올리기 →
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
                    <svg
                      width="156"
                      height="156"
                      viewBox="0 0 160 160"
                      role="img"
                      aria-label="라이브러리 교재별 연계 비율 도넛 차트"
                    >
                      {donutSegments.map(seg => (
                        <path
                          key={seg.documentId}
                          d={buildDonutArcPath(80, 80, 72, 42, seg.start, seg.end)}
                          fill={seg.color}
                          stroke={isEditorial ? "#f5f3ec" : "#ffffff"}
                          strokeWidth="2"
                          className={styles.clickableSvg}
                          onClick={() =>
                            setDrillFilter(curr =>
                              curr.kind === "source" && curr.documentId === seg.documentId
                                ? { kind: "all" }
                                : { kind: "source", documentId: seg.documentId, label: seg.documentTitle }
                            )
                          }
                        />
                      ))}
                      <text x="80" y="75" textAnchor="middle" fontSize="10" fontWeight="700" fill="#64748b">
                        전체 연계율
                      </text>
                      <text x="80" y="95" textAnchor="middle" fontSize="18" fontWeight="900" fill="#0f172a">
                        {sourceMetric === "points"
                          ? `${report.summary.linkedPointsPct}%`
                          : `${report.summary.linkedProblemPct}%`}
                      </text>
                    </svg>

                    <div style={{ flex: 1, minWidth: 140, display: "flex", flexDirection: "column", gap: 6 }}>
                      {report.sourceSlices.map(slice => {
                        const pct = sourceMetric === "points" ? slice.pointsPct : slice.problemPct;
                        const active = drillFilter.kind === "source" && drillFilter.documentId === slice.documentId;
                        return (
                          <button
                            key={slice.documentId}
                            type="button"
                            className={`${styles.legendItem} ${active ? styles.legendItemActive : ""}`}
                            style={{ justifyContent: "space-between", width: "100%" }}
                            onClick={() =>
                              setDrillFilter(curr =>
                                curr.kind === "source" && curr.documentId === slice.documentId
                                  ? { kind: "all" }
                                  : { kind: "source", documentId: slice.documentId, label: slice.documentTitle }
                              )
                            }
                          >
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                              <span
                                className={styles.legendDot}
                                style={{ background: sourceColorMap.get(slice.documentId) || slice.color }}
                              />
                              <span
                                style={{
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                  maxWidth: 135,
                                }}
                              >
                                {slice.documentTitle}
                              </span>
                            </span>
                            <strong>{pct}%</strong>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </section>
          </div>

          <footer className={styles.pageFooter}>
            <span>{report.title} · {report.academyName}</span>
            <span>Page 1 / {totalPages}</span>
          </footer>
        </div>
        </div>
        </div>

        {/* ==================== PAGE 2: Section 04 (DNA & Strategy) + Section 05 (Transform & Action) ==================== */}
        <div className={styles.pageBlock}>
          <div className={styles.pageControlBar} data-export-hide="true">
            <span className={styles.pageTag}>
              <span className={styles.pageTagNum}>Page 2 / {totalPages}</span>
              시험지 DNA 6축 · 변형 강도 · 등급별 대비 전략
            </span>
            <button
              type="button"
              className={styles.actionBtn}
              disabled={exporting || Boolean(exportingPageKey)}
              onClick={() => void handleExportSinglePage("page-2", "p2_DNA_대비전략")}
            >
              <Download size={12} /> {exportingPageKey === "page-2" ? "저장 중..." : "2페이지 PNG 저장"}
            </button>
          </div>
          <div
            data-analysis-page="page-2"
            data-page-slug="DNA_및_대비전략"
            className={`${styles.reportCanvas} ${styles.pageSheet} ${isEditorial ? styles.themeEditorial : styles.themeMint}`}
          >
            <div className={styles.runningHeader}>
              <span className={styles.runningHeaderTitle}>
                <strong>{report.title}</strong>
                <span className={styles.runningHeaderSub}>· DNA 프로파일 & 대비 전략</span>
              </span>
              <span>Page 2 / {totalPages}</span>
            </div>

            <div className={styles.sectionsStack}>
              {/* SECTION 04: Exam DNA 6-Axis Radar + Strategy Summary */}
          <section className={styles.card}>
            {renderSectionHeader(
              "04",
              "시험지 DNA 6축 프로파일 및 등급별 공략 전략",
              report.previousSchoolDna && report.previousSchoolLabel
                ? `점선 오버레이: ${report.previousSchoolLabel} 기출과 비교`
                : "계산량·사고력·도형·조건 복합도·시간 압박·교재 연계도 6대 지표"
            )}
            <div className={styles.splitInnerReverse}>
              {/* 6-Axis Radar Chart SVG */}
              <div className={styles.chartBox} style={{ display: "flex", justifyContent: "center" }}>
                <svg
                  className={styles.chartSvg}
                  style={{ maxWidth: 300 }}
                  viewBox="0 0 280 245"
                  role="img"
                  aria-label="시험지 DNA 6축 레이더 차트"
                >
                  {[0.25, 0.5, 0.75, 1].map(ring => {
                    const ringPts = DNA_AXES.map((_, i) => {
                      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / DNA_AXES.length;
                      const pt = polarToCartesian(radarCx, radarCy, radarR * ring, angle);
                      return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
                    }).join(" ");
                    return (
                      <polygon
                        key={ring}
                        points={ringPts}
                        fill="none"
                        stroke="#cbd5e1"
                        strokeWidth={ring === 1 ? "1.3" : "0.9"}
                      />
                    );
                  })}

                  {DNA_AXES.map((axis, i) => {
                    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / DNA_AXES.length;
                    const outer = polarToCartesian(radarCx, radarCy, radarR, angle);
                    const lbl = polarToCartesian(radarCx, radarCy, radarR + 22, angle);
                    const score = report.dna[axis.key];
                    return (
                      <g key={axis.key}>
                        <line x1={radarCx} y1={radarCy} x2={outer.x} y2={outer.y} stroke="#cbd5e1" strokeWidth="1" />
                        <text x={lbl.x} y={lbl.y - 2} textAnchor="middle" fontSize="10.5" fontWeight="800" fill="#1e293b">
                          {axis.label}
                        </text>
                        <text x={lbl.x} y={lbl.y + 11} textAnchor="middle" fontSize="10" fontWeight="700" fill={accentPrimary}>
                          {score}
                        </text>
                      </g>
                    );
                  })}

                  {report.previousSchoolDna && (
                    <polygon
                      points={buildRadarPolygon(report.previousSchoolDna)}
                      fill="none"
                      stroke="#64748b"
                      strokeWidth="1.8"
                      strokeDasharray="4 3"
                    />
                  )}

                  <polygon
                    points={buildRadarPolygon(report.dna)}
                    fill={accentPrimary}
                    fillOpacity="0.24"
                    stroke={accentPrimary}
                    strokeWidth="2.4"
                  />

                  {DNA_AXES.map((axis, i) => {
                    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / DNA_AXES.length;
                    const ratio = Math.max(0.08, Math.min(1, (report.dna[axis.key] || 0) / 100));
                    const pt = polarToCartesian(radarCx, radarCy, radarR * ratio, angle);
                    return (
                      <circle
                        key={`pt-${axis.key}`}
                        cx={pt.x}
                        cy={pt.y}
                        r="3.8"
                        fill={accentSecondary}
                        stroke="#ffffff"
                        strokeWidth="1.5"
                      />
                    );
                  })}
                </svg>
              </div>

              <div className={styles.strategyGrid}>
                <div className={styles.strategyItem}>
                  <strong>📌 출제 성향 & 총평</strong>
                  {report.narrative.overallReview}
                </div>
                <div className={styles.strategyItem}>
                  <strong>⏱ 시간 안배 전략</strong>
                  {report.narrative.timeStrategy}
                </div>
                <div className={styles.strategyItem}>
                  <strong>🏆 1등급 / 2~3등급 대비 포인트</strong>
                  <div>• 1등급: {report.narrative.grade1Strategy}</div>
                  <div style={{ marginTop: 4 }}>• 2~3등급: {report.narrative.grade23Strategy}</div>
                </div>
              </div>
            </div>
          </section>

          {/* SECTION 05: Source × Transformation Depth + Action Plan */}
          <section className={styles.card}>
            {renderSectionHeader(
              "05",
              "교재별 변형 강도 분석 및 다음 시험 대비 처방",
              "쌍둥이(숫자 변형) · 조건·표현 변형 · 아이디어 응용 단계별 분포"
            )}
            <div className={styles.splitInner}>
              <div>
                <ul className={styles.kpiList}>
                  <li className={styles.kpiBullet}>
                    <span>• 쌍둥이·숫자 변형</span>
                    <strong>{transformTotals.twin}문항</strong>
                  </li>
                  <li className={styles.kpiBullet}>
                    <span>• 조건·표현 변형</span>
                    <strong>{transformTotals.modified}문항</strong>
                  </li>
                  <li className={styles.kpiBullet}>
                    <span>• 아이디어 응용</span>
                    <strong>{transformTotals.applied}문항</strong>
                  </li>
                  <li className={styles.kpiBullet}>
                    <span>• 자체·신유형(미매칭)</span>
                    <strong>{transformTotals.none}문항</strong>
                  </li>
                </ul>
                <div className={styles.strategyItem} style={{ marginTop: 10 }}>
                  <strong>🧭 다음 시험 직보·수업 처방</strong>
                  <ol className={styles.actionPlanList}>
                    {report.narrative.nextExamActionPlan.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </div>
              </div>

              {linkedSlicesOnly.length === 0 ? (
                <div className={styles.emptyLibraryBox}>
                  <strong>변형 강도를 비교할 매칭 교재가 아직 없습니다</strong>
                  라이브러리에 학교 부교재나 문제집을 추가하고 다시 분석하면, 교재별로 숫자 변형인지 조건
                  변형인지 누적 막대로 표시됩니다.
                </div>
              ) : (
                <div className={styles.chartBox}>
                  <svg
                    className={styles.chartSvg}
                    viewBox={`0 0 410 ${Math.max(130, linkedSlicesOnly.length * 40 + 42)}`}
                    role="img"
                    aria-label="교재별 변형 강도 누적 막대 그래프"
                  >
                    {(() => {
                      const maxCnt = Math.max(1, ...linkedSlicesOnly.map(s => s.problemCount));
                      return linkedSlicesOnly.map((s, idx) => {
                        const y = 14 + idx * 38;
                        const x0 = 122;
                        const maxW = 228;
                        const wTwin = (s.twinCount / maxCnt) * maxW;
                        const wMod = (s.modifiedCount / maxCnt) * maxW;
                        const wApp = (s.appliedCount / maxCnt) * maxW;
                        const title = s.documentTitle.length > 11 ? `${s.documentTitle.slice(0, 11)}…` : s.documentTitle;
                        return (
                          <g
                            key={s.documentId}
                            className={styles.clickableSvg}
                            onClick={() =>
                              setDrillFilter({
                                kind: "source",
                                documentId: s.documentId,
                                label: s.documentTitle,
                              })
                            }
                          >
                            <text x={x0 - 8} y={y + 15} textAnchor="end" fontSize="11" fontWeight="700" fill="#1e293b">
                              {title}
                            </text>
                            <rect
                              x={x0}
                              y={y + 2}
                              width={maxW}
                              height={20}
                              rx={isEditorial ? 2 : 7}
                              fill="rgba(148,163,184,0.16)"
                            />
                            {wTwin > 0 && (
                              <rect
                                x={x0}
                                y={y + 2}
                                width={wTwin}
                                height={20}
                                rx={isEditorial ? 2 : 6}
                                fill={accentPrimary}
                              />
                            )}
                            {wMod > 0 && (
                              <rect
                                x={x0 + wTwin}
                                y={y + 2}
                                width={wMod}
                                height={20}
                                rx={isEditorial ? 1 : 4}
                                fill={accentSecondary}
                              />
                            )}
                            {wApp > 0 && (
                              <rect
                                x={x0 + wTwin + wMod}
                                y={y + 2}
                                width={wApp}
                                height={20}
                                rx={isEditorial ? 2 : 6}
                                fill={accentSoft}
                              />
                            )}
                            <text
                              x={x0 + wTwin + wMod + wApp + 6}
                              y={y + 16}
                              fontSize="11"
                              fontWeight="800"
                              fill="#0f172a"
                            >
                              {s.problemCount}문항
                            </text>
                          </g>
                        );
                      });
                    })()}
                    <g transform={`translate(122, ${linkedSlicesOnly.length * 38 + 20})`}>
                      <rect x={0} y={-8} width={10} height={10} rx={2} fill={accentPrimary} />
                      <text x={14} y={1} fontSize="10.5" fill="#475569">
                        쌍둥이·숫자변형
                      </text>
                      <rect x={102} y={-8} width={10} height={10} rx={2} fill={accentSecondary} />
                      <text x={116} y={1} fontSize="10.5" fill="#475569">
                        조건·표현변형
                      </text>
                      <rect x={198} y={-8} width={10} height={10} rx={2} fill={accentSoft} />
                      <text x={212} y={1} fontSize="10.5" fill="#475569">
                        아이디어응용
                      </text>
                    </g>
                  </svg>
                </div>
              )}
            </div>
          </section>
            </div>

            <footer className={styles.pageFooter}>
              <span>{report.title} · {report.academyName}</span>
              <span>Page 2 / {totalPages}</span>
            </footer>
          </div>
        </div>

        {/* ==================== PAGE 3+: Section 06 (Problem-by-Problem Evidence, 4 per page) ==================== */}
        {problemPages.map((pageProblems, chunkIdx) => {
          const pageNumber = 3 + chunkIdx;
          const pageKey = `page-${pageNumber}`;
          const firstNum = pageProblems[0]?.number;
          const lastNum = pageProblems[pageProblems.length - 1]?.number;
          const rangeLabel =
            pageProblems.length > 0
              ? firstNum === lastNum
                ? `${firstNum}번`
                : `${firstNum}~${lastNum}번`
              : "없음";
          const fileSlug = `문항대조_${rangeLabel.replace(/[^0-9a-zA-Z가-힣~-]/g, "")}`;

          return (
            <div key={pageKey} className={styles.pageBlock}>
              <div className={styles.pageControlBar} data-export-hide="true">
                <span className={styles.pageTag}>
                  <span className={styles.pageTagNum}>Page {pageNumber} / {totalPages}</span>
                  문항별 근거 대조 ({rangeLabel})
                </span>
                <button
                  type="button"
                  className={styles.actionBtn}
                  disabled={exporting || Boolean(exportingPageKey)}
                  onClick={() => void handleExportSinglePage(pageKey, `p${pageNumber}_${fileSlug}`)}
                >
                  <Download size={12} /> {exportingPageKey === pageKey ? "저장 중..." : `${pageNumber}페이지 PNG 저장`}
                </button>
              </div>
              <div
                data-analysis-page={pageKey}
                data-page-slug={fileSlug}
                className={`${styles.reportCanvas} ${styles.pageSheet} ${isEditorial ? styles.themeEditorial : styles.themeMint}`}
              >
                <div className={styles.runningHeader}>
                  <span className={styles.runningHeaderTitle}>
                    <strong>{report.title}</strong>
                    <span className={styles.runningHeaderSub}>· 문항별 근거 대조 ({rangeLabel})</span>
                  </span>
                  <span>Page {pageNumber} / {totalPages}</span>
                </div>

                <div className={styles.sectionsStack}>
                  <section className={styles.card}>
                    {renderSectionHeader(
                      "06",
                      `문항별 근거 대조 매트릭스 (${rangeLabel} · 전체 ${filteredProblems.length}/${report.problems.length}문항)`,
                      chunkIdx === 0
                        ? "위 그래프의 단원·교재·문항을 클릭하면 해당 문항의 원본·변형 근거를 즉시 대조할 수 있습니다."
                        : `문항별 출제 개념·변형 분석·풀이 전략 (${chunkIdx + 1}/${problemPages.length})`
                    )}

                    {chunkIdx === 0 && (
                      <div className={styles.filterBar} data-export-hide="true">
                        <button
                          type="button"
                          className={`${styles.filterChip} ${drillFilter.kind === "all" ? styles.filterChipActive : ""}`}
                          onClick={() => setDrillFilter({ kind: "all" })}
                        >
                          전체 ({report.problems.length})
                        </button>
                        <button
                          type="button"
                          className={`${styles.filterChip} ${drillFilter.kind === "linked" ? styles.filterChipActive : ""}`}
                          onClick={() => setDrillFilter({ kind: "linked" })}
                        >
                          라이브러리 연계 ({report.summary.linkedProblemCount})
                        </button>
                        <button
                          type="button"
                          className={`${styles.filterChip} ${drillFilter.kind === "hard" ? styles.filterChipActive : ""}`}
                          onClick={() => setDrillFilter({ kind: "hard" })}
                        >
                          고난도·킬러 ({report.summary.hardProblemCount})
                        </button>
                        {(drillFilter.kind === "source" || drillFilter.kind === "unit" || drillFilter.kind === "problem") && (
                          <button
                            type="button"
                            className={`${styles.filterChip} ${styles.filterChipActive}`}
                            onClick={() => setDrillFilter({ kind: "all" })}
                            style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                          >
                            <Filter size={11} />
                            {drillFilter.kind === "source"
                              ? `자료: ${drillFilter.label}`
                              : drillFilter.kind === "unit"
                                ? `단원: ${drillFilter.unit}`
                                : `문항: ${drillFilter.label}`}
                            <X size={11} />
                          </button>
                        )}
                      </div>
                    )}

                    {pageProblems.length === 0 ? (
                      <div className={styles.emptyLibraryBox}>
                        <strong>선택한 조건에 해당하는 문항이 없습니다.</strong>
                        상단 필터를 &lsquo;전체&rsquo;로 변경해 모든 문항을 확인하세요.
                      </div>
                    ) : (
                      <div className={styles.compareList}>
                        {pageProblems.map(prob => {
                          const isMatched = Boolean(prob.matchedDocumentId && prob.transformLevel !== "none");
                          return (
                            <div key={prob.id} className={styles.compareCard}>
                              <div className={styles.compareHead}>
                                <div className={styles.compareBadges}>
                                  <strong style={{ fontSize: 13.5, color: "#0f172a" }}>{prob.number}번</strong>
                                  <span
                                    className={styles.badgePill}
                                    style={{ background: "#f1f5f9", color: "#334155" }}
                                  >
                                    {prob.questionType} · {prob.pointsLabel}
                                  </span>
                                  <span
                                    className={styles.badgePill}
                                    style={{ background: "#e0f2fe", color: "#0369a1" }}
                                  >
                                    {prob.unit}
                                  </span>
                                  <span
                                    className={styles.badgePill}
                                    style={{
                                      background: prob.difficulty >= 4 ? "#fee2e2" : prob.difficulty === 3 ? "#fef3c7" : "#dcfce7",
                                      color: prob.difficulty >= 4 ? "#b91c1c" : prob.difficulty === 3 ? "#92400e" : "#166534",
                                    }}
                                  >
                                    난이도 {prob.difficulty}/5 ({prob.estimatedMinutes}분)
                                  </span>
                                  <span
                                    className={styles.badgePill}
                                    style={{
                                      background: isMatched ? "#dbeafe" : "#f1f5f9",
                                      color: isMatched ? "#1d4ed8" : "#64748b",
                                    }}
                                  >
                                    {TRANSFORM_LEVEL_LABELS[prob.transformLevel]}
                                    {isMatched ? ` · 유사도 ${prob.similarityScore}%` : ""}
                                  </span>
                                </div>

                                {onSpawnVariantFromProblem && (
                                  <button
                                    type="button"
                                    className={styles.actionBtn}
                                    data-export-hide="true"
                                    onClick={() => onSpawnVariantFromProblem(prob)}
                                  >
                                    <Sparkles size={12} /> 유사 변형 출제
                                  </button>
                                )}
                              </div>

                              <div className={styles.compareCols}>
                                <div className={styles.compareColBox}>
                                  <div className={styles.compareColTitle}>
                                    <span>시험지 OCR 문항</span>
                                    <span>핵심: {prob.coreConcept}</span>
                                  </div>
                                  <TypingMath text={prob.question} />
                                  {prob.boxContent && (
                                    <div
                                      style={{
                                        marginTop: 6,
                                        padding: "6px 8px",
                                        background: "#ffffff",
                                        border: "1px solid #cbd5e1",
                                        borderRadius: 6,
                                      }}
                                    >
                                      <TypingMath text={prob.boxContent} />
                                    </div>
                                  )}
                                  {prob.figure && <img src={prob.figure} alt="시험지 문항 그림" className={styles.compareThumb} />}
                                </div>

                                <div
                                  className={`${styles.compareColBox} ${isMatched ? styles.compareColBoxMatched : ""}`}
                                >
                                  <div className={styles.compareColTitle}>
                                    <span>
                                      {isMatched
                                        ? `매칭 자료: ${prob.matchedDocumentTitle} ${prob.matchedProblemNumber}번${
                                            prob.matchedSourcePage ? ` (p.${prob.matchedSourcePage})` : ""
                                          }`
                                        : "라이브러리 매칭 결과"}
                                    </span>
                                  </div>
                                  {isMatched && prob.matchedProblemQuestion ? (
                                    <>
                                      <TypingMath text={prob.matchedProblemQuestion} />
                                      {prob.matchedProblemFigure && (
                                        <img
                                          src={prob.matchedProblemFigure}
                                          alt="라이브러리 원본 그림"
                                          className={styles.compareThumb}
                                        />
                                      )}
                                      <div style={{ marginTop: 8, fontSize: 11.5, color: "#1d4ed8", fontWeight: 700 }}>
                                        ✦ 변형 분석: {prob.transformNote}
                                      </div>
                                    </>
                                  ) : (
                                    <div style={{ color: "#64748b" }}>{prob.transformNote}</div>
                                  )}
                                </div>
                              </div>

                              <div className={styles.compareMetaFoot}>
                                <div>
                                  <strong>풀이 전략:</strong> {prob.solvingStrategy}
                                </div>
                                <div>
                                  <strong>실수·함정 포인트:</strong> {prob.trapPoint}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                </div>

                <footer className={styles.pageFooter}>
                  <span>{report.title} · {report.academyName}</span>
                  <span>Page {pageNumber} / {totalPages}</span>
                </footer>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
