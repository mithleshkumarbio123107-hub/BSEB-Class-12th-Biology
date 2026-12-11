import 'dotenv/config';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import * as XLSX from 'xlsx';
import {
  checkLoginRateLimit,
  clearLoginFailures,
  getAdminAuthStatus,
  issueAdminToken,
  recordLoginFailure,
  requireAdmin,
  setupFirstRunAdminPassword,
  verifyAdminPassword,
} from './server/auth.ts';
import {
  buildAttemptAnswerSheet,
  buildAttemptResult,
  cryptoShuffle,
  db,
  finalizeAttempt,
  generateAttemptId,
  getAdminOverviewStats,
  getAllChapters,
  getCachedAnswerDescriptions,
  getChapterById,
  recoverMissingAttempt,
  rowToAdminQuestion,
  saveCachedAnswerDescription,
  seedInitialData,
  type AttemptDbRow,
  type QuestionDbRow,
  type StoredSequenceItem,
} from './server/db.ts';
import { generatePureAnswerDescription } from './server/geminiExplanations.ts';
import { generateQuestionsFromNcertPdfs } from './server/geminiPdf.ts';
import type {
  ActiveAttemptResponse,
  AttemptResult,
  BilingualOption,
  ExamQuestionClient,
} from './src/types/quiz.ts';

// Seed SQLite with all 16 BSEB Class 12 Biology chapters (1,600 bilingual NCERT MCQs)
seedInitialData();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '10mb' }));

// Security headers (iframe-friendly for WordPress embedding, no unsafe-eval)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 2 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files (.pdf) are allowed.'));
    }
  },
});

function sanitizeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  const trimmed = str.trimStart();
  const safe = /^[=+\-@\t\r]/.test(trimmed) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function formatDurationClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

function hydrateActiveAttempt(attempt: AttemptDbRow): ActiveAttemptResponse | null {
  const chapter = getChapterById(attempt.chapter_id);
  if (!chapter) return null;

  const sequence = JSON.parse(attempt.question_sequence_json) as StoredSequenceItem[];
  const questionIds = sequence.map((s) => s.questionId);
  const placeholders = questionIds.map(() => '?').join(',');
  const rows =
    questionIds.length > 0
      ? (db
          .prepare(`SELECT * FROM questions WHERE id IN (${placeholders})`)
          .all(...questionIds) as QuestionDbRow[])
      : [];

  const rowMap = new Map(rows.map((r) => [r.id, r]));

  // IMPORTANT: Never expose correct_index to the student client during the exam
  const questions: ExamQuestionClient[] = sequence.map((item, idx) => {
    const q = rowMap.get(item.questionId);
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

    const shuffledOptions = item.optionOrder.map((origIdx) => baseOptions[origIdx]);
    return {
      position: idx + 1,
      questionId: item.questionId,
      questionHi: q?.question_hi ?? '',
      questionEn: q?.question_en ?? '',
      options: shuffledOptions,
    };
  });

  const rawResponses = JSON.parse(attempt.responses_json || '{}') as Record<string, number>;
  const responses: Record<number, number> = {};
  for (const [k, v] of Object.entries(rawResponses)) {
    const pos = Number(k);
    if (Number.isInteger(pos) && typeof v === 'number') {
      responses[pos] = v;
    }
  }

  const markedForReview = JSON.parse(attempt.marked_json || '[]') as number[];
  const visited = JSON.parse(attempt.visited_json || '[1]') as number[];
  const remainingSeconds = Math.max(
    0,
    Math.floor((new Date(attempt.expires_at).getTime() - Date.now()) / 1000)
  );

  return {
    attemptId: attempt.id,
    status: attempt.status,
    chapter,
    student: {
      studentName: attempt.student_name,
      instituteName: attempt.institute_name,
      className: attempt.class_name,
    },
    startedAt: attempt.started_at,
    expiresAt: attempt.expires_at,
    remainingSeconds,
    currentPosition: attempt.current_position || 1,
    questions,
    responses,
    markedForReview,
    visited,
  };
}

let chaptersCache: ReturnType<typeof getAllChapters> | null = null;

function getCachedChapters() {
  if (!chaptersCache) {
    chaptersCache = getAllChapters();
  }
  return chaptersCache;
}

function invalidateChaptersCache() {
  chaptersCache = null;
}

// ============================
// PUBLIC / STUDENT ENDPOINTS
// ============================

app.get(['/api/health', '/healthz'], (_req: Request, res: Response) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, status: 'ready' });
});

app.get('/api/chapters', (_req: Request, res: Response) => {
  try {
    const chapters = getCachedChapters();
    res.json({ chapters });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load chapters.' });
  }
});

