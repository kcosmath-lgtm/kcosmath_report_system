export type { ReportSaveBatch } from "./supabase-report-storage";
import type { ReportSaveBatch } from "./supabase-report-storage";

export function usesLocalStorage(): boolean {
  if (process.env.NODE_ENV !== "production") return true;
  if (typeof window === "undefined") return false;
  const host = window.location.hostname;
  return host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
    host === "[::1]" || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
}

async function storage() {
  // Never initialize the Supabase client in local mode, even with real keys in .env.local.
  return usesLocalStorage() ? import("./indexeddb-report-storage") : import("./supabase-report-storage");
}

export async function loadStudents() { return (await storage()).loadStudents(); }
export async function loadProgress(studentId: string) { return (await storage()).loadProgress(studentId); }
export async function loadClassBooks(classId: string) { return (await storage()).loadClassBooks(classId); }
export async function manageClassBook(action: 'save' | 'delete' | 'assign', book: import('../types/progress').ClassBook, ids: string[] = []) { const value = await (await storage()).manageClassBook(action, book, ids); recordsChanged(); return value; }
export async function saveProgressBooks(books: import('../types/progress').ProgressBook[]) { const value = await (await storage()).saveProgressBooks(books); recordsChanged(); return value; }
export async function saveProgressBatch(items: { book: import('../types/progress').ProgressBook; entry: import('../types/progress').ProgressEntry }[]) { const value = await (await storage()).saveProgressBatch(items); recordsChanged(); return value; }
export async function saveProgress(book: import('../types/progress').ProgressBook, entry?: import('../types/progress').ProgressEntry) { const value = await (await storage()).saveProgress(book, entry); recordsChanged(); return value; }
export async function updateStudent(id: string, name: string, grade: string, version: number) { const value = await (await storage()).updateStudent(id, name, grade, version); rosterChanged(); return value; }
export async function loadStudentDaily(month: string) { return (await storage()).loadStudentDaily(month); }
export async function saveStudentDaily(items: import('../types/student-daily').StudentDailySave[]) { const value = await (await storage()).saveStudentDaily(items); recordsChanged(); return value; }
export const STORAGE_TAB_ID =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function isSameTabBroadcast(data: unknown): boolean {
  return typeof data === "object" && data !== null && (data as { source?: unknown }).source === STORAGE_TAB_ID;
}

export async function addClass(name: string) { const value = await (await storage()).addClass(name); rosterChanged(); return value; }
export async function addStudent(classId: string, name: string, grade: string) { const value = await (await storage()).addStudent(classId, name, grade); rosterChanged(); return value; }
export async function archiveStudent(id: string, version: number) { const value = await (await storage()).archiveStudent(id, version); rosterChanged(); return value; }
export async function deleteStudent(id: string) { const value = await (await storage()).deleteStudent(id); rosterChanged(); return value; }
export async function deleteClass(id: string) { const value = await (await storage()).deleteClass(id); rosterChanged(); return value; }
export async function loadReportDay(date: string) { return (await storage()).loadReportDay(date); }
export async function saveReportBatch(batch: ReportSaveBatch) { return (await storage()).saveReportBatch(batch); }
export async function loadWrongAnswers(month: string) { return (await storage()).loadWrongAnswers(month); }
export async function loadWrongAnswerRange(start: string, end: string, studentIds: string[]) { return (await storage()).loadWrongAnswerRange(start, end, studentIds); }
export async function saveWrongAnswer(record: import("../types/wrong-answer").WrongAnswerRecord) { const value = await (await storage()).saveWrongAnswer(record); recordsChanged(); return value; }
export async function loadHandoffs(month: string): Promise<import("../types/handoff").HandoffRecord[]> { return (await storage()).loadHandoffs(month); }
export async function addHandoff(record: import("../types/handoff").HandoffRecord) { return (await storage()).addHandoff(record); }
export async function deleteHandoff(id: string) { return (await storage()).deleteHandoff(id); }
export async function loadDefaultImportExamTitle(): Promise<string> { return (await storage()).loadDefaultImportExamTitle(); }
export async function saveDefaultImportExamTitle(title: string): Promise<string> { return (await storage()).saveDefaultImportExamTitle(title); }
export async function loadWinterPlanners(start: string, end: string, studentIds: string[]): Promise<import("../app/report/new/winter-planner").WinterPlannerStore> { return (await storage()).loadWinterPlanners(start, end, studentIds); }
export async function saveWinterPlanner(studentId: string, recordDate: string, data: import("../app/report/new/winter-planner").WinterPlannerData): Promise<import("../app/report/new/winter-planner").WinterPlannerData> { return (await storage()).saveWinterPlanner(studentId, recordDate, data); }

function rosterChanged() {
  if (typeof window === "undefined") return;
  if (typeof window.dispatchEvent === "function") window.dispatchEvent(new Event("cosmath-roster-changed"));
  if (typeof BroadcastChannel !== "undefined") {
    try { const channel = new BroadcastChannel("cosmath-roster"); channel.postMessage({ type: "changed", source: STORAGE_TAB_ID }); channel.close(); } catch { /* ignore */ }
  }
}

function recordsChanged() {
  if (typeof window === "undefined") return;
  if (typeof window.dispatchEvent === "function") window.dispatchEvent(new Event("cosmath-records-changed"));
  if (typeof BroadcastChannel !== "undefined") {
    try { const channel = new BroadcastChannel("cosmath-records"); channel.postMessage({ type: "changed", source: STORAGE_TAB_ID }); channel.close(); } catch { /* ignore */ }
  }
}
