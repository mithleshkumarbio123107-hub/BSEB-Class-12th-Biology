import type {
  ActiveAttemptResponse,
  AdminOverviewStats,
  AdminQuestionRecord,
  AttemptAnswerSheet,
  AttemptRecoveryPayload,
  AttemptResult,
  BilingualOption,
  ChapterSummary,
  RecentSubmittedAttempt,
  StudentRegistrationData,
} from '../types/quiz';

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  adminToken?: string | null
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (adminToken) {
    headers.set('Authorization', `Bearer ${adminToken}`);
  }

  const res = await fetch(url, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const message =
      (data && typeof data.error === 'string' && data.error) ||
      `Request failed with status ${res.status}`;
    throw new Error(message);
  }
  return data as T;
}

// Public & Student Exam APIs
export async function fetchChapters(): Promise<ChapterSummary[]> {
  const res = await requestJson<{ chapters: ChapterSummary[] }>('/api/chapters');
  return res.chapters;
}

export async function startQuizAttempt(
  chapterId: string,
  student: StudentRegistrationData
): Promise<ActiveAttemptResponse> {
  return requestJson<ActiveAttemptResponse>('/api/attempts/start', {
    method: 'POST',
    body: JSON.stringify({
      chapterId,
      studentName: student.studentName,
      instituteName: student.instituteName,
      className: student.className,
    }),
  });
}

export async function fetchAttempt(
  attemptId: string
): Promise<ActiveAttemptResponse | { status: 'submitted'; result: AttemptResult }> {
  return requestJson<ActiveAttemptResponse | { status: 'submitted'; result: AttemptResult }>(
    `/api/attempts/${encodeURIComponent(attemptId)}`
  );
}

