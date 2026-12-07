"use client";

import { supabase } from "./supabase";
import { classifyMathProblemMeta } from "./math-geometry-engine";
import { extractMathKeywords, buildConceptSummary } from "./exam-analyzer";
import type { ExamProblem } from "./typing-model";
import type {
  ExamAnalysisReportData,
  LibraryCategory,
  LibraryDocument,
  LibraryProblem,
  LibrarySourceOrigin,
} from "../types/exam-analysis";

const DB_NAME = "cosmath_studio_library_db";
const DB_VERSION = 1;
const STORE_LIBRARY = "library_docs";
const STORE_ANALYSES = "exam_analyses";
const LOCAL_LIBRARY_FALLBACK_KEY = "cosmath:studio-library-docs:v1";
const LOCAL_ANALYSES_FALLBACK_KEY = "cosmath:exam-analyses:v1";

function openLibraryDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_LIBRARY)) {
          db.createObjectStore(STORE_LIBRARY, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORE_ANALYSES)) {
          db.createObjectStore(STORE_ANALYSES, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[] | null> {
  const db = await openLibraryDb();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut<T>(storeName: string, item: T): Promise<boolean> {
  const db = await openLibraryDb();
  if (!db) return false;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(item);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbDelete(storeName: string, id: string): Promise<boolean> {
  const db = await openLibraryDb();
  if (!db) return false;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function readLocalFallback<T>(key: string): T[] {
  try {
    if (typeof window === "undefined") return [];
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalFallback<T>(key: string, items: T[]): void {
  try {
    if (typeof window === "undefined") return;
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore localStorage quota overflow; IndexedDB is primary store
  }
}

function mergeByIdNewest<T extends { id: string; updatedAt?: string; createdAt?: string }>(
  primary: T[],
  secondary: T[]
): T[] {
  const map = new Map<string, T>();
  for (const item of [...secondary, ...primary]) {
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
    } else {
      const nextTime = Date.parse(item.updatedAt || item.createdAt || "") || 0;
      const prevTime = Date.parse(existing.updatedAt || existing.createdAt || "") || 0;
      if (nextTime >= prevTime) map.set(item.id, item);
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    const ta = Date.parse(a.updatedAt || a.createdAt || "") || 0;
    const tb = Date.parse(b.updatedAt || b.createdAt || "") || 0;
    return tb - ta;
  });
}

export async function loadLibraryDocuments(): Promise<LibraryDocument[]> {
  const localFromIdb = await idbGetAll<LibraryDocument>(STORE_LIBRARY);
  const localDocs = localFromIdb ?? readLocalFallback<LibraryDocument>(LOCAL_LIBRARY_FALLBACK_KEY);

  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
      return mergeByIdNewest(localDocs, []);
    }
    const { data, error } = await supabase
      .from("cosmath_studio_library_docs")
      .select("payload")
      .order("updated_at", { ascending: false })
      .limit(100);
    if (!error && Array.isArray(data)) {
      const remoteDocs = data
        .map(row => row.payload as LibraryDocument)
        .filter(doc => Boolean(doc && typeof doc.id === "string"));
      return mergeByIdNewest(remoteDocs, localDocs);
    }
  } catch {
    // Table may not be migrated yet; use local store seamlessly
  }
  return mergeByIdNewest(localDocs, []);
}

export async function saveLibraryDocument(doc: LibraryDocument): Promise<LibraryDocument> {
  const now = new Date().toISOString();
  const normalized: LibraryDocument = {
    ...doc,
    problemCount: doc.problems.length,
    updatedAt: now,
    createdAt: doc.createdAt || now,
  };

  const savedIdb = await idbPut(STORE_LIBRARY, normalized);
  if (!savedIdb) {
    const current = readLocalFallback<LibraryDocument>(LOCAL_LIBRARY_FALLBACK_KEY);
    writeLocalFallback(
      LOCAL_LIBRARY_FALLBACK_KEY,
      [normalized, ...current.filter(item => item.id !== normalized.id)]
    );
  }

  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData.session) {
      await supabase.from("cosmath_studio_library_docs").upsert(
        {
          id: normalized.id,
          title: normalized.title.slice(0, 200),
          category: normalized.category,
          school_name: normalized.schoolName || null,
          exam_year: normalized.examYear || null,
          exam_term: normalized.examTerm || null,
          grade: normalized.grade || "고1",
          subject: normalized.subject || "공통수학",
          payload: normalized,
          updated_at: now,
        },
        { onConflict: "id" }
      );
    }
  } catch {
    // Graceful local-first fallback
  }

  return normalized;
}

export async function deleteLibraryDocument(id: string): Promise<void> {
  await idbDelete(STORE_LIBRARY, id);
  const current = readLocalFallback<LibraryDocument>(LOCAL_LIBRARY_FALLBACK_KEY);
  if (current.some(item => item.id === id)) {
    writeLocalFallback(
      LOCAL_LIBRARY_FALLBACK_KEY,
      current.filter(item => item.id !== id)
    );
  }
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData.session) {
      await supabase.from("cosmath_studio_library_docs").delete().eq("id", id);
    }
  } catch {
    // Ignore
  }
}

