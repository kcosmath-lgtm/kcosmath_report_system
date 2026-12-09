import { supabase } from "./supabase";
import { validateProgress, type ProgressBook, type ProgressEntry, type ClassBook } from '../types/progress';

export async function loadClassBooks(classId: string): Promise<ClassBook[]> {
  const { data, error } = await supabase.from('cosmath_class_books').select('*').eq('class_id',classId).eq('archived',false).order('title');
  if (error) throw storageError(error);
  return (data ?? []) as ClassBook[];
}
export async function manageClassBook(action: 'save' | 'delete' | 'assign', book: ClassBook, studentIds: string[] = []): Promise<ClassBook | ProgressBook[]> {
  if (action === 'save') validateProgress({ ...book, student_id: '', states: {}, completed_page: 0 });
  const { data, error } = await supabase.rpc('cosmath_manage_class_book', { p_action: action, p_book: book, p_students: studentIds });
  if (error) throw storageError(error);
  return data as ClassBook | ProgressBook[];
}

export async function loadProgress(studentId: string) {
  const { data, error } = await supabase.from('cosmath_progress_books').select('*').eq('student_id', studentId).eq('archived',false).order('updated_at', { ascending: false });
  if (error) throw storageError(error);
  const books = (data ?? []) as ProgressBook[];
  const entries: ProgressEntry[] = [];
  if (books.length) for (let offset = 0; ; offset += 500) {
    const page = await supabase.from('cosmath_progress_entries').select('*').in('book_id', books.map(b => b.id)).order('record_date', { ascending: false }).order('created_at', { ascending: false }).order('id').range(offset, offset + 499);
    if (page.error) throw storageError(page.error);
    entries.push(...(page.data ?? []) as ProgressEntry[]);
    if ((page.data?.length ?? 0) < 500) break;
  }
  return { books, entries };
}
export async function saveProgress(book: ProgressBook, entry?: ProgressEntry) {
  validateProgress(book, entry);
  const { data, error } = await supabase.rpc('cosmath_save_progress', { p_book: book, p_entry: entry ?? null });
  if (error) throw storageError(error);
  return data as { book: ProgressBook; entry: ProgressEntry };
}
export async function saveProgressBooks(books: ProgressBook[]) {
  books.forEach(book => validateProgress(book));
  const { data, error } = await supabase.rpc('cosmath_add_progress_books', { p_books: books });
  if (error) throw storageError(error);
  return data as { book: ProgressBook; entry: ProgressEntry }[];
}
export async function saveProgressBatch(items: { book: ProgressBook; entry: ProgressEntry }[]) {
  items.forEach(item => validateProgress(item.book, item.entry));
  const { data, error } = await supabase.rpc('cosmath_save_progress_batch', { p_items: items });
  if (error) throw storageError(error);
  return data as { book: ProgressBook; entry: ProgressEntry }[];
}
import type { StudentGroup } from "../types/student";
import type { LessonRecord, ReportRecord } from "../types/report";
import type { WrongAnswerRecord } from "../types/wrong-answer";
import type { HandoffRecord } from "../types/handoff";
import { validateDailySave, type StudentDailyRecord, type StudentDailySave } from '../types/student-daily';
import {
  sanitizeWinterPlannerData,
  winterPlannerKey,
  type WinterPlannerData,
  type WinterPlannerStore,
} from '../app/report/new/winter-planner';

export async function loadStudentDaily(month: string): Promise<StudentDailyRecord[]> {
  const start = `${month}-01`, endDate = new Date(`${start}T00:00:00Z`);
  endDate.setUTCMonth(endDate.getUTCMonth() + 1);
  const rows: StudentDailyRecord[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.from('cosmath_student_daily_records').select('*')
      .gte('record_date', start).lt('record_date', endDate.toISOString().slice(0, 10)).order('id').range(offset, offset + 999);
    if (error) throw storageError(error);
    rows.push(...(data ?? []) as StudentDailyRecord[]);
    if ((data?.length ?? 0) < 1000) return rows;
  }
}
export async function saveStudentDaily(items: StudentDailySave[]): Promise<StudentDailySave[]> {
  items.forEach(validateDailySave);
  const { data, error } = await supabase.rpc('cosmath_save_student_daily', { p_items: items });
  if (error) throw storageError(error);
  return data as StudentDailySave[];
}

export function storageError(error: { message: string; code?: string }): Error {
  if (error.code === "PT409" || error.code === "40001" || error.code === "23505") {
    return new Error("다른 창에서 데이터가 변경되었거나 이미 등록되어 있습니다. 현재 작성 내용을 별도로 복사한 뒤 새로고침하여 다시 확인해 주세요.");
  }
  if (["42P01", "PGRST205", "PGRST202"].includes(error.code ?? "")) {
    return new Error("새 저장 구조가 아직 준비되지 않았습니다. Supabase에서 마이그레이션 SQL을 먼저 실행해 주세요.");
  }
  return new Error(`데이터를 처리하지 못했습니다. 변경 내용은 저장되지 않았습니다. (${error.message})`);
}