export async function saveAttemptProgress(
  attemptId: string,
  payload: {
    responses: Record<number, number>;
    markedForReview: number[];
    visited: number[];
    currentPosition: number;
    recovery?: AttemptRecoveryPayload;
  }
): Promise<{ ok: boolean; remainingSeconds: number }> {
  return requestJson<{ ok: boolean; remainingSeconds: number }>(
    `/api/attempts/${encodeURIComponent(attemptId)}/progress`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export async function pauseQuizAttempt(
  attemptId: string,
  payload: {
    responses: Record<number, number>;
    markedForReview: number[];
    visited: number[];
    currentPosition: number;
    recovery?: AttemptRecoveryPayload;
  }
): Promise<{ ok: boolean; attemptId: string; remainingSeconds: number; currentPosition: number }> {
  return requestJson<{
    ok: boolean;
    attemptId: string;
    remainingSeconds: number;
    currentPosition: number;
  }>(`/api/attempts/${encodeURIComponent(attemptId)}/pause`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function submitQuizAttempt(
  attemptId: string,
  responses: Record<number, number>,
  recovery?: AttemptRecoveryPayload
): Promise<AttemptResult> {
  const res = await requestJson<{ result: AttemptResult }>(
    `/api/attempts/${encodeURIComponent(attemptId)}/submit`,
    {
      method: 'POST',
      body: JSON.stringify({ responses, recovery }),
    }
  );
  return res.result;
}

export async function fetchAttemptAnswerSheet(attemptId: string): Promise<AttemptAnswerSheet> {
  return requestJson<AttemptAnswerSheet>(
    `/api/attempts/${encodeURIComponent(attemptId)}/answer-sheet`
  );
}

export async function fetchQuestionAnswerDescription(
  attemptId: string,
  position: number
): Promise<{ answerDescEn: string; answerDescHi: string }> {
  return requestJson<{ answerDescEn: string; answerDescHi: string }>(
    `/api/attempts/${encodeURIComponent(attemptId)}/answer-sheet/${position}/explain`
  );
}

export async function lookupSubmittedAttempts(query: string): Promise<RecentSubmittedAttempt[]> {
  const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
  const res = await requestJson<{ results: RecentSubmittedAttempt[] }>(`/api/attempts/lookup${qs}`);
  return res.results;
}

// Admin Auth APIs
export async function fetchAdminAuthStatus(): Promise<{
  configured: boolean;
  envLocked: boolean;
}> {
  return requestJson('/api/admin/auth-status');
}

export async function setupAdminPassword(
  password: string
): Promise<{ ok: boolean; token: string; expiresAt: string }> {
  return requestJson('/api/admin/setup', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
}

export async function loginAdmin(
  password: string
): Promise<{ ok: boolean; token: string; expiresAt: string }> {
  return requestJson('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
}

// Protected Admin APIs
export async function fetchAdminStats(token: string): Promise<AdminOverviewStats> {
  return requestJson('/api/admin/stats', {}, token);
}

export async function createAdminChapter(
  token: string,
  payload: {
    chapterNumber: number;
    unitNumber: string;
    unitNameEn: string;
    unitNameHi: string;
    titleEn: string;
    titleHi: string;
    targetQuestions: number;
    totalMarks: number;
    durationMinutes: number;
    passingPercentage: number;
  }
): Promise<ChapterSummary> {
  const res = await requestJson<{ chapter: ChapterSummary }>(
    '/api/admin/chapters',
    { method: 'POST', body: JSON.stringify(payload) },
    token
  );
  return res.chapter;
}

export async function fetchChapterQuestionsAdmin(
  token: string,
  chapterId: string,
  search = ''
): Promise<AdminQuestionRecord[]> {
  const qs = search ? `?search=${encodeURIComponent(search)}` : '';
  const res = await requestJson<{ questions: AdminQuestionRecord[] }>(
    `/api/admin/chapters/${encodeURIComponent(chapterId)}/questions${qs}`,
    {},
    token
  );
  return res.questions;
}

export interface QuestionUpsertPayload {
  questionHi: string;
  questionEn: string;
  options: [BilingualOption, BilingualOption, BilingualOption, BilingualOption];
  correctIndex: number;
  topicTag?: string;
}

export async function addQuestionAdmin(
  token: string,
  chapterId: string,
  payload: QuestionUpsertPayload
): Promise<AdminQuestionRecord> {
  const res = await requestJson<{ question: AdminQuestionRecord }>(
    `/api/admin/chapters/${encodeURIComponent(chapterId)}/questions`,
    { method: 'POST', body: JSON.stringify(payload) },
    token
  );
  return res.question;
}

export async function updateQuestionAdmin(
  token: string,
  questionId: string,
  payload: QuestionUpsertPayload
): Promise<AdminQuestionRecord> {
  const res = await requestJson<{ question: AdminQuestionRecord }>(
    `/api/admin/questions/${encodeURIComponent(questionId)}`,
    { method: 'PUT', body: JSON.stringify(payload) },
    token
  );
  return res.question;
}

export async function deleteQuestionAdmin(token: string, questionId: string): Promise<void> {
  await requestJson(`/api/admin/questions/${encodeURIComponent(questionId)}`, { method: 'DELETE' }, token);
}

export async function bulkImportQuestionsAdmin(
  token: string,
  chapterId: string,
  questions: QuestionUpsertPayload[],
  replaceExisting: boolean
): Promise<{ importedCount: number }> {
  return requestJson(
    `/api/admin/chapters/${encodeURIComponent(chapterId)}/import`,
    {
      method: 'POST',
      body: JSON.stringify({ questions, replaceExisting }),
    },
    token
  );
}

export async function generateMcqsFromPdfAdmin(
  token: string,
  chapterId: string,
  formData: FormData
): Promise<{ generatedCount: number; chapter: ChapterSummary }> {
  return requestJson(
    `/api/admin/chapters/${encodeURIComponent(chapterId)}/generate-from-pdf`,
    {
      method: 'POST',
      body: formData,
    },
    token
  );
}

export interface AttemptFilterParams {
  search?: string;
  institute?: string;
  chapterId?: string;
  resultStatus?: string;
  sortBy?: string;
}

export async function fetchAdminAttempts(
  token: string,
  filters: AttemptFilterParams
): Promise<AttemptResult[]> {
  const params = new URLSearchParams();
  if (filters.search) params.set('search', filters.search);
  if (filters.institute && filters.institute !== 'ALL') params.set('institute', filters.institute);
  if (filters.chapterId && filters.chapterId !== 'ALL') params.set('chapterId', filters.chapterId);
  if (filters.resultStatus && filters.resultStatus !== 'ALL') {
    params.set('resultStatus', filters.resultStatus);
  }
  if (filters.sortBy) params.set('sortBy', filters.sortBy);

  const qs = params.toString();
  const res = await requestJson<{ attempts: AttemptResult[] }>(
    `/api/admin/attempts${qs ? `?${qs}` : ''}`,
    {},
    token
  );
  return res.attempts;
}

export async function fetchAdminInstitutes(token: string): Promise<string[]> {
  const res = await requestJson<{ institutes: string[] }>('/api/admin/institutes', {}, token);
  return res.institutes;
}

export async function downloadAdminExport(
  token: string,
  format: 'csv' | 'xlsx',
  filters: AttemptFilterParams
): Promise<void> {
  const params = new URLSearchParams({ format });
  if (filters.search) params.set('search', filters.search);
  if (filters.institute && filters.institute !== 'ALL') params.set('institute', filters.institute);
  if (filters.chapterId && filters.chapterId !== 'ALL') params.set('chapterId', filters.chapterId);
  if (filters.resultStatus && filters.resultStatus !== 'ALL') {
    params.set('resultStatus', filters.resultStatus);
  }
  if (filters.sortBy) params.set('sortBy', filters.sortBy);

  const res = await fetch(`/api/admin/export?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error('Export failed. Please verify your admin session.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `bseb-class12-biology-results.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