app.get('/api/attempts/lookup', (req: Request, res: Response) => {
  try {
    const q = String(req.query.q ?? '').trim();
    const limit = 10;

    const rows = q
      ? (db
          .prepare(
            `
            SELECT a.id, a.student_name, a.chapter_id, a.marks_obtained, a.total_marks,
                   a.percentage, a.result_status, a.submitted_at,
                   c.chapter_number, c.title_en, c.title_hi
            FROM attempts a
            JOIN chapters c ON c.id = a.chapter_id
            WHERE a.status = 'submitted'
              AND (UPPER(a.id) LIKE UPPER(?) OR LOWER(a.student_name) LIKE LOWER(?))
            ORDER BY a.submitted_at DESC
            LIMIT ?
            `
          )
          .all(`%${q}%`, `%${q}%`, limit) as Array<{
          id: string;
          student_name: string;
          chapter_id: string;
          marks_obtained: number;
          total_marks: number;
          percentage: number;
          result_status: 'PASS' | 'FAIL';
          submitted_at: string;
          chapter_number: number;
          title_en: string;
          title_hi: string;
        }>)
      : (db
          .prepare(
            `
            SELECT a.id, a.student_name, a.chapter_id, a.marks_obtained, a.total_marks,
                   a.percentage, a.result_status, a.submitted_at,
                   c.chapter_number, c.title_en, c.title_hi
            FROM attempts a
            JOIN chapters c ON c.id = a.chapter_id
            WHERE a.status = 'submitted'
            ORDER BY a.submitted_at DESC
            LIMIT ?
            `
          )
          .all(limit) as Array<{
          id: string;
          student_name: string;
          chapter_id: string;
          marks_obtained: number;
          total_marks: number;
          percentage: number;
          result_status: 'PASS' | 'FAIL';
          submitted_at: string;
          chapter_number: number;
          title_en: string;
          title_hi: string;
        }>);

    const results = rows.map((r) => ({
      attemptId: r.id,
      studentName: r.student_name,
      chapterNumber: r.chapter_number,
      chapterTitleEn: r.title_en,
      chapterTitleHi: r.title_hi,
      marksObtained: r.marks_obtained ?? 0,
      totalMarks: r.total_marks ?? 100,
      percentage: r.percentage ?? 0,
      status: r.result_status === 'PASS' ? 'PASS' : 'FAIL',
      submittedAt: r.submitted_at,
    }));

    res.json({ results });
  } catch {
    res.status(500).json({ error: 'Failed to search submitted answer sheets.' });
  }
});

app.post('/api/attempts/start', (req: Request, res: Response) => {
  try {
    const { chapterId, studentName, instituteName, className } = req.body ?? {};
    const cleanName = typeof studentName === 'string' ? studentName.trim() : '';
    const cleanInstitute = typeof instituteName === 'string' ? instituteName.trim() : '';
    const cleanClass = typeof className === 'string' ? className.trim() : 'Class 12';

    if (cleanName.length < 2 || cleanName.length > 100) {
      res.status(400).json({ error: 'Please enter a valid full student name (2-100 characters).' });
      return;
    }
    if (cleanInstitute.length < 2 || cleanInstitute.length > 140) {
      res
        .status(400)
        .json({ error: 'Please enter a valid School / Coaching Institute name (2-140 characters).' });
      return;
    }
    if (cleanClass.length < 2 || cleanClass.length > 40) {
      res.status(400).json({ error: 'Please select a valid Class.' });
      return;
    }
    if (typeof chapterId !== 'string' || !chapterId.trim()) {
      res.status(400).json({ error: 'Please select a valid chapter.' });
      return;
    }

    const chapter = getChapterById(chapterId.trim());
    if (!chapter) {
      res.status(404).json({ error: 'Selected chapter not found.' });
      return;
    }

    const chapterQuestions = db
      .prepare(`SELECT id FROM questions WHERE chapter_id = ?`)
      .all(chapter.id) as Array<{ id: string }>;

    if (chapterQuestions.length === 0) {
      res.status(400).json({ error: 'No questions available for this chapter yet.' });
      return;
    }

    // Shuffle all chapter questions & pick up to targetQuestions (100)
    const shuffledQuestions = cryptoShuffle(chapterQuestions).slice(0, chapter.targetQuestions);

    // Shuffle the 4 option indices independently for every question in this attempt
    const sequence: StoredSequenceItem[] = shuffledQuestions.map((q) => ({
      questionId: q.id,
      optionOrder: cryptoShuffle([0, 1, 2, 3]) as [number, number, number, number],
    }));

    const attemptId = generateAttemptId(chapter.chapterNumber);
    const now = Date.now();
    const startedAt = new Date(now).toISOString();
    const expiresAt = new Date(now + chapter.durationMinutes * 60 * 1000).toISOString();

    db.prepare(
      `
      INSERT INTO attempts (
        id, chapter_id, student_name, institute_name, class_name,
        status, question_sequence_json, responses_json, marked_json, visited_json,
        started_at, expires_at, total_questions, unattempted_questions, total_marks
      ) VALUES (?, ?, ?, ?, ?, 'in_progress', ?, '{}', '[]', '[1]', ?, ?, ?, ?, ?)
      `
    ).run(
      attemptId,
      chapter.id,
      cleanName,
      cleanInstitute,
      cleanClass,
      JSON.stringify(sequence),
      startedAt,
      expiresAt,
      sequence.length,
      sequence.length,
      sequence.length
    );

    const attemptRow = db
      .prepare(`SELECT * FROM attempts WHERE id = ?`)
      .get(attemptId) as AttemptDbRow;
    const payload = hydrateActiveAttempt(attemptRow);
    res.status(201).json(payload);
  } catch (err) {
    res.status(500).json({ error: 'Unable to start quiz attempt.' });
  }
});