export async function loadStudents(): Promise<StudentGroup[]> {
  const { data, error } = await supabase.from("cosmath_classes")
    .select("id, name, cosmath_students!cosmath_students_class_academy_fk(id, name, grade, version, active)").order("name");
  if (error) throw storageError(error);
  return (data ?? []).map(group => ({ id: group.id, group: group.name,
    students: group.cosmath_students.filter(student => student.active)
      .map(({ id, name, grade, version }) => ({ id, name, grade, version }))
      .sort((a, b) => a.name.localeCompare(b.name, "ko")),
  }));
}

export async function updateStudent(id: string, name: string, grade: string, version: number) {
  const { data, error } = await supabase.rpc('cosmath_edit_student', { p_id: id, p_name: name, p_grade: grade, p_expected_version: version });
  if (error) throw storageError(error);
  return data as StudentGroup['students'][number];
}

export async function addClass(name: string) {
  const { data, error } = await supabase.from("cosmath_classes").insert({ name }).select("id, name").single();
  if (error) throw storageError(error);
  return { id: data.id as string, group: data.name as string, students: [] } satisfies StudentGroup;
}

export async function addStudent(classId: string, name: string, grade: string) {
  const { data, error } = await supabase.from("cosmath_students")
    .insert({ id: crypto.randomUUID(), class_id: classId, name, grade })
    .select("id, name, grade, version").single();
  if (error) throw storageError(error);
  return data as StudentGroup["students"][number];
}

export async function archiveStudent(id: string, version: number) {
  const { data, error } = await supabase.from("cosmath_students")
    .update({ active: false, version: version + 1 }).eq("id", id).eq("version", version)
    .eq("active", true).select("id").maybeSingle();
  if (error) throw storageError(error);
  if (!data) throw storageError({ code: "40001", message: "Student changed" });
}

export async function deleteStudent(id: string) {
  const { data, error } = await supabase.rpc("cosmath_delete_student", { p_student_id: id });
  if (error) throw storageError(error);
  if (!data) throw storageError({ code: "40001", message: "Student changed" });
}

export async function deleteClass(id: string) {
  const { data, error } = await supabase.rpc("cosmath_delete_class", { p_class_id: id });
  if (error) throw storageError(error);
  if (!data) throw storageError({ code: "40001", message: "Class changed" });
}

export async function loadReportDay(date: string) {
  // The RPC keeps this argument for compatibility but returns each student's
  // latest rolling report, regardless of the day it was first created.
  const { data, error } = await supabase.rpc("cosmath_load_report_day", { p_date: date });
  if (error) throw storageError(error);
  return data as { lessons: LessonRecord[]; reports: ReportRecord[] };
}

export interface ReportSaveBatch {
  lessons: Array<Omit<LessonRecord, "version"> & { expected_version: number; patch?: Record<string, unknown> }>;
  reports: Array<Omit<ReportRecord, "version"> & { expected_version: number; patch?: Record<string, unknown> }>;
}

export async function saveReportBatch(batch: ReportSaveBatch) {
  const { data, error } = await supabase.rpc("cosmath_save_report_batch", {
    p_lessons: batch.lessons, p_reports: batch.reports,
  });
  if (error) throw storageError(error);
  return data as { lessons: LessonRecord[]; reports: ReportRecord[] };
}

export async function loadWrongAnswers(month: string): Promise<WrongAnswerRecord[]> {
  const start = `${month}-01`;
  const end = new Date(`${start}T00:00:00Z`); end.setUTCMonth(end.getUTCMonth() + 1);
  const { data, error } = await supabase.from("cosmath_wrong_answers").select("id, student_id, record_date, total_wrong, corrected_count, memo, version, completed, homework_status").gte("record_date", start).lt("record_date", end.toISOString().slice(0, 10));
  if (error) throw storageError(error);
  return (data ?? []) as WrongAnswerRecord[];
}

export async function loadWrongAnswerRange(start: string, end: string, studentIds: string[]): Promise<WrongAnswerRecord[]> {
  if (!studentIds.length) return [];
  const records: WrongAnswerRecord[] = [];
  // Page through records so long periods are not truncated by the API row limit.
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from("cosmath_wrong_answers")
      .select("id, student_id, record_date, total_wrong, corrected_count, version, completed, homework_status")
      .in("student_id", studentIds).gte("record_date", start).lte("record_date", end)
      .order("record_date").order("id").range(offset, offset + 499);
    if (error) throw storageError(error);
    const page = (data ?? []).map(r => ({ ...r, memo: "" })) as WrongAnswerRecord[];
    records.push(...page);
    if (page.length < 500) return records;
  }
}

export async function saveWrongAnswer(record: WrongAnswerRecord): Promise<WrongAnswerRecord> {
  const { data, error } = await supabase.rpc("cosmath_save_wrong_answer_homework", { p_id: record.id, p_student_id: record.student_id, p_record_date: record.record_date, p_total_wrong: record.total_wrong, p_corrected_count: record.corrected_count, p_memo: record.memo, p_expected_version: record.version, p_completed: record.completed ?? false, p_homework_status: record.homework_status ?? null });
  if (error) throw storageError(error);
  return data as WrongAnswerRecord;
}

