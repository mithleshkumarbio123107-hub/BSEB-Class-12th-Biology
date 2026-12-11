import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  BSEB_BIOLOGY_12_CHAPTERS,
  CHAPTER_QUESTION_BANK,
  type CompactQuestionTuple,
} from './data/index.ts';
import type {
  AdminOverviewStats,
  AdminQuestionRecord,
  AnswerSheetItem,
  AttemptAnswerSheet,
  AttemptResult,
  BilingualOption,
  ChapterSummary,
} from '../src/types/quiz.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'bseb_quiz.db');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Initialize normalized, scalable database schema
db.exec(`
  CREATE TABLE IF NOT EXISTS subjects (
    id TEXT PRIMARY KEY,
    name_en TEXT NOT NULL,
    name_hi TEXT NOT NULL,
    class_name TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS chapters (
    id TEXT PRIMARY KEY,
    subject_id TEXT NOT NULL,
    chapter_number INTEGER NOT NULL,
    unit_number TEXT NOT NULL,
    unit_name_en TEXT NOT NULL,
    unit_name_hi TEXT NOT NULL,
    title_en TEXT NOT NULL,
    title_hi TEXT NOT NULL,
    target_questions INTEGER NOT NULL DEFAULT 100,
    total_marks INTEGER NOT NULL DEFAULT 100,
    duration_minutes INTEGER NOT NULL DEFAULT 90,
    passing_percentage INTEGER NOT NULL DEFAULT 33,
    created_at TEXT NOT NULL,
    FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY,
    chapter_id TEXT NOT NULL,
    question_hi TEXT NOT NULL,
    question_en TEXT NOT NULL,
    option_a_hi TEXT NOT NULL,
    option_a_en TEXT NOT NULL,
    option_b_hi TEXT NOT NULL,
    option_b_en TEXT NOT NULL,
    option_c_hi TEXT NOT NULL,
    option_c_en TEXT NOT NULL,
    option_d_hi TEXT NOT NULL,
    option_d_en TEXT NOT NULL,
    correct_index INTEGER NOT NULL CHECK (correct_index BETWEEN 0 AND 3),
    topic_tag TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_questions_chapter ON questions(chapter_id);

  CREATE TABLE IF NOT EXISTS attempts (
    id TEXT PRIMARY KEY,
    chapter_id TEXT NOT NULL,
    student_name TEXT NOT NULL,
    institute_name TEXT NOT NULL,
    class_name TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('in_progress', 'submitted')),
    question_sequence_json TEXT NOT NULL,
    responses_json TEXT NOT NULL DEFAULT '{}',
    marked_json TEXT NOT NULL DEFAULT '[]',
    visited_json TEXT NOT NULL DEFAULT '[1]',
    started_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    submitted_at TEXT,
    total_questions INTEGER NOT NULL DEFAULT 100,
    attempted_questions INTEGER NOT NULL DEFAULT 0,
    correct_answers INTEGER NOT NULL DEFAULT 0,
    incorrect_answers INTEGER NOT NULL DEFAULT 0,
    unattempted_questions INTEGER NOT NULL DEFAULT 100,
    marks_obtained INTEGER NOT NULL DEFAULT 0,
    total_marks INTEGER NOT NULL DEFAULT 100,
    percentage REAL NOT NULL DEFAULT 0,
    result_status TEXT CHECK (result_status IN ('PASS', 'FAIL') OR result_status IS NULL),
    time_taken_seconds INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_attempts_chapter ON attempts(chapter_id);
  CREATE INDEX IF NOT EXISTS idx_attempts_status ON attempts(status);
  CREATE INDEX IF NOT EXISTS idx_attempts_student ON attempts(student_name);
  CREATE INDEX IF NOT EXISTS idx_attempts_institute ON attempts(institute_name);

  CREATE TABLE IF NOT EXISTS admin_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS question_answer_descriptions (
    question_id TEXT PRIMARY KEY,
    answer_desc_en TEXT NOT NULL,
    answer_desc_hi TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

// Backwards-compatible migration for Pause & Resume columns
const attemptCols = db.prepare(`PRAGMA table_info(attempts)`).all() as Array<{ name: string }>;
const attemptColNames = new Set(attemptCols.map((c) => c.name));
if (!attemptColNames.has('is_paused')) {
  db.exec(`ALTER TABLE attempts ADD COLUMN is_paused INTEGER NOT NULL DEFAULT 0`);
}
if (!attemptColNames.has('paused_remaining_seconds')) {
  db.exec(`ALTER TABLE attempts ADD COLUMN paused_remaining_seconds INTEGER`);
}
if (!attemptColNames.has('current_position')) {
  db.exec(`ALTER TABLE attempts ADD COLUMN current_position INTEGER NOT NULL DEFAULT 1`);
}

function splitBilingualOption(raw: string): BilingualOption {
  const parts = raw.split('|');
  if (parts.length >= 2) {
    return { hi: parts[0].trim(), en: parts.slice(1).join('|').trim() };
  }
  const slashParts = raw.split(' / ');
  if (slashParts.length >= 2) {
    return { hi: slashParts[0].trim(), en: slashParts.slice(1).join(' / ').trim() };
  }
  return { hi: raw.trim(), en: raw.trim() };
}

/**
 * Deterministically permutes the 4 options during initial seeding so stored correct answers
 * in the question bank are evenly spread across A/B/C/D (in addition to live Fisher-Yates
 * shuffling for every new student attempt).
 */
function deterministicOptionShuffle(
  options: BilingualOption[],
  correctIndex: number,
  seedStr: string
): { options: BilingualOption[]; correctIndex: number } {
  const hash = crypto.createHash('sha256').update(seedStr).digest();
  const order = [0, 1, 2, 3];
  for (let i = order.length - 1; i > 0; i--) {
    const j = hash[i] % (i + 1);
    const tmp = order[i];
    order[i] = order[j];
    order[j] = tmp;
  }
  const shuffledOptions = order.map((idx) => options[idx]);
  const newCorrectIndex = order.indexOf(correctIndex);
  return { options: shuffledOptions, correctIndex: newCorrectIndex };
}

export function seedInitialData(): void {
  const now = new Date().toISOString();

  const upsertSubject = db.prepare(`
    INSERT OR IGNORE INTO subjects (id, name_en, name_hi, class_name, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  const upsertChapter = db.prepare(`
    INSERT OR IGNORE INTO chapters (
      id, subject_id, chapter_number, unit_number, unit_name_en, unit_name_hi,
      title_en, title_hi, target_questions, total_marks, duration_minutes, passing_percentage, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const countQuestionsForChapter = db.prepare(
    `SELECT COUNT(*) AS cnt FROM questions WHERE chapter_id = ?`
  );

  const insertQuestion = db.prepare(`
    INSERT INTO questions (
      id, chapter_id, question_hi, question_en,
      option_a_hi, option_a_en, option_b_hi, option_b_en,
      option_c_hi, option_c_en, option_d_hi, option_d_en,
      correct_index, topic_tag, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const seedTx = db.transaction(() => {
    upsertSubject.run('bseb-bio-12', 'Biology', 'जीव विज्ञान', 'Class 12', now);

    for (const ch of BSEB_BIOLOGY_12_CHAPTERS) {
      upsertChapter.run(
        ch.id,
        ch.subjectId,
        ch.chapterNumber,
        ch.unitNumber,
        ch.unitNameEn,
        ch.unitNameHi,
        ch.titleEn,
        ch.titleHi,
        ch.targetQuestions,
        ch.totalMarks,
        ch.durationMinutes,
        ch.passingPercentage,
        now
      );

      const existing = countQuestionsForChapter.get(ch.id) as { cnt: number };
      if (existing.cnt === 0) {
        const tuples: CompactQuestionTuple[] = CHAPTER_QUESTION_BANK[ch.id] ?? [];
        tuples.forEach((tuple, idx) => {
          const [qHi, qEn, rawOpts, rawCorrectIdx] = tuple;
          const parsedOpts = rawOpts.map(splitBilingualOption);
          const balanced = deterministicOptionShuffle(
            parsedOpts,
            rawCorrectIdx,
            `${ch.id}-q-${idx + 1}`
          );
          const qId = `${ch.id}-q${String(idx + 1).padStart(3, '0')}`;
          insertQuestion.run(
            qId,
            ch.id,
            qHi.trim(),
            qEn.trim(),
            balanced.options[0].hi,
            balanced.options[0].en,
            balanced.options[1].hi,
            balanced.options[1].en,
            balanced.options[2].hi,
            balanced.options[2].en,
            balanced.options[3].hi,
            balanced.options[3].en,
            balanced.correctIndex,
            ch.unitNameEn,
            now,
            now
          );
        });
      }
    }
  });

  seedTx();
}

export interface StoredSequenceItem {
  questionId: string;
  optionOrder: [number, number, number, number];
}

export interface QuestionDbRow {
  id: string;
  chapter_id: string;
  question_hi: string;
  question_en: string;
  option_a_hi: string;
  option_a_en: string;
  option_b_hi: string;
  option_b_en: string;
  option_c_hi: string;
  option_c_en: string;
  option_d_hi: string;
  option_d_en: string;
  correct_index: number;
  topic_tag: string;
  created_at: string;
  updated_at: string;
}

export function rowToAdminQuestion(row: QuestionDbRow): AdminQuestionRecord {
  return {
    id: row.id,
    chapterId: row.chapter_id,
    questionHi: row.question_hi,
    questionEn: row.question_en,
    options: [
      { hi: row.option_a_hi, en: row.option_a_en },
      { hi: row.option_b_hi, en: row.option_b_en },
      { hi: row.option_c_hi, en: row.option_c_en },
      { hi: row.option_d_hi, en: row.option_d_en },
    ],
    correctIndex: row.correct_index,
    topicTag: row.topic_tag || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getAllChapters(): ChapterSummary[] {
  const rows = db
    .prepare(
      `
      SELECT
        c.id,
        c.subject_id AS subjectId,
        s.name_en AS subjectNameEn,
        s.name_hi AS subjectNameHi,
        s.class_name AS className,
        c.chapter_number AS chapterNumber,
        c.unit_number AS unitNumber,
        c.unit_name_en AS unitNameEn,
        c.unit_name_hi AS unitNameHi,
        c.title_en AS titleEn,
        c.title_hi AS titleHi,
        c.target_questions AS targetQuestions,
        c.total_marks AS totalMarks,
        c.duration_minutes AS durationMinutes,
        c.passing_percentage AS passingPercentage,
        (SELECT COUNT(*) FROM questions q WHERE q.chapter_id = c.id) AS questionCount
      FROM chapters c
      JOIN subjects s ON s.id = c.subject_id
      ORDER BY c.chapter_number ASC
      `
    )
    .all() as ChapterSummary[];
  return rows;
}

export function getChapterById(chapterId: string): ChapterSummary | null {
  const row = db
    .prepare(
      `
      SELECT
        c.id,
        c.subject_id AS subjectId,
        s.name_en AS subjectNameEn,
        s.name_hi AS subjectNameHi,
        s.class_name AS className,
        c.chapter_number AS chapterNumber,
        c.unit_number AS unitNumber,
        c.unit_name_en AS unitNameEn,
        c.unit_name_hi AS unitNameHi,
        c.title_en AS titleEn,
        c.title_hi AS titleHi,
        c.target_questions AS targetQuestions,
        c.total_marks AS totalMarks,
        c.duration_minutes AS durationMinutes,
        c.passing_percentage AS passingPercentage,
        (SELECT COUNT(*) FROM questions q WHERE q.chapter_id = c.id) AS questionCount
      FROM chapters c
      JOIN subjects s ON s.id = c.subject_id
      WHERE c.id = ?
      `
    )
    .get(chapterId) as ChapterSummary | undefined;
  return row ?? null;
}

export interface AttemptDbRow {
  id: string;
  chapter_id: string;
  student_name: string;
  institute_name: string;
  class_name: string;
  status: 'in_progress' | 'submitted';
  question_sequence_json: string;
  responses_json: string;
  marked_json: string;
  visited_json: string;
  started_at: string;
  expires_at: string;
  submitted_at: string | null;
  total_questions: number;
  attempted_questions: number;
  correct_answers: number;
  incorrect_answers: number;
  unattempted_questions: number;
  marks_obtained: number;
  total_marks: number;
  percentage: number;
  result_status: 'PASS' | 'FAIL' | null;
  time_taken_seconds: number;
  is_paused?: number;
  paused_remaining_seconds?: number | null;
  current_position?: number;
}

export function buildAttemptResult(attempt: AttemptDbRow, chapter: ChapterSummary): AttemptResult {
  return {
    attemptId: attempt.id,
    studentName: attempt.student_name,
    instituteName: attempt.institute_name,
    className: attempt.class_name,
    chapterId: attempt.chapter_id,
    chapterNumber: chapter.chapterNumber,
    chapterTitleEn: chapter.titleEn,
    chapterTitleHi: chapter.titleHi,
    subjectNameEn: chapter.subjectNameEn,
    subjectNameHi: chapter.subjectNameHi,
    totalQuestions: attempt.total_questions,
    attemptedQuestions: attempt.attempted_questions,
    correctAnswers: attempt.correct_answers,
    incorrectAnswers: attempt.incorrect_answers,
    unattemptedQuestions: attempt.unattempted_questions,
    totalMarks: attempt.total_marks,
    marksObtained: attempt.marks_obtained,
    percentage: Number(attempt.percentage.toFixed(2)),
    passingPercentage: chapter.passingPercentage,
    status: attempt.result_status === 'PASS' ? 'PASS' : 'FAIL',
    durationMinutes: chapter.durationMinutes,
    timeTakenSeconds: attempt.time_taken_seconds,
    startedAt: attempt.started_at,
    submittedAt: attempt.submitted_at || new Date().toISOString(),
  };
}

const OPTION_LABELS: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];

export interface CachedAnswerDescriptionRow {
  question_id: string;
  answer_desc_en: string;
  answer_desc_hi: string;
}

export function getCachedAnswerDescriptions(
  questionIds: string[]
): Map<string, CachedAnswerDescriptionRow> {
  const map = new Map<string, CachedAnswerDescriptionRow>();
  if (questionIds.length === 0) return map;
  const uniqueIds = Array.from(new Set(questionIds));
  const placeholders = uniqueIds.map(() => '?').join(',');
  const rows = db
    .prepare(`SELECT * FROM question_answer_descriptions WHERE question_id IN (${placeholders})`)
    .all(...uniqueIds) as CachedAnswerDescriptionRow[];
  for (const row of rows) {
    map.set(row.question_id, row);
  }
  return map;
}

export function saveCachedAnswerDescription(
  questionId: string,
  answerDescEn: string,
  answerDescHi: string
): void {
  const now = new Date().toISOString();
  db.prepare(
    `
    INSERT OR REPLACE INTO question_answer_descriptions (
      question_id, answer_desc_en, answer_desc_hi, created_at
    ) VALUES (?, ?, ?, ?)
    `
  ).run(questionId, answerDescEn, answerDescHi, now);
}

/**
 * Reconstructs the complete submitted answer sheet in the student's exact shuffled question
 * and option order, attaching any already-cached pure answer descriptions.
 * Strictly returns null if attempt does not exist or is not yet submitted.
 */
export function buildAttemptAnswerSheet(attemptId: string): AttemptAnswerSheet | null {
  const attempt = db
    .prepare(`SELECT * FROM attempts WHERE id = ?`)
    .get(attemptId) as AttemptDbRow | undefined;
  if (!attempt || attempt.status !== 'submitted') {
    return null;
  }

  const chapter = getChapterById(attempt.chapter_id);
  if (!chapter) return null;

  const sequence = JSON.parse(attempt.question_sequence_json) as StoredSequenceItem[];
  const storedResponses = JSON.parse(attempt.responses_json || '{}') as Record<string, number>;
  const questionIds = sequence.map((s) => s.questionId);
  const placeholders = questionIds.map(() => '?').join(',');
  const rows =
    questionIds.length > 0
      ? (db
          .prepare(`SELECT * FROM questions WHERE id IN (${placeholders})`)
          .all(...questionIds) as QuestionDbRow[])
      : [];
  const rowMap = new Map(rows.map((r) => [r.id, r]));
  const descMap = getCachedAnswerDescriptions(questionIds);

  const items: AnswerSheetItem[] = sequence.map((seqItem, idx) => {
    const position = idx + 1;
    const q = rowMap.get(seqItem.questionId);
    const baseOptions: BilingualOption[] = q
      ? [
          { hi: q.option_a_hi, en: q.option_a_en },
          { hi: q.option_b_hi, en: q.option_b_en },
          { hi: q.option_c_hi, en: q.option_c_en },
          { hi: q.option_d_hi, en: q.option_d_en },
        ]
      : [
          { hi: 'विकल्प A', en: 'Option A' },
          { hi: 'विकल्प B', en: 'Option B' },
          { hi: 'विकल्प C', en: 'Option C' },
          { hi: 'विकल्प D', en: 'Option D' },
        ];

    const shuffledOptions = seqItem.optionOrder.map((origIdx) => baseOptions[origIdx]);
    const correctOriginalIdx = q ? q.correct_index : 0;
    const mappedCorrectIdx = seqItem.optionOrder.indexOf(correctOriginalIdx);
    const correctOptionIndex = mappedCorrectIdx >= 0 ? mappedCorrectIdx : 0;
    const correctOptionLabel = OPTION_LABELS[correctOptionIndex];

    const rawSelected = storedResponses[String(position)];
    const selectedOptionIndex =
      typeof rawSelected === 'number' &&
      Number.isInteger(rawSelected) &&
      rawSelected >= 0 &&
      rawSelected <= 3
        ? rawSelected
        : null;
    const selectedOptionLabel =
      selectedOptionIndex !== null ? OPTION_LABELS[selectedOptionIndex] : null;

    let outcome: 'correct' | 'wrong' | 'unattempted' = 'unattempted';
    if (selectedOptionIndex !== null) {
      outcome = selectedOptionIndex === correctOptionIndex ? 'correct' : 'wrong';
    }

    const cachedDesc = descMap.get(seqItem.questionId);

    return {
      position,
      questionId: seqItem.questionId,
      questionHi: q?.question_hi ?? '',
      questionEn: q?.question_en ?? '',
      options: shuffledOptions,
      correctOptionIndex,
      correctOptionLabel,
      selectedOptionIndex,
      selectedOptionLabel,
      outcome,
      answerDescEn: cachedDesc?.answer_desc_en,
      answerDescHi: cachedDesc?.answer_desc_hi,
    };
  });

  return {
    result: buildAttemptResult(attempt, chapter),
    items,
  };
}

/**
 * Cryptographically strong Fisher-Yates shuffle.
 */
export function cryptoShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function generateAttemptId(chapterNumber: number): string {
  const chTag = String(chapterNumber).padStart(2, '0');
  const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `BSEB12-CH${chTag}-${suffix}`;
}

export interface AttemptRecoveryInput {
  chapterId: string;
  studentName: string;
  instituteName: string;
  className: string;
  startedAt?: string;
  expiresAt?: string;
  questions: Array<{
    questionId: string;
    options: BilingualOption[];
  }>;
}

/**
 * Reconstructs a missing in-progress attempt row in SQLite (for example, if an ephemeral cloud
 * container like Render restarted or spun down while the student was answering questions).
 * Strictly validates all question IDs and option mappings against the authoritative questions table.
 */
export function recoverMissingAttempt(
  attemptId: string,
  recovery: AttemptRecoveryInput | undefined | null
): AttemptDbRow | null {
  if (!attemptId || !recovery || typeof recovery !== 'object') return null;

  const existing = db
    .prepare(`SELECT * FROM attempts WHERE id = ?`)
    .get(attemptId) as AttemptDbRow | undefined;
  if (existing) return existing;

  const chapterId = typeof recovery.chapterId === 'string' ? recovery.chapterId.trim() : '';
  const chapter = getChapterById(chapterId);
  if (!chapter) return null;

  const rawQuestions = Array.isArray(recovery.questions) ? recovery.questions : [];
  if (rawQuestions.length === 0) return null;

  const questionIds = rawQuestions
    .map((q) => (typeof q?.questionId === 'string' ? q.questionId.trim() : ''))
    .filter(Boolean);
  if (questionIds.length === 0) return null;

  const uniqueIds = Array.from(new Set(questionIds));
  const placeholders = uniqueIds.map(() => '?').join(',');
  const dbRows = db
    .prepare(`SELECT * FROM questions WHERE id IN (${placeholders}) AND chapter_id = ?`)
    .all(...uniqueIds, chapter.id) as QuestionDbRow[];

  if (dbRows.length === 0) return null;
  const rowMap = new Map(dbRows.map((r) => [r.id, r]));

  const sequence: StoredSequenceItem[] = [];
  for (const item of rawQuestions) {
    const qId = typeof item?.questionId === 'string' ? item.questionId.trim() : '';
    const q = rowMap.get(qId);
    if (!q) continue;

    const baseOptions: BilingualOption[] = [
      { hi: q.option_a_hi, en: q.option_a_en },
      { hi: q.option_b_hi, en: q.option_b_en },
      { hi: q.option_c_hi, en: q.option_c_en },
      { hi: q.option_d_hi, en: q.option_d_en },
    ];

    const clientOpts = Array.isArray(item.options) ? item.options : [];
    const used = new Set<number>();
    const order: number[] = [];

    for (let i = 0; i < 4; i++) {
      const cOpt = clientOpts[i];
      const cEn = typeof cOpt?.en === 'string' ? cOpt.en.trim() : '';
      const cHi = typeof cOpt?.hi === 'string' ? cOpt.hi.trim() : '';

      let matched = -1;
      for (let orig = 0; orig < 4; orig++) {
        if (used.has(orig)) continue;
        if (
          (cEn && baseOptions[orig].en.trim() === cEn) ||
          (cHi && baseOptions[orig].hi.trim() === cHi)
        ) {
          matched = orig;
          break;
        }
      }
      if (matched === -1) {
        for (let orig = 0; orig < 4; orig++) {
          if (!used.has(orig)) {
            matched = orig;
            break;
          }
        }
      }
      used.add(matched);
      order.push(matched);
    }

    sequence.push({
      questionId: q.id,
      optionOrder: order as [number, number, number, number],
    });
  }

  if (sequence.length === 0) return null;

  const cleanName =
    typeof recovery.studentName === 'string' && recovery.studentName.trim()
      ? recovery.studentName.trim().slice(0, 100)
      : 'Student';
  const cleanInstitute =
    typeof recovery.instituteName === 'string' && recovery.instituteName.trim()
      ? recovery.instituteName.trim().slice(0, 140)
      : 'STUDENT COACHING INSTITUTE, GYANIMORE';
  const cleanClass =
    typeof recovery.className === 'string' && recovery.className.trim()
      ? recovery.className.trim().slice(0, 40)
      : 'Class 12';

  const nowMs = Date.now();
  const parsedStart = recovery.startedAt ? Date.parse(recovery.startedAt) : NaN;
  const startedAt =
    Number.isFinite(parsedStart) && parsedStart <= nowMs
      ? new Date(parsedStart).toISOString()
      : new Date(nowMs - 60_000).toISOString();

  const parsedExpires = recovery.expiresAt ? Date.parse(recovery.expiresAt) : NaN;
  const expiresAt = Number.isFinite(parsedExpires)
    ? new Date(parsedExpires).toISOString()
    : new Date(Date.parse(startedAt) + chapter.durationMinutes * 60 * 1000).toISOString();

  db.prepare(
    `
    INSERT OR IGNORE INTO attempts (
      id, chapter_id, student_name, institute_name, class_name,
      question_sequence_json, responses_json, marked_json, visited_json,
      current_position, status, is_paused, paused_remaining_seconds,
      total_questions, total_marks, started_at, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, '{}', '[]', '[1]', 1, 'in_progress', 0, NULL, ?, ?, ?, ?)
    `
  ).run(
    attemptId,
    chapter.id,
    cleanName,
    cleanInstitute,
    cleanClass,
    JSON.stringify(sequence),
    sequence.length,
    sequence.length,
    startedAt,
    expiresAt
  );

  return (
    (db.prepare(`SELECT * FROM attempts WHERE id = ?`).get(attemptId) as AttemptDbRow | undefined) ??
    null
  );
}

/**
 * Atomically grades and finalizes an attempt. Idempotent: if already submitted, returns the stored result
 * without overwriting or duplicating anything.
 */
export function finalizeAttempt(
  attemptId: string,
  overrideResponses?: Record<number, number>
): AttemptResult | null {
  const tx = db.transaction((): AttemptResult | null => {
    const attempt = db
      .prepare(`SELECT * FROM attempts WHERE id = ?`)
      .get(attemptId) as AttemptDbRow | undefined;
    if (!attempt) return null;

    const chapter = getChapterById(attempt.chapter_id);
    if (!chapter) return null;

    if (attempt.status === 'submitted') {
      return buildAttemptResult(attempt, chapter);
    }

    const sequence = JSON.parse(attempt.question_sequence_json) as StoredSequenceItem[];
    const storedResponses = JSON.parse(attempt.responses_json || '{}') as Record<string, number>;
    const finalResponses: Record<string, number> = { ...storedResponses };

    if (overrideResponses && typeof overrideResponses === 'object') {
      for (const [k, v] of Object.entries(overrideResponses)) {
        const pos = Number(k);
        if (
          Number.isInteger(pos) &&
          pos >= 1 &&
          pos <= sequence.length &&
          typeof v === 'number' &&
          Number.isInteger(v) &&
          v >= 0 &&
          v <= 3
        ) {
          finalResponses[String(pos)] = v;
        }
      }
    }

    const questionIds = sequence.map((s) => s.questionId);
    const placeholders = questionIds.map(() => '?').join(',');
    const questionRows =
      questionIds.length > 0
        ? (db
            .prepare(`SELECT id, correct_index FROM questions WHERE id IN (${placeholders})`)
            .all(...questionIds) as Array<{ id: string; correct_index: number }>)
        : [];

    const correctMap = new Map<string, number>();
    for (const row of questionRows) {
      correctMap.set(row.id, row.correct_index);
    }

    let attemptedCount = 0;
    let correctCount = 0;
    let incorrectCount = 0;

    sequence.forEach((item, idx) => {
      const posKey = String(idx + 1);
      const chosenShuffledIdx = finalResponses[posKey];
      if (
        typeof chosenShuffledIdx === 'number' &&
        Number.isInteger(chosenShuffledIdx) &&
        chosenShuffledIdx >= 0 &&
        chosenShuffledIdx <= 3
      ) {
        attemptedCount++;
        const originalOptionIdx = item.optionOrder[chosenShuffledIdx];
        const correctOriginalIdx = correctMap.get(item.questionId);
        if (originalOptionIdx === correctOriginalIdx) {
          correctCount++;
        } else {
          incorrectCount++;
        }
      }
    });

    const totalQuestions = sequence.length;
    const unattemptedCount = Math.max(0, totalQuestions - attemptedCount);
    const marksObtained = correctCount; // +1 for correct, 0 for incorrect/unattempted
    const totalMarks = totalQuestions;
    const percentage = totalMarks > 0 ? Number(((marksObtained / totalMarks) * 100).toFixed(2)) : 0;
    const resultStatus: 'PASS' | 'FAIL' =
      percentage >= chapter.passingPercentage ? 'PASS' : 'FAIL';

    const nowMs = Date.now();
    const maxDurationSec = chapter.durationMinutes * 60;
    const remainingSec =
      attempt.is_paused === 1 && typeof attempt.paused_remaining_seconds === 'number'
        ? Math.max(0, attempt.paused_remaining_seconds)
        : Math.max(0, Math.floor((new Date(attempt.expires_at).getTime() - nowMs) / 1000));
    const timeTakenSeconds = Math.max(1, Math.min(maxDurationSec, maxDurationSec - remainingSec));
    const submittedAt = new Date(nowMs).toISOString();

    db.prepare(
      `
      UPDATE attempts
      SET
        status = 'submitted',
        is_paused = 0,
        paused_remaining_seconds = NULL,
        responses_json = ?,
        submitted_at = ?,
        total_questions = ?,
        attempted_questions = ?,
        correct_answers = ?,
        incorrect_answers = ?,
        unattempted_questions = ?,
        marks_obtained = ?,
        total_marks = ?,
        percentage = ?,
        result_status = ?,
        time_taken_seconds = ?
      WHERE id = ? AND status = 'in_progress'
      `
    ).run(
      JSON.stringify(finalResponses),
      submittedAt,
      totalQuestions,
      attemptedCount,
      correctCount,
      incorrectCount,
      unattemptedCount,
      marksObtained,
      totalMarks,
      percentage,
      resultStatus,
      timeTakenSeconds,
      attemptId
    );

    const updated = db
      .prepare(`SELECT * FROM attempts WHERE id = ?`)
      .get(attemptId) as AttemptDbRow;
    return buildAttemptResult(updated, chapter);
  });

  return tx();
}

export function getAdminOverviewStats(): AdminOverviewStats {
  const chapters = getAllChapters();
  const totalChapters = chapters.length;
  const totalQuestions = chapters.reduce((acc, c) => acc + c.questionCount, 0);

  const summaryRow = db
    .prepare(
      `
      SELECT
        COUNT(*) AS totalAttempts,
        COUNT(DISTINCT LOWER(TRIM(student_name)) || '|' || LOWER(TRIM(institute_name))) AS totalStudents,
        SUM(CASE WHEN result_status = 'PASS' THEN 1 ELSE 0 END) AS passCount,
        AVG(percentage) AS avgPercentage
      FROM attempts
      WHERE status = 'submitted'
      `
    )
    .get() as {
    totalAttempts: number;
    totalStudents: number;
    passCount: number | null;
    avgPercentage: number | null;
  };

  const chapterAggRows = db
    .prepare(
      `
      SELECT
        chapter_id,
        COUNT(*) AS attemptCount,
        SUM(CASE WHEN result_status = 'PASS' THEN 1 ELSE 0 END) AS passCount,
        AVG(percentage) AS avgScore,
        MAX(marks_obtained) AS highestScore
      FROM attempts
      WHERE status = 'submitted'
      GROUP BY chapter_id
      `
    )
    .all() as Array<{
    chapter_id: string;
    attemptCount: number;
    passCount: number;
    avgScore: number;
    highestScore: number;
  }>;

  const aggMap = new Map(chapterAggRows.map((r) => [r.chapter_id, r]));

  const chapterStats = chapters.map((ch) => {
    const agg = aggMap.get(ch.id);
    const attemptCount = agg?.attemptCount ?? 0;
    const passCount = agg?.passCount ?? 0;
    return {
      chapterId: ch.id,
      chapterNumber: ch.chapterNumber,
      titleEn: ch.titleEn,
      titleHi: ch.titleHi,
      questionCount: ch.questionCount,
      attemptCount,
      passCount,
      passRate: attemptCount > 0 ? Number(((passCount / attemptCount) * 100).toFixed(1)) : 0,
      avgScore: agg?.avgScore ? Number(agg.avgScore.toFixed(1)) : 0,
      highestScore: agg?.highestScore ?? 0,
    };
  });

  const topRows = db
    .prepare(
      `
      SELECT * FROM attempts
      WHERE status = 'submitted'
      ORDER BY percentage DESC, marks_obtained DESC, time_taken_seconds ASC
      LIMIT 10
      `
    )
    .all() as AttemptDbRow[];

  const chapterMap = new Map(chapters.map((c) => [c.id, c]));
  const topScorers: AttemptResult[] = [];
  for (const row of topRows) {
    const ch = chapterMap.get(row.chapter_id);
    if (ch) topScorers.push(buildAttemptResult(row, ch));
  }

  const totalAttempts = summaryRow.totalAttempts || 0;
  const passCount = summaryRow.passCount || 0;

  return {
    totalChapters,
    totalQuestions,
    totalAttempts,
    totalStudents: summaryRow.totalStudents || 0,
    overallPassRate:
      totalAttempts > 0 ? Number(((passCount / totalAttempts) * 100).toFixed(1)) : 0,
    overallAverageScore: summaryRow.avgPercentage
      ? Number(summaryRow.avgPercentage.toFixed(1))
      : 0,
    chapterStats,
    topScorers,
  };
}