app.get('/api/attempts/:attemptId', (req: Request, res: Response) => {
  try {
    const attemptId = String(req.params.attemptId || '').trim();
    const attempt = db
      .prepare(`SELECT * FROM attempts WHERE id = ?`)
      .get(attemptId) as AttemptDbRow | undefined;

    if (!attempt) {
      res.status(404).json({ error: 'Quiz attempt not found.' });
      return;
    }

    if (attempt.status === 'submitted') {
      const chapter = getChapterById(attempt.chapter_id);
      if (!chapter) {
        res.status(404).json({ error: 'Chapter not found.' });
        return;
      }
      res.json({ status: 'submitted', result: buildAttemptResult(attempt, chapter) });
      return;
    }

    // If attempt was paused, unfreeze it and restore exact remaining time
    let activeRow = attempt;
    if (attempt.is_paused === 1) {
      const frozenSec = Math.max(1, attempt.paused_remaining_seconds ?? 60);
      const resumedExpiresAt = new Date(Date.now() + frozenSec * 1000).toISOString();
      db.prepare(
        `
        UPDATE attempts
        SET is_paused = 0, paused_remaining_seconds = NULL, expires_at = ?
        WHERE id = ? AND status = 'in_progress'
        `
      ).run(resumedExpiresAt, attempt.id);
      activeRow = db
        .prepare(`SELECT * FROM attempts WHERE id = ?`)
        .get(attempt.id) as AttemptDbRow;
    } else {
      // Auto-submit on server if countdown timer has already expired
      const remainingMs = new Date(attempt.expires_at).getTime() - Date.now();
      if (remainingMs <= 0) {
        const result = finalizeAttempt(attempt.id);
        res.json({ status: 'submitted', result });
        return;
      }
    }

    const hydrated = hydrateActiveAttempt(activeRow);
    res.json(hydrated);
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve quiz attempt.' });
  }
});