export async function loadHandoffs(month: string): Promise<HandoffRecord[]> {
  const start = `${month}-01`; const end = new Date(`${start}T00:00:00Z`); end.setUTCMonth(end.getUTCMonth() + 1);
  const { data, error } = await supabase.from("cosmath_handoffs").select("id, handoff_date, author, title, content, created_at").gte("handoff_date", start).lt("handoff_date", end.toISOString().slice(0, 10)).order("created_at", { ascending: false });
  if (error) throw storageError(error); return (data ?? []) as HandoffRecord[];
}
export async function addHandoff(record: HandoffRecord): Promise<HandoffRecord> {
  const { data, error } = await supabase.rpc("cosmath_add_handoff", { p_id: record.id, p_date: record.handoff_date, p_author: record.author, p_title: record.title, p_content: record.content });
  if (error) throw storageError(error); return data as HandoffRecord;
}
export async function deleteHandoff(id: string): Promise<void> {
  const { data, error } = await supabase.rpc("cosmath_delete_handoff", { p_id: id });
  if (error) throw storageError(error);
  if (!data) throw storageError({ code: "40001", message: "Handoff changed" });
}

const DEFAULT_EXAM_TITLE_KEY = "cosmath:default-import-exam-title:v1";

export async function loadDefaultImportExamTitle(): Promise<string> {
  let cached = "EOM테스트";
  try {
    if (typeof window !== "undefined") {
      const local = localStorage.getItem(DEFAULT_EXAM_TITLE_KEY)?.trim();
      if (local) cached = local;
    }
  } catch { /* ignore */ }
  const { data, error } = await supabase.rpc("cosmath_get_default_import_exam_title");
  if (!error && typeof data === "string" && data.trim()) {
    const clean = data.trim();
    try { if (typeof window !== "undefined") localStorage.setItem(DEFAULT_EXAM_TITLE_KEY, clean); } catch { /* ignore */ }
    return clean;
  }
  const row = await supabase
    .from("cosmath_academy_ai_settings")
    .select("default_import_exam_title")
    .maybeSingle();
  if (!row.error && typeof row.data?.default_import_exam_title === "string" && row.data.default_import_exam_title.trim()) {
    const clean = row.data.default_import_exam_title.trim();
    try { if (typeof window !== "undefined") localStorage.setItem(DEFAULT_EXAM_TITLE_KEY, clean); } catch { /* ignore */ }
    return clean;
  }
  return cached;
}

export async function saveDefaultImportExamTitle(title: string): Promise<string> {
  const clean = title.trim();
  if (!clean || clean.length > 100) throw new Error("기본 시험명을 1~100자로 입력해 주세요.");
  try { if (typeof window !== "undefined") localStorage.setItem(DEFAULT_EXAM_TITLE_KEY, clean); } catch { /* ignore */ }
  const { data, error } = await supabase.rpc("cosmath_set_default_import_exam_title", { p_title: clean });
  if (!error && typeof data === "string" && data.trim()) {
    return data.trim();
  }
  const upserted = await supabase
    .from("cosmath_academy_ai_settings")
    .upsert({ default_import_exam_title: clean, updated_at: new Date().toISOString() }, { onConflict: "academy_id" });
  if (upserted.error && error) throw storageError(error);
  return clean;
}

export async function loadWinterPlanners(start: string, end: string, studentIds: string[]): Promise<WinterPlannerStore> {
  if (!studentIds.length || !start || !end) return {};
  const resultMap: WinterPlannerStore = {};
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase
      .from("cosmath_winter_planners")
      .select("student_id, record_date, payload")
      .in("student_id", studentIds)
      .gte("record_date", start)
      .lte("record_date", end)
      .order("record_date")
      .order("id")
      .range(offset, offset + 999);
    if (error) throw storageError(error);
    for (const row of (data ?? []) as { student_id: string; record_date: string; payload: unknown }[]) {
      const sanitized = sanitizeWinterPlannerData(row.payload);
      if (sanitized) {
        resultMap[winterPlannerKey(row.student_id, String(row.record_date).slice(0, 10))] = sanitized;
      }
    }
    if ((data?.length ?? 0) < 1000) return resultMap;
  }
}

export async function saveWinterPlanner(
  studentId: string,
  recordDate: string,
  data: WinterPlannerData
): Promise<WinterPlannerData> {
  const sanitized = sanitizeWinterPlannerData(data);
  if (!sanitized) throw new Error("윈터스쿨 플래너 데이터가 올바르지 않습니다.");
  const { data: saved, error } = await supabase
    .from("cosmath_winter_planners")
    .upsert(
      {
        student_id: studentId,
        record_date: recordDate,
        payload: sanitized,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "student_id,record_date" }
    )
    .select("payload")
    .single();
  if (error) throw storageError(error);
  return sanitizeWinterPlannerData(saved?.payload) ?? sanitized;
}
