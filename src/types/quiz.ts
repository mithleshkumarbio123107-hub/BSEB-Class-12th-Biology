export interface BilingualOption {
  hi: string;
  en: string;
}

export interface ChapterSummary {
  id: string;
  subjectId: string;
  subjectNameEn: string;
  subjectNameHi: string;
  className: string;
  chapterNumber: number;
  unitNumber: string;
  unitNameEn: string;
  unitNameHi: string;
  titleEn: string;
  titleHi: string;
  questionCount: number;
  targetQuestions: number;
  totalMarks: number;
  durationMinutes: number;
  passingPercentage: number;
}

export interface ExamQuestionClient {
  position: number; // 1-based position in shuffled sequence
  questionId: string;
  questionHi: string;
  questionEn: string;
  options: BilingualOption[]; // already shuffled for this attempt
}

export interface StudentRegistrationData {
  studentName: string;
  instituteName: string;
  className: string;
}

export interface ActiveAttemptResponse {
  attemptId: string;
  status: 'in_progress' | 'submitted';
  chapter: ChapterSummary;
  student: StudentRegistrationData;
  startedAt: string;
  expiresAt: string;
  remainingSeconds: number;
  currentPosition: number;
  questions: ExamQuestionClient[];
  responses: Record<number, number>; // position -> chosen shuffled option index (0..3)
  markedForReview: number[]; // list of 1-based positions
  visited: number[]; // list of 1-based positions
}

export interface PausedAttemptSummary {
  attemptId: string;
  chapterNumber: number;
  chapterTitleEn: string;
  chapterTitleHi: string;
  currentPosition: number;
  totalQuestions: number;
  answeredCount: number;
  remainingSeconds: number;
}

export interface AttemptRecoveryPayload {
  chapterId: string;
  studentName: string;
  instituteName: string;
  className: string;
  startedAt: string;
  expiresAt: string;
  questions: Array<{
    questionId: string;
    options: BilingualOption[];
  }>;
}

export interface RecentSubmittedAttempt {
  attemptId: string;
  studentName: string;
  chapterNumber: number;
  chapterTitleEn: string;
  chapterTitleHi: string;
  marksObtained: number;
  totalMarks: number;
  percentage: number;
  status: 'PASS' | 'FAIL';
  submittedAt: string;
}

export interface AttemptResult {
  attemptId: string;
  studentName: string;
  instituteName: string;
  className: string;
  chapterId: string;
  chapterNumber: number;
  chapterTitleEn: string;
  chapterTitleHi: string;
  subjectNameEn: string;
  subjectNameHi: string;
  totalQuestions: number;
  attemptedQuestions: number;
  correctAnswers: number;
  incorrectAnswers: number;
  unattemptedQuestions: number;
  totalMarks: number;
  marksObtained: number;
  percentage: number;
  passingPercentage: number;
  status: 'PASS' | 'FAIL';
  durationMinutes: number;
  timeTakenSeconds: number;
  startedAt: string;
  submittedAt: string;
}

export interface AnswerSheetItem {
  position: number;
  questionId: string;
  questionHi: string;
  questionEn: string;
  options: BilingualOption[];
  correctOptionIndex: number;
  correctOptionLabel: 'A' | 'B' | 'C' | 'D';
  selectedOptionIndex: number | null;
  selectedOptionLabel: 'A' | 'B' | 'C' | 'D' | null;
  outcome: 'correct' | 'wrong' | 'unattempted';
  answerDescEn?: string;
  answerDescHi?: string;
}

export interface AttemptAnswerSheet {
  result: AttemptResult;
  items: AnswerSheetItem[];
}

export interface AdminQuestionRecord {
  id: string;
  chapterId: string;
  questionHi: string;
  questionEn: string;
  options: BilingualOption[];
  correctIndex: number;
  topicTag?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminOverviewStats {
  totalChapters: number;
  totalQuestions: number;
  totalAttempts: number;
  totalStudents: number;
  overallPassRate: number;
  overallAverageScore: number;
  chapterStats: Array<{
    chapterId: string;
    chapterNumber: number;
    titleEn: string;
    titleHi: string;
    questionCount: number;
    attemptCount: number;
    passCount: number;
    passRate: number;
    avgScore: number;
    highestScore: number;
  }>;
  topScorers: AttemptResult[];
}