function sanitizeAttemptProgressInput(
  body: Record<string, unknown>,
  attempt: AttemptDbRow
): {
  cleanResponses: Record<string, number>;
  cleanMarked: number[];
  cleanVisited: number[];
  cleanCurrentPosition: number;
} {
  const { responses, markedForReview, visited, currentPosition } = body ?? {};
  const maxQ = attempt.total_questions;

  const cleanResponses: Record<string, number> = {};
  if (responses && typeof responses === 'object') {
    for (const [k, v] of Object.entries(responses)) {
      const pos = Number(k);
      if (
        Number.isInteger(pos) &&
        pos >= 1 &&
        pos <= maxQ &&
        typeof v === 'number' &&
        Number.isInteger(v) &&
        v >= 0 &&
        v <= 3
      ) {
        cleanResponses[String(pos)] = v;
      }
    }
  }

  const cleanMarked = Array.isArray(markedForReview)
    ? Array.from(
        new Set(
          markedForReview.filter(
            (n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= maxQ
          )
        )
      )
    : JSON.parse(attempt.marked_json || '[]');

  const cleanVisited = Array.isArray(visited)
    ? Array.from(
        new Set(
          visited.filter(
            (n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= maxQ
          )
        )
      )
    : JSON.parse(attempt.visited_json || '[1]');

  const posNum = Number(currentPosition);
  const cleanCurrentPosition =
    Number.isInteger(posNum) && posNum >= 1 && posNum <= maxQ
      ? posNum
      : attempt.current_position || 1;

  return { cleanResponses, cleanMarked, cleanVisited, cleanCurrentPosition };
}

app.patch('/api/attempts/:attemptId/progress', (req: Request, res: Response) => {
  try {
    const attemptId = String(req.params.attemptId || '').trim();
    let attempt = db
      .prepare(`SELECT * FROM attempts WHERE id = ?`)
      .get(attemptId) as AttemptDbRow | undefined;

    if (!attempt && req.body?.recovery) {
      attempt = recoverMissingAttempt(attemptId, req.body.recovery) ?? undefined;
    }

    if (!attempt) {
      res.status(404).json({ error: 'Quiz attempt not found.' });
      return;
    }

    if (attempt.status === 'submitted') {
      res.status(409).json({ error: 'Attempt has already been submitted.' });
      return;
    }

    if (attempt.is_paused === 1) {
      res.json({ ok: true, remainingSeconds: attempt.paused_remaining_seconds ?? 0 });
      return;
    }

    if (new Date(attempt.expires_at).getTime() <= Date.now()) {
      const result = finalizeAttempt(attempt.id);
      res.status(409).json({ error: 'Exam timer expired. Quiz was auto-submitted.', result });
      return;
    }

    const { cleanResponses, cleanMarked, cleanVisited, cleanCurrentPosition } =
      sanitizeAttemptProgressInput(req.body ?? {}, attempt);

    db.prepare(
      `
      UPDATE attempts
      SET responses_json = ?, marked_json = ?, visited_json = ?, current_position = ?
      WHERE id = ? AND status = 'in_progress' AND is_paused = 0
      `
    ).run(
      JSON.stringify(cleanResponses),
      JSON.stringify(cleanMarked),
      JSON.stringify(cleanVisited),
      cleanCurrentPosition,
      attempt.id
    );

    const remainingSeconds = Math.max(
      0,
      Math.floor((new Date(attempt.expires_at).getTime() - Date.now()) / 1000)
    );
    res.json({ ok: true, remainingSeconds });
  } catch (err) {
    res.status(500).json({ error: 'Failed to save quiz progress.' });
  }
});

app.post('/api/attempts/:attemptId/pause', (req: Request, res: Response) => {
  try {
    const attemptId = String(req.params.attemptId || '').trim();
    let attempt = db
      .prepare(`SELECT * FROM attempts WHERE id = ?`)
      .get(attemptId) as AttemptDbRow | undefined;

    if (!attempt && req.body?.recovery) {
      attempt = recoverMissingAttempt(attemptId, req.body.recovery) ?? undefined;
    }

    if (!attempt) {
      res.status(404).json({ error: 'Quiz attempt not found.' });
      return;
    }

    if (attempt.status === 'submitted') {
      res.status(409).json({ error: 'Attempt has already been submitted.' });
      return;
    }

    const remainingSeconds =
      attempt.is_paused === 1 && typeof attempt.paused_remaining_seconds === 'number'
        ? Math.max(1, attempt.paused_remaining_seconds)
        : Math.max(1, Math.floor((new Date(attempt.expires_at).getTime() - Date.now()) / 1000));

    const { cleanResponses, cleanMarked, cleanVisited, cleanCurrentPosition } =
      sanitizeAttemptProgressInput(req.body ?? {}, attempt);

    db.prepare(
      `
      UPDATE attempts
      SET
        responses_json = ?,
        marked_json = ?,
        visited_json = ?,
        current_position = ?,
        is_paused = 1,
        paused_remaining_seconds = ?
      WHERE id = ? AND status = 'in_progress'
      `
    ).run(
      JSON.stringify(cleanResponses),
      JSON.stringify(cleanMarked),
      JSON.stringify(cleanVisited),
      cleanCurrentPosition,
      remainingSeconds,
      attempt.id
    );

    res.json({
      ok: true,
      attemptId: attempt.id,
      remainingSeconds,
      currentPosition: cleanCurrentPosition,
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to pause quiz attempt.' });
  }
});

app.post('/api/attempts/:attemptId/submit', (req: Request, res: Response) => {
  try {
    const attemptId = String(req.params.attemptId || '').trim();
    const { responses, recovery } = req.body ?? {};
    let result = finalizeAttempt(attemptId, responses);
    if (!result && recovery) {
      const recovered = recoverMissingAttempt(attemptId, recovery);
      if (recovered) {
        result = finalizeAttempt(attemptId, responses);
      }
    }
    if (!result) {
      res.status(404).json({ error: 'Quiz attempt not found.' });
      return;
    }
    res.json({ result });
  } catch (err) {
    res.status(500).json({ error: 'Failed to submit quiz.' });
  }
});

app.get('/api/attempts/:attemptId/result', (req: Request, res: Response) => {
  try {
    const attemptId = String(req.params.attemptId || '').trim();
    const attempt = db
      .prepare(`SELECT * FROM attempts WHERE id = ?`)
      .get(attemptId) as AttemptDbRow | undefined;

    if (!attempt) {
      res.status(404).json({ error: 'Quiz attempt not found.' });
      return;
    }
    if (attempt.status !== 'submitted') {
      res.status(403).json({ error: 'Result is hidden until the exam is finalized.' });
      return;
    }
    const chapter = getChapterById(attempt.chapter_id);
    if (!chapter) {
      res.status(404).json({ error: 'Chapter not found.' });
      return;
    }
    res.json({ result: buildAttemptResult(attempt, chapter) });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load result.' });
  }
});

app.get('/api/attempts/:attemptId/answer-sheet', (req: Request, res: Response) => {
  try {
    const attemptId = String(req.params.attemptId || '').trim();
    const attempt = db
      .prepare(`SELECT status FROM attempts WHERE id = ?`)
      .get(attemptId) as { status: 'in_progress' | 'submitted' } | undefined;

    if (!attempt) {
      res.status(404).json({ error: 'Quiz attempt not found.' });
      return;
    }
    if (attempt.status !== 'submitted') {
      res.status(403).json({ error: 'Answer sheet is locked until the exam is submitted.' });
      return;
    }

    const answerSheet = buildAttemptAnswerSheet(attemptId);
    if (!answerSheet) {
      res.status(404).json({ error: 'Answer sheet data not found.' });
      return;
    }
    res.json(answerSheet);
  } catch (err) {
    res.status(500).json({ error: 'Failed to load answer sheet.' });
  }
});

app.get(
  '/api/attempts/:attemptId/answer-sheet/:position/explain',
  async (req: Request, res: Response) => {
    try {
      const attemptId = String(req.params.attemptId || '').trim();
      const position = Number(req.params.position);
      if (!Number.isInteger(position) || position < 1) {
        res.status(400).json({ error: 'Invalid question number.' });
        return;
      }

      const attempt = db
        .prepare(`SELECT status, question_sequence_json FROM attempts WHERE id = ?`)
        .get(attemptId) as { status: 'in_progress' | 'submitted'; question_sequence_json: string } | undefined;

      if (!attempt) {
        res.status(404).json({ error: 'Quiz attempt not found.' });
        return;
      }
      if (attempt.status !== 'submitted') {
        res.status(403).json({ error: 'Answer descriptions are locked until submission.' });
        return;
      }

      const sequence = JSON.parse(attempt.question_sequence_json) as StoredSequenceItem[];
      const seqItem = sequence[position - 1];
      if (!seqItem) {
        res.status(404).json({ error: 'Question not found in this attempt.' });
        return;
      }

      const cached = getCachedAnswerDescriptions([seqItem.questionId]).get(seqItem.questionId);
      if (cached) {
        res.json({
          answerDescEn: cached.answer_desc_en,
          answerDescHi: cached.answer_desc_hi,
        });
        return;
      }

      const q = db
        .prepare(`SELECT * FROM questions WHERE id = ?`)
        .get(seqItem.questionId) as QuestionDbRow | undefined;
      if (!q) {
        res.status(404).json({ error: 'Question record not found.' });
        return;
      }

      const baseOptions: BilingualOption[] = [
        { hi: q.option_a_hi, en: q.option_a_en },
        { hi: q.option_b_hi, en: q.option_b_en },
        { hi: q.option_c_hi, en: q.option_c_en },
        { hi: q.option_d_hi, en: q.option_d_en },
      ];
      const correctOpt = baseOptions[q.correct_index] || baseOptions[0];

      const generated = await generatePureAnswerDescription({
        questionEn: q.question_en,
        questionHi: q.question_hi,
        correctOptionEn: correctOpt.en,
        correctOptionHi: correctOpt.hi,
      });

      saveCachedAnswerDescription(q.id, generated.answerDescEn, generated.answerDescHi);
      res.json(generated);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load answer description.';
      res.status(500).json({ error: message });
    }
  }
);

// ============================
// ADMIN AUTHENTICATION
// ============================

app.get('/api/admin/auth-status', (_req: Request, res: Response) => {
  res.json(getAdminAuthStatus());
});

app.post('/api/admin/setup', (req: Request, res: Response) => {
  const { password } = req.body ?? {};
  const outcome = setupFirstRunAdminPassword(password);
  if (!outcome.ok) {
    res.status(400).json({ error: outcome.error });
    return;
  }
  const session = issueAdminToken();
  res.status(201).json({ ok: true, token: session.token, expiresAt: session.expiresAt });
});

app.post('/api/admin/login', (req: Request, res: Response) => {
  const rate = checkLoginRateLimit(req);
  if (!rate.allowed) {
    res.status(429).json({
      error: `Too many failed login attempts. Try again in ${rate.retryAfterSec} seconds.`,
    });
    return;
  }

  const status = getAdminAuthStatus();
  if (!status.configured) {
    res.status(400).json({ error: 'Admin password has not been configured yet.' });
    return;
  }

  const { password } = req.body ?? {};
  if (!verifyAdminPassword(password)) {
    recordLoginFailure(req);
    res.status(401).json({ error: 'Incorrect admin password.' });
    return;
  }

  clearLoginFailures(req);
  const session = issueAdminToken();
  res.json({ ok: true, token: session.token, expiresAt: session.expiresAt });
});

// ============================
// PROTECTED ADMIN ENDPOINTS
// ============================

app.get('/api/admin/stats', requireAdmin, (_req: Request, res: Response) => {
  try {
    res.json(getAdminOverviewStats());
  } catch (err) {
    res.status(500).json({ error: 'Failed to load analytics.' });
  }
});

app.post('/api/admin/chapters', requireAdmin, (req: Request, res: Response) => {
  try {
    const {
      chapterNumber,
      unitNumber,
      unitNameEn,
      unitNameHi,
      titleEn,
      titleHi,
      targetQuestions,
      totalMarks,
      durationMinutes,
      passingPercentage,
    } = req.body ?? {};

    const num = Number(chapterNumber);
    if (!Number.isInteger(num) || num < 1 || num > 99) {
      res.status(400).json({ error: 'Valid chapter number (1-99) is required.' });
      return;
    }
    if (typeof titleEn !== 'string' || !titleEn.trim() || typeof titleHi !== 'string' || !titleHi.trim()) {
      res.status(400).json({ error: 'Both English and Hindi chapter titles are required.' });
      return;
    }

    const id = `bio12-ch${String(num).padStart(2, '0')}-${crypto.randomBytes(2).toString('hex')}`;
    const now = new Date().toISOString();

    db.prepare(
      `
      INSERT INTO chapters (
        id, subject_id, chapter_number, unit_number, unit_name_en, unit_name_hi,
        title_en, title_hi, target_questions, total_marks, duration_minutes, passing_percentage, created_at
      ) VALUES (?, 'bseb-bio-12', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
    ).run(
      id,
      num,
      String(unitNumber || 'Unit XI').trim(),
      String(unitNameEn || 'Biology').trim(),
      String(unitNameHi || 'जीव विज्ञान').trim(),
      titleEn.trim(),
      titleHi.trim(),
      Number(targetQuestions) || 100,
      Number(totalMarks) || 100,
      Number(durationMinutes) || 90,
      Number(passingPercentage) || 33,
      now
    );

    invalidateChaptersCache();
    res.status(201).json({ chapter: getChapterById(id) });
  } catch (err) {
    res.status(500).json({ error: 'Failed to create chapter.' });
  }
});

app.get('/api/admin/chapters/:chapterId/questions', requireAdmin, (req: Request, res: Response) => {
  try {
    const chapterId = String(req.params.chapterId || '').trim();
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    let rows: QuestionDbRow[];
    if (search) {
      const pattern = `%${search}%`;
      rows = db
        .prepare(
          `
          SELECT * FROM questions
          WHERE chapter_id = ?
            AND (
              LOWER(question_en) LIKE ?
              OR question_hi LIKE ?
              OR LOWER(option_a_en) LIKE ?
              OR LOWER(option_b_en) LIKE ?
              OR LOWER(option_c_en) LIKE ?
              OR LOWER(option_d_en) LIKE ?
            )
          ORDER BY id ASC
          `
        )
        .all(chapterId, pattern, pattern, pattern, pattern, pattern, pattern) as QuestionDbRow[];
    } else {
      rows = db
        .prepare(`SELECT * FROM questions WHERE chapter_id = ? ORDER BY id ASC`)
        .all(chapterId) as QuestionDbRow[];
    }

    res.json({ questions: rows.map(rowToAdminQuestion) });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load chapter questions.' });
  }
});

function validateQuestionPayload(body: Record<string, unknown>): {
  ok: boolean;
  error?: string;
  data?: {
    questionHi: string;
    questionEn: string;
    options: [BilingualOption, BilingualOption, BilingualOption, BilingualOption];
    correctIndex: number;
    topicTag: string;
  };
} {
  const questionHi = typeof body.questionHi === 'string' ? body.questionHi.trim() : '';
  const questionEn = typeof body.questionEn === 'string' ? body.questionEn.trim() : '';
  const correctIndex = Number(body.correctIndex);
  const topicTag = typeof body.topicTag === 'string' ? body.topicTag.trim() : '';
  const rawOptions = body.options;

  if (!questionHi || !questionEn) {
    return { ok: false, error: 'Both Hindi and English question texts are required.' };
  }
  if (!Array.isArray(rawOptions) || rawOptions.length !== 4) {
    return { ok: false, error: 'Exactly 4 bilingual options are required.' };
  }
  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) {
    return { ok: false, error: 'Correct answer index must be 0 (A), 1 (B), 2 (C), or 3 (D).' };
  }

  const parsedOptions: BilingualOption[] = [];
  for (const opt of rawOptions) {
    if (
      !opt ||
      typeof opt !== 'object' ||
      typeof (opt as BilingualOption).hi !== 'string' ||
      typeof (opt as BilingualOption).en !== 'string' ||
      !(opt as BilingualOption).hi.trim() ||
      !(opt as BilingualOption).en.trim()
    ) {
      return { ok: false, error: 'Each option must include both Hindi and English text.' };
    }
    parsedOptions.push({
      hi: (opt as BilingualOption).hi.trim(),
      en: (opt as BilingualOption).en.trim(),
    });
  }

  return {
    ok: true,
    data: {
      questionHi,
      questionEn,
      options: parsedOptions as [BilingualOption, BilingualOption, BilingualOption, BilingualOption],
      correctIndex,
      topicTag,
    },
  };
}

app.post('/api/admin/chapters/:chapterId/questions', requireAdmin, (req: Request, res: Response) => {
  try {
    const chapterId = String(req.params.chapterId || '').trim();
    const chapter = getChapterById(chapterId);
    if (!chapter) {
      res.status(404).json({ error: 'Chapter not found.' });
      return;
    }

    const validation = validateQuestionPayload(req.body ?? {});
    if (!validation.ok || !validation.data) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const { questionHi, questionEn, options, correctIndex, topicTag } = validation.data;
    const id = `${chapterId}-custom-${crypto.randomBytes(4).toString('hex')}`;
    const now = new Date().toISOString();

    db.prepare(
      `
      INSERT INTO questions (
        id, chapter_id, question_hi, question_en,
        option_a_hi, option_a_en, option_b_hi, option_b_en,
        option_c_hi, option_c_en, option_d_hi, option_d_en,
        correct_index, topic_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
    ).run(
      id,
      chapterId,
      questionHi,
      questionEn,
      options[0].hi,
      options[0].en,
      options[1].hi,
      options[1].en,
      options[2].hi,
      options[2].en,
      options[3].hi,
      options[3].en,
      correctIndex,
      topicTag,
      now,
      now
    );

    invalidateChaptersCache();
    const created = db.prepare(`SELECT * FROM questions WHERE id = ?`).get(id) as QuestionDbRow;
    res.status(201).json({ question: rowToAdminQuestion(created) });
  } catch (err) {
    res.status(500).json({ error: 'Failed to add question.' });
  }
});

app.put('/api/admin/questions/:id', requireAdmin, (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || '').trim();
    const existing = db
      .prepare(`SELECT * FROM questions WHERE id = ?`)
      .get(id) as QuestionDbRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }

    const validation = validateQuestionPayload(req.body ?? {});
    if (!validation.ok || !validation.data) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const { questionHi, questionEn, options, correctIndex, topicTag } = validation.data;
    const now = new Date().toISOString();

    db.prepare(
      `
      UPDATE questions
      SET
        question_hi = ?,
        question_en = ?,
        option_a_hi = ?, option_a_en = ?,
        option_b_hi = ?, option_b_en = ?,
        option_c_hi = ?, option_c_en = ?,
        option_d_hi = ?, option_d_en = ?,
        correct_index = ?,
        topic_tag = ?,
        updated_at = ?
      WHERE id = ?
      `
    ).run(
      questionHi,
      questionEn,
      options[0].hi,
      options[0].en,
      options[1].hi,
      options[1].en,
      options[2].hi,
      options[2].en,
      options[3].hi,
      options[3].en,
      correctIndex,
      topicTag,
      now,
      id
    );

    const updated = db.prepare(`SELECT * FROM questions WHERE id = ?`).get(id) as QuestionDbRow;
    res.json({ question: rowToAdminQuestion(updated) });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update question.' });
  }
});

app.delete('/api/admin/questions/:id', requireAdmin, (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || '').trim();
    const result = db.prepare(`DELETE FROM questions WHERE id = ?`).run(id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    invalidateChaptersCache();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete question.' });
  }
});

app.post('/api/admin/chapters/:chapterId/import', requireAdmin, (req: Request, res: Response) => {
  try {
    const chapterId = String(req.params.chapterId || '').trim();
    const chapter = getChapterById(chapterId);
    if (!chapter) {
      res.status(404).json({ error: 'Chapter not found.' });
      return;
    }

    const { questions, replaceExisting } = req.body ?? {};
    if (!Array.isArray(questions) || questions.length === 0) {
      res.status(400).json({ error: 'Provide a non-empty array of bilingual questions.' });
      return;
    }

    const validItems: Array<NonNullable<ReturnType<typeof validateQuestionPayload>['data']>> = [];
    for (const item of questions) {
      if (!item || typeof item !== 'object') continue;
      const v = validateQuestionPayload(item as Record<string, unknown>);
      if (v.ok && v.data) {
        validItems.push(v.data);
      }
    }

    if (validItems.length === 0) {
      res.status(400).json({ error: 'No valid bilingual questions found in import payload.' });
      return;
    }

    const now = new Date().toISOString();
    const insertStmt = db.prepare(
      `
      INSERT INTO questions (
        id, chapter_id, question_hi, question_en,
        option_a_hi, option_a_en, option_b_hi, option_b_en,
        option_c_hi, option_c_en, option_d_hi, option_d_en,
        correct_index, topic_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
    );

    const tx = db.transaction(() => {
      if (replaceExisting === true) {
        db.prepare(`DELETE FROM questions WHERE chapter_id = ?`).run(chapterId);
      }
      for (const item of validItems) {
        const id = `${chapterId}-imp-${crypto.randomBytes(4).toString('hex')}`;
        insertStmt.run(
          id,
          chapterId,
          item.questionHi,
          item.questionEn,
          item.options[0].hi,
          item.options[0].en,
          item.options[1].hi,
          item.options[1].en,
          item.options[2].hi,
          item.options[2].en,
          item.options[3].hi,
          item.options[3].en,
          item.correctIndex,
          item.topicTag,
          now,
          now
        );
      }
    });

    tx();
    invalidateChaptersCache();
    res.json({ ok: true, importedCount: validItems.length });
  } catch (err) {
    res.status(500).json({ error: 'Bulk import failed.' });
  }
});

app.post(
  '/api/admin/chapters/:chapterId/generate-from-pdf',
  requireAdmin,
  upload.fields([
    { name: 'hindiPdf', maxCount: 1 },
    { name: 'englishPdf', maxCount: 1 },
  ]),
  async (req: Request, res: Response) => {
    try {
      const chapterId = String(req.params.chapterId || '').trim();
      const chapter = getChapterById(chapterId);
      if (!chapter) {
        res.status(404).json({ error: 'Chapter not found.' });
        return;
      }

      const files = req.files as Record<string, Express.Multer.File[]> | undefined;
      const hindiFile = files?.hindiPdf?.[0];
      const englishFile = files?.englishPdf?.[0];

      if (!hindiFile && !englishFile) {
        res.status(400).json({ error: 'Upload at least one NCERT PDF file (Hindi or English).' });
        return;
      }

      const requestedCount = Math.max(
        5,
        Math.min(100, Number(req.body?.count) || 25)
      );
      const replaceExisting = req.body?.replaceExisting === 'true';

      const existingRows = replaceExisting
        ? []
        : (db
            .prepare(`SELECT question_en FROM questions WHERE chapter_id = ?`)
            .all(chapterId) as Array<{ question_en: string }>);

      const generated = await generateQuestionsFromNcertPdfs({
        hindiPdfBase64: hindiFile ? hindiFile.buffer.toString('base64') : undefined,
        englishPdfBase64: englishFile ? englishFile.buffer.toString('base64') : undefined,
        chapterNumber: chapter.chapterNumber,
        chapterTitleEn: chapter.titleEn,
        chapterTitleHi: chapter.titleHi,
        count: requestedCount,
        existingEnglishQuestions: existingRows.map((r) => r.question_en),
      });

      if (generated.length === 0) {
        res.status(422).json({
          error: 'Could not extract valid bilingual MCQs from the uploaded PDF(s). Try a clearer chapter PDF.',
        });
        return;
      }

      const now = new Date().toISOString();
      const insertStmt = db.prepare(
        `
        INSERT INTO questions (
          id, chapter_id, question_hi, question_en,
          option_a_hi, option_a_en, option_b_hi, option_b_en,
          option_c_hi, option_c_en, option_d_hi, option_d_en,
          correct_index, topic_tag, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `
      );

      const tx = db.transaction(() => {
        if (replaceExisting) {
          db.prepare(`DELETE FROM questions WHERE chapter_id = ?`).run(chapterId);
        }
        for (const item of generated) {
          const id = `${chapterId}-pdf-${crypto.randomBytes(4).toString('hex')}`;
          insertStmt.run(
            id,
            chapterId,
            item.questionHi,
            item.questionEn,
            item.options[0].hi,
            item.options[0].en,
            item.options[1].hi,
            item.options[1].en,
            item.options[2].hi,
            item.options[2].en,
            item.options[3].hi,
            item.options[3].en,
            item.correctIndex,
            item.topicTag || 'NCERT PDF',
            now,
            now
          );
        }
      });

      tx();
      invalidateChaptersCache();
      res.json({
        ok: true,
        generatedCount: generated.length,
        chapter: getChapterById(chapterId),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'PDF MCQ generation failed.';
      res.status(500).json({ error: message });
    }
  }
);

function queryFilteredAttempts(query: Request['query']): AttemptResult[] {
  const search = typeof query.search === 'string' ? query.search.trim().toLowerCase() : '';
  const institute = typeof query.institute === 'string' ? query.institute.trim() : '';
  const chapterId = typeof query.chapterId === 'string' ? query.chapterId.trim() : '';
  const resultFilter = typeof query.resultStatus === 'string' ? query.resultStatus.trim() : '';
  const sortBy = typeof query.sortBy === 'string' ? query.sortBy.trim() : 'recent';

  const clauses: string[] = [`status = 'submitted'`];
  const params: unknown[] = [];

  if (search) {
    clauses.push(`(LOWER(student_name) LIKE ? OR LOWER(id) LIKE ? OR LOWER(institute_name) LIKE ?)`);
    const p = `%${search}%`;
    params.push(p, p, p);
  }
  if (institute && institute !== 'ALL') {
    clauses.push(`institute_name = ?`);
    params.push(institute);
  }
  if (chapterId && chapterId !== 'ALL') {
    clauses.push(`chapter_id = ?`);
    params.push(chapterId);
  }
  if (resultFilter === 'PASS' || resultFilter === 'FAIL') {
    clauses.push(`result_status = ?`);
    params.push(resultFilter);
  }

  let orderBy = `submitted_at DESC`;
  if (sortBy === 'score_desc') {
    orderBy = `percentage DESC, marks_obtained DESC, time_taken_seconds ASC`;
  } else if (sortBy === 'score_asc') {
    orderBy = `percentage ASC, marks_obtained ASC`;
  } else if (sortBy === 'name_asc') {
    orderBy = `LOWER(student_name) ASC`;
  }

  const rows = db
    .prepare(`SELECT * FROM attempts WHERE ${clauses.join(' AND ')} ORDER BY ${orderBy} LIMIT 1000`)
    .all(...params) as AttemptDbRow[];

  const chapterMap = new Map(getAllChapters().map((c) => [c.id, c]));
  const results: AttemptResult[] = [];
  for (const row of rows) {
    const ch = chapterMap.get(row.chapter_id);
    if (ch) results.push(buildAttemptResult(row, ch));
  }
  return results;
}

app.get('/api/admin/attempts', requireAdmin, (req: Request, res: Response) => {
  try {
    const attempts = queryFilteredAttempts(req.query);
    res.json({ attempts });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load student attempts.' });
  }
});

app.get('/api/admin/institutes', requireAdmin, (_req: Request, res: Response) => {
  try {
    const rows = db
      .prepare(
        `SELECT DISTINCT institute_name FROM attempts WHERE status = 'submitted' ORDER BY institute_name ASC`
      )
      .all() as Array<{ institute_name: string }>;
    res.json({ institutes: rows.map((r) => r.institute_name) });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load institutes.' });
  }
});

app.get('/api/admin/export', requireAdmin, (req: Request, res: Response) => {
  try {
    const format = req.query.format === 'xlsx' ? 'xlsx' : 'csv';
    const attempts = queryFilteredAttempts(req.query);

    const exportRows = attempts.map((a) => ({
      'Attempt ID': a.attemptId,
      'Student Name': a.studentName,
      'Institute Name': a.instituteName,
      Class: a.className,
      'Chapter No.': a.chapterNumber,
      'Chapter Title (English)': a.chapterTitleEn,
      'Chapter Title (Hindi)': a.chapterTitleHi,
      'Total Questions': a.totalQuestions,
      Attempted: a.attemptedQuestions,
      Correct: a.correctAnswers,
      Incorrect: a.incorrectAnswers,
      Unattempted: a.unattemptedQuestions,
      'Marks Obtained': a.marksObtained,
      'Total Marks': a.totalMarks,
      'Percentage (%)': a.percentage,
      Status: a.status,
      'Time Taken': formatDurationClock(a.timeTakenSeconds),
      'Submitted At': new Date(a.submittedAt).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
      }),
    }));

    const timestamp = new Date().toISOString().slice(0, 10);

    if (format === 'xlsx') {
      const safeRows = exportRows.map((row) => {
        const cleaned: Record<string, string | number> = {};
        for (const [k, v] of Object.entries(row)) {
          if (typeof v === 'string' && /^[=+\-@\t\r]/.test(v.trimStart())) {
            cleaned[k] = `'${v}`;
          } else {
            cleaned[k] = v;
          }
        }
        return cleaned;
      });
      const ws = XLSX.utils.json_to_sheet(safeRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'BSEB Quiz Results');
      const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="bseb-class12-biology-results-${timestamp}.xlsx"`
      );
      res.send(buffer);
      return;
    }

    const headers =
      exportRows.length > 0
        ? Object.keys(exportRows[0])
        : [
            'Attempt ID',
            'Student Name',
            'Institute Name',
            'Class',
            'Chapter No.',
            'Chapter Title (English)',
            'Chapter Title (Hindi)',
            'Total Questions',
            'Attempted',
            'Correct',
            'Incorrect',
            'Unattempted',
            'Marks Obtained',
            'Total Marks',
            'Percentage (%)',
            'Status',
            'Time Taken',
            'Submitted At',
          ];

    const csvLines = [
      headers.map((h) => sanitizeCsvCell(h)).join(','),
      ...exportRows.map((row) =>
        headers.map((h) => sanitizeCsvCell(row[h as keyof typeof row])).join(',')
      ),
    ];

    // Add UTF-8 BOM so Excel displays Devanagari chapter titles cleanly
    const csvContent = '\uFEFF' + csvLines.join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="bseb-class12-biology-results-${timestamp}.csv"`
    );
    res.send(csvContent);
  } catch (err) {
    res.status(500).json({ error: 'Failed to export results.' });
  }
});

// Express error handler (e.g., Multer file type / size errors)
app.use((err: Error, _req: Request, res: Response, _next: express.NextFunction) => {
  res.status(400).json({ error: err.message || 'Request error.' });
});

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), { maxAge: '1y', immutable: true })
    );
    app.use(
      '/src/assets',
      express.static(path.join(distDir, 'src/assets'), { maxAge: '7d' })
    );
    app.use(express.static(distDir, { maxAge: '1h' }));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BSEB Class 12 Biology Quiz Platform running on http://localhost:${PORT}`);

    // On Render free tier, ping public /api/health every 12 minutes to reduce idle sleep
    const renderUrl = process.env.RENDER_EXTERNAL_URL?.trim().replace(/\/+$/, '');
    if (renderUrl) {
      const intervalMs = 12 * 60 * 1000;
      const keepAlive = setInterval(() => {
        fetch(`${renderUrl}/api/health`).catch(() => {
          // ignore transient network errors
        });
      }, intervalMs);
      keepAlive.unref();
    }
  });
}

startServer();
