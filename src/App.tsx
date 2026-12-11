import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { HomePage } from './components/HomePage';
import { Navbar, type ActiveRoute } from './components/Navbar';
import { fetchAttempt, fetchChapters, startQuizAttempt } from './lib/api';
import type {
  ActiveAttemptResponse,
  AttemptResult,
  ChapterSummary,
  PausedAttemptSummary,
  RecentSubmittedAttempt,
  StudentRegistrationData,
} from './types/quiz';

const AdminDashboard = lazy(() =>
  import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const ExamInterface = lazy(() =>
  import('./components/ExamInterface').then((m) => ({ default: m.ExamInterface }))
);
const RegistrationModal = lazy(() =>
  import('./components/RegistrationModal').then((m) => ({ default: m.RegistrationModal }))
);
const ResultMarksheet = lazy(() =>
  import('./components/ResultMarksheet').then((m) => ({ default: m.ResultMarksheet }))
);

function RouteLoadingFallback() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center px-4">
      <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-sm font-semibold text-[#0F294A] shadow-xs">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#0F294A] border-t-transparent" />
        <span>Loading...</span>
      </div>
    </div>
  );
}

const SESSION_ATTEMPT_KEY = 'bseb_active_attempt_id';
const PAUSED_ATTEMPT_KEY = 'bseb_paused_attempt_summary';
const RECENT_RESULTS_KEY = 'bseb_recent_results';