export async function loadSavedExamAnalyses(): Promise<ExamAnalysisReportData[]> {
  const localFromIdb = await idbGetAll<ExamAnalysisReportData>(STORE_ANALYSES);
  const localItems = localFromIdb ?? readLocalFallback<ExamAnalysisReportData>(LOCAL_ANALYSES_FALLBACK_KEY);

  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
      return mergeByIdNewest(localItems, []);
    }
    const { data, error } = await supabase
      .from("cosmath_exam_analyses")
      .select("payload")
      .order("updated_at", { ascending: false })
      .limit(50);
    if (!error && Array.isArray(data)) {
      const remoteItems = data
        .map(row => row.payload as ExamAnalysisReportData)
        .filter(item => Boolean(item && typeof item.id === "string"));
      return mergeByIdNewest(remoteItems, localItems);
    }
  } catch {
    // Graceful local-first fallback
  }
  return mergeByIdNewest(localItems, []);
}

export async function saveExamAnalysis(report: ExamAnalysisReportData): Promise<ExamAnalysisReportData> {
  const savedIdb = await idbPut(STORE_ANALYSES, report);
  if (!savedIdb) {
    const current = readLocalFallback<ExamAnalysisReportData>(LOCAL_ANALYSES_FALLBACK_KEY);
    writeLocalFallback(
      LOCAL_ANALYSES_FALLBACK_KEY,
      [report, ...current.filter(item => item.id !== report.id)]
    );
  }

  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData.session) {
      await supabase.from("cosmath_exam_analyses").upsert(
        {
          id: report.id,
          title: report.title.slice(0, 200),
          school_name: report.schoolName || "",
          exam_year: report.examYear || null,
          exam_term: report.examTerm || null,
          payload: report,
          updated_at: report.createdAt || new Date().toISOString(),
        },
        { onConflict: "id" }
      );
    }
  } catch {
    // Graceful local-first fallback
  }

  return report;
}

export async function deleteExamAnalysis(id: string): Promise<void> {
  await idbDelete(STORE_ANALYSES, id);
  const current = readLocalFallback<ExamAnalysisReportData>(LOCAL_ANALYSES_FALLBACK_KEY);
  if (current.some(item => item.id === id)) {
    writeLocalFallback(
      LOCAL_ANALYSES_FALLBACK_KEY,
      current.filter(item => item.id !== id)
    );
  }
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData.session) {
      await supabase.from("cosmath_exam_analyses").delete().eq("id", id);
    }
  } catch {
    // Ignore
  }
}

export function buildLibraryProblemsFromExtracted(params: {
  documentId: string;
  documentTitle: string;
  category: LibraryCategory;
  grade: string;
  subject: string;
  problems: Array<
    Pick<ExamProblem, "number" | "points" | "question" | "boxContent" | "choices" | "tables" | "figure" | "sourcePage"> & {
      unit?: string;
      answer?: string;
      solution?: string;
    }
  >;
}): LibraryProblem[] {
  const rawGrade = Number((params.grade || "").match(/[123]/)?.[0] || 1);
  const numericGrade = (rawGrade === 2 ? 2 : rawGrade === 3 ? 3 : 1) as 1 | 2 | 3;
  const now = new Date().toISOString();

  return params.problems.map((p, idx) => {
    const meta = classifyMathProblemMeta(p.question, p.boxContent || "", p.choices || [], numericGrade, params.subject);
    const difficultyNum: 1 | 2 | 3 | 4 | 5 =
      meta.difficulty === "킬러" ? 5 : meta.difficulty === "상" ? 4 : meta.difficulty === "중" ? 3 : 2;
    const unit = p.unit?.trim() || meta.unit || params.subject || "공통 단원";
    const keywords = extractMathKeywords(p.question, p.boxContent || "", p.choices || [], unit);
    const conceptSummary = buildConceptSummary(p.question, p.boxContent || "", unit, keywords);

    return {
      id: `${params.documentId}-p-${idx + 1}-${Math.random().toString(36).slice(2, 6)}`,
      documentId: params.documentId,
      documentTitle: params.documentTitle,
      category: params.category,
      number: p.number?.trim() || String(idx + 1),
      points: p.points || "",
      grade: params.grade || `고${meta.grade}`,
      subject: params.subject || meta.subject,
      unit,
      difficulty: difficultyNum,
      question: p.question,
      boxContent: p.boxContent || "",
      choices: Array.isArray(p.choices) ? p.choices : [],
      tables: p.tables,
      figure: p.figure,
      answer: p.answer || "",
      solution: p.solution || "",
      conceptSummary,
      keywords,
      sourcePage: p.sourcePage,
      createdAt: now,
    };
  });
}

export function toLibrarySourceOrigin(problem: LibraryProblem, doc?: LibraryDocument): LibrarySourceOrigin {
  const numericGrade = Number((problem.grade || "").match(/[123]/)?.[0] || 1);
  const diffLabel: "하" | "중" | "상" | "킬러" =
    problem.difficulty >= 5 ? "킬러" : problem.difficulty === 4 ? "상" : problem.difficulty === 3 ? "중" : "하";
  return {
    id: problem.id,
    tokenId: problem.id,
    documentId: problem.documentId,
    examTitle: problem.documentTitle,
    sourceLabel: `${problem.documentTitle} ${problem.number}번`,
    category: problem.category,
    year: doc?.examYear,
    grade: numericGrade,
    subject: problem.subject,
    number: problem.number,
    points: problem.points || (diffLabel === "상" || diffLabel === "킬러" ? "4점" : "3점"),
    difficulty: diffLabel,
    intent: problem.conceptSummary,
    unit: problem.unit,
    question: problem.question,
    boxContent: problem.boxContent,
    choices: problem.choices,
    answer: problem.answer,
    solution: problem.solution,
    figure: problem.figure,
    sourcePage: problem.sourcePage,
  };
}