function loadRecentResults(): RecentSubmittedAttempt[] {
  try {
    const raw = localStorage.getItem(RECENT_RESULTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RecentSubmittedAttempt[]) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [route, setRoute] = useState<ActiveRoute>('home');
  const [chapters, setChapters] = useState<ChapterSummary[]>([]);
  const [loadingChapters, setLoadingChapters] = useState(true);
  const [chaptersError, setChaptersError] = useState<string | null>(null);

  const [pendingChapter, setPendingChapter] = useState<ChapterSummary | null>(null);
  const [startingExam, setStartingExam] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const [lastStudentInfo, setLastStudentInfo] = useState<StudentRegistrationData>({
    studentName: '',
    instituteName: '',
    className: 'Class 12',
  });

  const [activeAttempt, setActiveAttempt] = useState<ActiveAttemptResponse | null>(null);
  const [completedResult, setCompletedResult] = useState<AttemptResult | null>(null);
  const [resumeAttemptId, setResumeAttemptId] = useState<string | null>(null);
  const [pausedSummary, setPausedSummary] = useState<PausedAttemptSummary | null>(null);
  const [recentResults, setRecentResults] = useState<RecentSubmittedAttempt[]>(() =>
    loadRecentResults()
  );
  const [resumeError, setResumeError] = useState<string | null>(null);

  const rememberSubmittedResult = useCallback((res: AttemptResult) => {
    const entry: RecentSubmittedAttempt = {
      attemptId: res.attemptId,
      studentName: res.studentName,
      chapterNumber: res.chapterNumber,
      chapterTitleEn: res.chapterTitleEn,
      chapterTitleHi: res.chapterTitleHi,
      marksObtained: res.marksObtained,
      totalMarks: res.totalMarks,
      percentage: res.percentage,
      status: res.status,
      submittedAt: res.submittedAt,
    };
    setRecentResults((prev) => {
      const next = [entry, ...prev.filter((r) => r.attemptId !== res.attemptId)].slice(0, 6);
      try {
        localStorage.setItem(RECENT_RESULTS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  }, []);

  const loadChapters = useCallback(async () => {
    setLoadingChapters(true);
    setChaptersError(null);
    try {
      const list = await fetchChapters();
      setChapters(list);
    } catch (err) {
      setChaptersError(
        err instanceof Error ? err.message : 'Unable to load chapters. Please refresh.'
      );
    } finally {
      setLoadingChapters(false);
    }
  }, []);

  const syncUrlAttempt = (attemptId: string | null) => {
    try {
      const url = new URL(window.location.href);
      if (attemptId) {
        url.searchParams.set('attempt', attemptId);
      } else {
        url.searchParams.delete('attempt');
      }
      window.history.replaceState({}, '', url.toString());
    } catch {
      // ignore in restricted iframe contexts
    }
  };

  const restoreAttemptById = useCallback(async (attemptId: string) => {
    setResumeError(null);
    try {
      const data = await fetchAttempt(attemptId);
      if (data.status === 'submitted' && 'result' in data) {
        setCompletedResult(data.result);
        rememberSubmittedResult(data.result);
        setActiveAttempt(null);
        setResumeAttemptId(null);
        setPausedSummary(null);
        sessionStorage.removeItem(SESSION_ATTEMPT_KEY);
        localStorage.removeItem(PAUSED_ATTEMPT_KEY);
        setRoute('result');
        syncUrlAttempt(data.result.attemptId);
      } else if ('questions' in data) {
        setActiveAttempt(data);
        setCompletedResult(null);
        setResumeAttemptId(null);
        setPausedSummary(null);
        sessionStorage.setItem(SESSION_ATTEMPT_KEY, data.attemptId);
        localStorage.removeItem(PAUSED_ATTEMPT_KEY);
        setRoute('exam');
        syncUrlAttempt(data.attemptId);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (err) {
      try {
        const backupRaw = localStorage.getItem('bseb_active_exam_backup');
        if (backupRaw) {
          const backup = JSON.parse(backupRaw) as ActiveAttemptResponse;
          if (backup && backup.attemptId === attemptId && Array.isArray(backup.questions)) {
            const remainingSeconds = Math.max(
              1,
              Math.floor((new Date(backup.expiresAt).getTime() - Date.now()) / 1000)
            );
            setActiveAttempt({ ...backup, remainingSeconds });
            setCompletedResult(null);
            setResumeAttemptId(null);
            setPausedSummary(null);
            sessionStorage.setItem(SESSION_ATTEMPT_KEY, backup.attemptId);
            setRoute('exam');
            syncUrlAttempt(backup.attemptId);
            window.scrollTo({ top: 0, behavior: 'smooth' });
            return;
          }
        }
      } catch {
        // ignore backup parse errors
      }
      setResumeError(
        err instanceof Error
          ? err.message
          : 'Attempt ID not found. Please check your Attempt ID and try again.'
      );
      if (attemptId === sessionStorage.getItem(SESSION_ATTEMPT_KEY)) {
        sessionStorage.removeItem(SESSION_ATTEMPT_KEY);
        setResumeAttemptId(null);
      }
      syncUrlAttempt(null);
    }
  }, [rememberSubmittedResult]);

  useEffect(() => {
    void loadChapters();
  }, [loadChapters]);

  // Restore active exam, paused exam banner, submitted result, or private admin route on load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlAttempt = params.get('attempt');
    const savedAttempt = sessionStorage.getItem(SESSION_ATTEMPT_KEY);
    const savedPausedRaw = localStorage.getItem(PAUSED_ATTEMPT_KEY);
    const isAdminUrl =
      params.get('admin') === '1' ||
      window.location.hash === '#admin' ||
      window.location.pathname === '/admin';

    if (isAdminUrl) {
      setRoute('admin');
      return;
    }

    if (savedPausedRaw) {
      try {
        const parsed = JSON.parse(savedPausedRaw) as PausedAttemptSummary;
        if (parsed && parsed.attemptId) {
          setPausedSummary(parsed);
        }
      } catch {
        localStorage.removeItem(PAUSED_ATTEMPT_KEY);
      }
    }

    if (urlAttempt) {
      void restoreAttemptById(urlAttempt);
    } else if (savedAttempt) {
      setResumeAttemptId(savedAttempt);
    }
  }, [restoreAttemptById]);

  // Responsive WordPress iframe height synchronization
  useEffect(() => {
    if (window.parent === window) return;
    const notifyParent = () => {
      const height = document.documentElement.scrollHeight;
      window.parent.postMessage({ type: 'bseb-quiz-resize', height }, '*');
    };
    notifyParent();
    const observer = new ResizeObserver(notifyParent);
    observer.observe(document.body);
    return () => observer.disconnect();
  }, [route]);

  const handleRegistrationSubmit = async (student: StudentRegistrationData) => {
    if (!pendingChapter) return;
    setStartingExam(true);
    setStartError(null);
    try {
      const attempt = await startQuizAttempt(pendingChapter.id, student);
      setLastStudentInfo(student);
      setPendingChapter(null);
      setActiveAttempt(attempt);
      setCompletedResult(null);
      setResumeAttemptId(null);
      sessionStorage.setItem(SESSION_ATTEMPT_KEY, attempt.attemptId);
      syncUrlAttempt(attempt.attemptId);
      setRoute('exam');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setStartError(err instanceof Error ? err.message : 'Unable to start quiz.');
    } finally {
      setStartingExam(false);
    }
  };

  const handleExamSubmitted = (result: AttemptResult) => {
    setActiveAttempt(null);
    setCompletedResult(result);
    rememberSubmittedResult(result);
    setResumeAttemptId(null);
    setPausedSummary(null);
    sessionStorage.removeItem(SESSION_ATTEMPT_KEY);
    localStorage.removeItem(PAUSED_ATTEMPT_KEY);
    syncUrlAttempt(result.attemptId);
    setRoute('result');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleExamPaused = (summary: PausedAttemptSummary) => {
    setActiveAttempt(null);
    setPausedSummary(summary);
    setResumeAttemptId(summary.attemptId);
    sessionStorage.removeItem(SESSION_ATTEMPT_KEY);
    localStorage.setItem(PAUSED_ATTEMPT_KEY, JSON.stringify(summary));
    syncUrlAttempt(null);
    setRoute('home');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigate = (nextRoute: ActiveRoute) => {
    if (route === 'exam' && nextRoute !== 'exam') {
      // Save active attempt ID for easy resume banner if navigating away
      if (activeAttempt) {
        setResumeAttemptId(activeAttempt.attemptId);
      }
    }
    if (nextRoute === 'home') {
      syncUrlAttempt(null);
    }
    setRoute(nextRoute);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleJumpToChapters = () => {
    if (route !== 'home') {
      handleNavigate('home');
      window.setTimeout(() => {
        document.getElementById('chapter-selection')?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    } else {
      document.getElementById('chapter-selection')?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleJumpToRules = () => {
    if (route !== 'home') {
      handleNavigate('home');
      window.setTimeout(() => {
        document.getElementById('exam-rules')?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    } else {
      document.getElementById('exam-rules')?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleJumpToAnswerSheet = () => {
    if (route === 'result') {
      document.getElementById('answer-sheet-section')?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    if (route !== 'home') {
      handleNavigate('home');
      window.setTimeout(() => {
        document.getElementById('answer-sheet-portal')?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    } else {
      document.getElementById('answer-sheet-portal')?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F9FC] text-[#0F294A]">
      {route !== 'exam' && (
        <Navbar
          activeRoute={route}
          onNavigate={handleNavigate}
          onJumpToChapters={handleJumpToChapters}
          onJumpToRules={handleJumpToRules}
          onJumpToAnswerSheet={handleJumpToAnswerSheet}
        />
      )}

      {route === 'home' && (
        <HomePage
          chapters={chapters}
          loading={loadingChapters}
          error={chaptersError}
          resumeAttemptId={resumeAttemptId}
          pausedSummary={pausedSummary}
          recentResults={recentResults}
          resumeError={resumeError}
          onSelectChapter={(ch) => {
            setStartError(null);
            setPendingChapter(ch);
          }}
          onResumeAttempt={(id) => void restoreAttemptById(id)}
          onDismissResume={() => {
            sessionStorage.removeItem(SESSION_ATTEMPT_KEY);
            localStorage.removeItem(PAUSED_ATTEMPT_KEY);
            setResumeAttemptId(null);
            setPausedSummary(null);
          }}
        />
      )}

      {route === 'exam' && activeAttempt && (
        <Suspense fallback={<RouteLoadingFallback />}>
          <ExamInterface
            attempt={activeAttempt}
            onSubmitted={handleExamSubmitted}
            onPaused={handleExamPaused}
          />
        </Suspense>
      )}

      {route === 'result' && completedResult && (
        <Suspense fallback={<RouteLoadingFallback />}>
          <ResultMarksheet
            result={completedResult}
            onTakeAnotherQuiz={() => {
              const sameCh = chapters.find((c) => c.id === completedResult.chapterId);
              syncUrlAttempt(null);
              setRoute('home');
              if (sameCh) {
                setStartError(null);
                setPendingChapter(sameCh);
              }
            }}
            onBackToChapters={() => {
              syncUrlAttempt(null);
              setRoute('home');
              window.setTimeout(() => {
                document.getElementById('chapter-selection')?.scrollIntoView({ behavior: 'smooth' });
              }, 80);
            }}
          />
        </Suspense>
      )}

      {route === 'admin' && (
        <Suspense fallback={<RouteLoadingFallback />}>
          <AdminDashboard chapters={chapters} onChaptersChanged={() => void loadChapters()} />
        </Suspense>
      )}

      {/* Mandatory Student Registration Modal */}
      {pendingChapter && (
        <Suspense fallback={null}>
          <RegistrationModal
            chapter={pendingChapter}
            initialStudent={lastStudentInfo}
            submitting={startingExam}
            serverError={startError}
            onClose={() => setPendingChapter(null)}
            onSubmit={(student) => void handleRegistrationSubmit(student)}
          />
        </Suspense>
      )}

      {route !== 'exam' && (
        <footer className="no-print border-t border-slate-200 bg-white">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-xs text-slate-500 sm:px-6 lg:px-8">
            <p className="font-medium text-[#0F294A]">
              BSEB Class 12 Biology Online Test Series · बिहार विद्यालय परीक्षा समिति (NCERT Bilingual)
            </p>
            <p>16 Chapters · 100 Randomized MCQs per Chapter · A4 Printable Marksheet</p>
          </div>
        </footer>
      )}
    </div>
  );
}
