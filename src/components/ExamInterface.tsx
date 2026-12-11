import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  LayoutGrid,
  PauseCircle,
  Send,
  X,
} from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { pauseQuizAttempt, saveAttemptProgress, submitQuizAttempt } from '../lib/api';
import type {
  ActiveAttemptResponse,
  AttemptRecoveryPayload,
  AttemptResult,
  PausedAttemptSummary,
} from '../types/quiz';

export const ACTIVE_EXAM_BACKUP_KEY = 'bseb_active_exam_backup';

interface ExamInterfaceProps {
  attempt: ActiveAttemptResponse;
  onSubmitted: (result: AttemptResult) => void;
  onPaused: (summary: PausedAttemptSummary) => void;
}

const OPTION_LABELS = ['A', 'B', 'C', 'D'];

function formatTimer(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface ExamCountdownTimerProps {
  expiresAt: string;
  initialSeconds: number;
  lockedRef: MutableRefObject<boolean>;
  remainingSecRef: MutableRefObject<number>;
  onExpire: () => void;
}

const ExamCountdownTimer = memo(function ExamCountdownTimer({
  expiresAt,
  initialSeconds,
  lockedRef,
  remainingSecRef,
  onExpire,
}: ExamCountdownTimerProps) {
  const [secondsLeft, setSecondsLeft] = useState<number>(initialSeconds);

  useEffect(() => {
    const expiresMs = new Date(expiresAt).getTime();

    const tick = () => {
      if (lockedRef.current) return;
      const left = Math.max(0, Math.floor((expiresMs - Date.now()) / 1000));
      remainingSecRef.current = left;
      setSecondsLeft(left);
      if (left <= 0 && !lockedRef.current) {
        onExpire();
      }
    };

    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt, lockedRef, remainingSecRef, onExpire]);

  const isLowTime = secondsLeft <= 300;
  const isWarnTime = secondsLeft <= 900 && secondsLeft > 300;

  return (
    <div
      className={`tabular-nums flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-bold ${
        isLowTime
          ? 'border-red-400 bg-red-600 text-white'
          : isWarnTime
            ? 'border-amber-400 bg-amber-500 text-[#0F294A]'
            : 'border-white/20 bg-[#163A66] text-white'
      }`}
      role="timer"
      aria-live="off"
    >
      <Clock className="h-4 w-4 shrink-0" />
      <span>{formatTimer(secondsLeft)}</span>
    </div>
  );
});

export function ExamInterface({ attempt, onSubmitted, onPaused }: ExamInterfaceProps) {
  const [currentIndex, setCurrentIndex] = useState(() => {
    const pos = attempt.currentPosition || 1;
    return Math.min(Math.max(0, attempt.questions.length - 1), Math.max(0, pos - 1));
  }); // 0-based index into attempt.questions
  const [responses, setResponses] = useState<Record<number, number>>(() => ({
    ...attempt.responses,
  }));
  const [markedForReview, setMarkedForReview] = useState<Set<number>>(
    () => new Set(attempt.markedForReview)
  );
  const [visited, setVisited] = useState<Set<number>>(() => {
    const initial = new Set(attempt.visited);
    initial.add(attempt.currentPosition || 1);
    return initial;
  });

  const [paletteOpenMobile, setPaletteOpenMobile] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pauseConfirmOpen, setPauseConfirmOpen] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [pauseError, setPauseError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const submittedLockRef = useRef(false);
  const remainingSecRef = useRef(attempt.remainingSeconds);
  const responsesRef = useRef(responses);
  const markedRef = useRef(markedForReview);
  const visitedRef = useRef(visited);

  const totalQuestions = attempt.questions.length;
  const currentQuestion = attempt.questions[currentIndex];
  const currentPosition = currentQuestion?.position ?? currentIndex + 1;
  const currentPositionRef = useRef(currentPosition);

  responsesRef.current = responses;
  markedRef.current = markedForReview;
  visitedRef.current = visited;
  currentPositionRef.current = currentPosition;

  const recoveryPayload = useMemo<AttemptRecoveryPayload>(
    () => ({
      chapterId: attempt.chapter.id,
      studentName: attempt.student.studentName,
      instituteName: attempt.student.instituteName,
      className: attempt.student.className,
      startedAt: attempt.startedAt,
      expiresAt: attempt.expiresAt,
      questions: attempt.questions.map((q) => ({
        questionId: q.questionId,
        options: q.options,
      })),
    }),
    [attempt]
  );

  const persistProgress = useCallback(async () => {
    if (submittedLockRef.current) return;
    const basePayload = {
      responses: responsesRef.current,
      markedForReview: Array.from(markedRef.current),
      visited: Array.from(visitedRef.current),
      currentPosition: currentPositionRef.current,
    };
    try {
      await saveAttemptProgress(attempt.attemptId, basePayload);
      setSyncNotice(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('not found')) {
        try {
          await saveAttemptProgress(attempt.attemptId, {
            ...basePayload,
            recovery: recoveryPayload,
          });
          setSyncNotice(null);
          return;
        } catch {
          // fall through to reconnecting notice
        }
      }
      setSyncNotice('Reconnecting to save responses...');
    }
  }, [attempt.attemptId, recoveryPayload]);

  const handlePauseAndExit = useCallback(async () => {
    if (submittedLockRef.current) return;
    submittedLockRef.current = true;
    setPausing(true);
    setPauseError(null);
    try {
      const res = await pauseQuizAttempt(attempt.attemptId, {
        responses: responsesRef.current,
        markedForReview: Array.from(markedRef.current),
        visited: Array.from(visitedRef.current),
        currentPosition: currentPositionRef.current,
        recovery: recoveryPayload,
      });
      onPaused({
        attemptId: attempt.attemptId,
        chapterNumber: attempt.chapter.chapterNumber,
        chapterTitleEn: attempt.chapter.titleEn,
        chapterTitleHi: attempt.chapter.titleHi,
        currentPosition: res.currentPosition,
        totalQuestions,
        answeredCount: Object.keys(responsesRef.current).length,
        remainingSeconds: res.remainingSeconds,
      });
    } catch (err) {
      submittedLockRef.current = false;
      setPausing(false);
      setPauseError(err instanceof Error ? err.message : 'Unable to pause exam. Please try again.');
    }
  }, [attempt, onPaused, recoveryPayload, totalQuestions]);

  const handleFinalSubmit = useCallback(async () => {
    if (submittedLockRef.current) return;
    submittedLockRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await submitQuizAttempt(
        attempt.attemptId,
        responsesRef.current,
        recoveryPayload
      );
      try {
        localStorage.removeItem(ACTIVE_EXAM_BACKUP_KEY);
      } catch {
        // ignore storage errors
      }
      onSubmitted(result);
    } catch (err) {
      submittedLockRef.current = false;
      setSubmitting(false);
      setSubmitError(err instanceof Error ? err.message : 'Submission failed. Please try again.');
    }
  }, [attempt.attemptId, onSubmitted, recoveryPayload]);

  const handleTimerExpire = useCallback(() => {
    void handleFinalSubmit();
  }, [handleFinalSubmit]);

  // Keep a local browser backup of responses so refreshes or server restarts never lose answers
  useEffect(() => {
    try {
      localStorage.setItem(
        ACTIVE_EXAM_BACKUP_KEY,
        JSON.stringify({
          ...attempt,
          responses,
          markedForReview: Array.from(markedForReview),
          visited: Array.from(visited),
          currentPosition,
          remainingSeconds: remainingSecRef.current,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [attempt, responses, markedForReview, visited, currentPosition]);

  // Auto-save on answer, mark, or question navigation
  useEffect(() => {
    const debounce = window.setTimeout(() => {
      void persistProgress();
    }, 600);
    return () => window.clearTimeout(debounce);
  }, [responses, markedForReview, visited, currentPosition, persistProgress]);

  const jumpToQuestion = (idx: number) => {
    if (idx < 0 || idx >= totalQuestions) return;
    setCurrentIndex(idx);
    const pos = attempt.questions[idx].position;
    setVisited((prev) => {
      if (prev.has(pos)) return prev;
      const next = new Set(prev);
      next.add(pos);
      return next;
    });
    setPaletteOpenMobile(false);
  };

  const handleSelectOption = (optionIdx: number) => {
    setResponses((prev) => ({
      ...prev,
      [currentPosition]: optionIdx,
    }));
  };

  const handleClearResponse = () => {
    setResponses((prev) => {
      if (!(currentPosition in prev)) return prev;
      const next = { ...prev };
      delete next[currentPosition];
      return next;
    });
  };

  const handleToggleMarkForReview = () => {
    setMarkedForReview((prev) => {
      const next = new Set(prev);
      if (next.has(currentPosition)) {
        next.delete(currentPosition);
      } else {
        next.add(currentPosition);
      }
      return next;
    });
  };

  const summaryCounts = useMemo(() => {
    let answered = 0;
    let markedOnly = 0;
    let answeredAndMarked = 0;
    for (let p = 1; p <= totalQuestions; p++) {
      const isAns = responses[p] !== undefined;
      const isMark = markedForReview.has(p);
      if (isAns && isMark) answeredAndMarked++;
      else if (isAns) answered++;
      else if (isMark) markedOnly++;
    }
    const totalAnswered = answered + answeredAndMarked;
    const unanswered = totalQuestions - totalAnswered;
    return { answered, markedOnly, answeredAndMarked, totalAnswered, unanswered };
  }, [responses, markedForReview, totalQuestions]);

  const selectedOptIdx = responses[currentPosition];
  const isCurrentMarked = markedForReview.has(currentPosition);

  const renderPaletteContent = () => (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-200 px-4 py-3.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#0F294A]">Question Palette</h3>
          <span className="tabular-nums text-xs font-semibold text-slate-600">
            {summaryCounts.totalAnswered}/{totalQuestions} Answered
          </span>
        </div>

        {/* Dual-coded Status Legend */}
        <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] font-medium text-slate-700">
          <div className="flex items-center gap-1.5">
            <span className="inline-block h-3.5 w-3.5 rounded bg-[#15803D]" />
            <span>Answered ({summaryCounts.answered})</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="inline-block h-3.5 w-3.5 rounded border border-slate-300 bg-slate-100" />
            <span>Unanswered ({summaryCounts.unanswered})</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="inline-block h-3.5 w-3.5 rounded bg-amber-500" />
            <span>Review ({summaryCounts.markedOnly})</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="inline-block h-3.5 w-3.5 rounded bg-[#1E4E86]" />
            <span>Ans + Review ({summaryCounts.answeredAndMarked})</span>
          </div>
        </div>
      </div>

      {/* 1..100 Question Number Grid */}
      <div className="flex-1 overflow-y-auto p-4">
        <div className="grid grid-cols-5 gap-2">
          {attempt.questions.map((q, idx) => {
            const pos = q.position;
            const isAns = responses[pos] !== undefined;
            const isMark = markedForReview.has(pos);
            const isCurrent = idx === currentIndex;

            let colorClass =
              'border-slate-300 bg-white text-slate-700 hover:border-[#0F294A] hover:bg-[#EBF4FF]';
            if (isAns && isMark) {
              colorClass = 'border-[#1E4E86] bg-[#1E4E86] text-white';
            } else if (isAns) {
              colorClass = 'border-[#15803D] bg-[#15803D] text-white';
            } else if (isMark) {
              colorClass = 'border-amber-500 bg-amber-500 text-white';
            } else if (visited.has(pos)) {
              colorClass = 'border-slate-300 bg-slate-100 text-slate-800';
            }

            return (
              <button
                key={q.questionId}
                type="button"
                onClick={() => jumpToQuestion(idx)}
                className={`touch-manipulation tabular-nums relative flex h-9 items-center justify-center rounded-lg border text-xs font-bold transition-colors ${colorClass} ${
                  isCurrent ? 'ring-2 ring-[#0F294A] ring-offset-2' : ''
                }`}
                aria-label={`Question ${pos}`}
              >
                {pos}
              </button>
            );
          })}
        </div>
      </div>

      <div className="border-t border-slate-200 bg-slate-50 p-4">
        <button
          type="button"
          onClick={() => {
            setPaletteOpenMobile(false);
            setConfirmOpen(true);
          }}
          disabled={submitting}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F294A] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#163A66]"
        >
          <Send className="h-4 w-4" />
          <span>Final Submit / अंतिम सबमिट</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#F6F9FC]">
      {/* Sticky Examination Hall Top Bar */}
      <div className="sticky top-0 z-30 border-b border-slate-200 bg-[#0F294A] text-white shadow-sm">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-blue-200">
              Chapter {attempt.chapter.chapterNumber} · {attempt.student.studentName} (
              {attempt.student.instituteName})
            </p>
            <h1 className="font-hindi truncate text-sm font-bold text-white sm:text-base">
              {attempt.chapter.titleHi} — {attempt.chapter.titleEn}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            {/* Isolated Live Countdown Timer (does not re-render question palette) */}
            <ExamCountdownTimer
              expiresAt={attempt.expiresAt}
              initialSeconds={attempt.remainingSeconds}
              lockedRef={submittedLockRef}
              remainingSecRef={remainingSecRef}
              onExpire={handleTimerExpire}
            />

            {/* Mobile Palette Button */}
            <button
              type="button"
              onClick={() => setPaletteOpenMobile(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white lg:hidden"
            >
              <LayoutGrid className="h-4 w-4" />
              <span>Palette</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPauseError(null);
                setPauseConfirmOpen(true);
              }}
              disabled={submitting || pausing}
              className="hidden items-center gap-1.5 rounded-lg border border-amber-300/70 bg-amber-400/15 px-3.5 py-1.5 text-sm font-semibold text-amber-100 transition-colors hover:bg-amber-400/25 sm:inline-flex"
            >
              <PauseCircle className="h-4 w-4" />
              <span>Pause &amp; Exit</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={submitting || pausing}
              className="hidden items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-1.5 text-sm font-semibold text-white transition-colors hover:bg-[#166534] sm:inline-flex"
            >
              <Send className="h-4 w-4" />
              <span>Final Submit</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Split Examination Workspace */}
      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12 lg:px-8">
        {/* Left/Main Question Panel */}
        <section className="lg:col-span-8 xl:col-span-9">
          {syncNotice && (
            <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-800">
              {syncNotice}
            </div>
          )}

          {currentQuestion && (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
              {/* Question Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-[#EBF4FF]/60 px-5 py-3.5 sm:px-6">
                <div className="flex items-center gap-3">
                  <span className="tabular-nums text-sm font-bold text-[#0F294A]">
                    Question {currentPosition} of {totalQuestions}
                  </span>
                  <span className="text-slate-300">|</span>
                  <span className="text-xs font-semibold text-slate-600">
                    +1 Mark · No Negative Marking
                  </span>
                </div>

                <div className="flex items-center gap-2 text-xs font-semibold">
                  {selectedOptIdx !== undefined ? (
                    <span className="flex items-center gap-1 text-[#15803D]">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Answered
                    </span>
                  ) : (
                    <span className="text-slate-500">Not Answered</span>
                  )}
                  {isCurrentMarked && (
                    <span className="flex items-center gap-1 text-amber-700">
                      · <Bookmark className="h-3.5 w-3.5 fill-amber-500 text-amber-600" /> Marked
                    </span>
                  )}
                </div>
              </div>

              {/* Bilingual Question Stem */}
              <div className="px-5 py-6 sm:px-8 sm:py-7">
                <div className="space-y-3 border-b border-slate-100 pb-6">
                  <p className="font-hindi text-xl font-bold leading-relaxed text-[#0F294A] sm:text-2xl">
                    प्रश्न {currentPosition}. {currentQuestion.questionHi}
                  </p>
                  <p className="text-base font-semibold leading-relaxed text-slate-800 sm:text-lg">
                    Q{currentPosition}. {currentQuestion.questionEn}
                  </p>
                </div>

                {/* 4 Bilingual Options */}
                <div className="mt-6 space-y-3" role="radiogroup" aria-label="Answer options">
                  {currentQuestion.options.map((opt, idx) => {
                    const isSelected = selectedOptIdx === idx;
                    return (
                      <button
                        key={idx}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => handleSelectOption(idx)}
                        className={`touch-manipulation flex w-full items-start gap-4 rounded-xl border-2 px-4 py-4 text-left transition-colors sm:px-5 ${
                          isSelected
                            ? 'border-[#0F294A] bg-[#EBF4FF] shadow-xs'
                            : 'border-slate-200 bg-white hover:border-[#1E4E86]/50 hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm font-bold ${
                            isSelected
                              ? 'bg-[#0F294A] text-white'
                              : 'border border-slate-300 bg-slate-50 text-[#0F294A]'
                          }`}
                        >
                          {OPTION_LABELS[idx]}
                        </span>
                        <span className="flex-1 space-y-0.5">
                          <span className="font-hindi block text-base font-semibold text-[#0F294A] sm:text-lg">
                            {opt.hi}
                          </span>
                          <span className="block text-sm font-medium text-slate-700">
                            {opt.en}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Action Controls Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-4 sm:px-6">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleToggleMarkForReview}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors sm:text-sm ${
                      isCurrentMarked
                        ? 'border-amber-500 bg-amber-100 text-amber-950'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Bookmark
                      className={`h-4 w-4 ${isCurrentMarked ? 'fill-amber-500 text-amber-600' : ''}`}
                    />
                    <span>{isCurrentMarked ? 'Unmark Review' : 'Mark for Review'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleClearResponse}
                    disabled={selectedOptIdx === undefined}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 sm:text-sm"
                  >
                    <Eraser className="h-4 w-4" />
                    <span>Clear Response</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setPauseError(null);
                      setPauseConfirmOpen(true);
                    }}
                    disabled={submitting || pausing}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-950 transition-colors hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-45 sm:text-sm"
                  >
                    <PauseCircle className="h-4 w-4 text-amber-700" />
                    <span>Pause &amp; Exit / रोकें और बाहर जाएँ</span>
                  </button>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => jumpToQuestion(currentIndex - 1)}
                    disabled={currentIndex === 0}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-[#0F294A] transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span>Previous</span>
                  </button>

                  {currentIndex < totalQuestions - 1 ? (
                    <button
                      type="button"
                      onClick={() => jumpToQuestion(currentIndex + 1)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#0F294A] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#163A66]"
                    >
                      <span>Save &amp; Next</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#166534]"
                    >
                      <Send className="h-4 w-4" />
                      <span>Submit Quiz</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          <p className="mt-3 text-center text-xs text-slate-500">
            Attempt ID: <span className="font-mono font-semibold">{attempt.attemptId}</span> ·
            Answers and results remain hidden until final submission.
          </p>
        </section>

        {/* Desktop Question Palette Sidebar */}
        <aside className="hidden lg:col-span-4 lg:block xl:col-span-3">
          <div className="sticky top-24 max-h-[calc(100vh-7.5rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            {renderPaletteContent()}
          </div>
        </aside>
      </div>

      {/* Mobile Palette Slide-Over Drawer */}
      {paletteOpenMobile && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#0A1D36]/60 lg:hidden">
          <div className="flex h-full w-full max-w-sm flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#0F294A] px-4 py-3 text-white">
              <span className="text-sm font-bold">Navigate Questions (1–{totalQuestions})</span>
              <button
                type="button"
                onClick={() => setPaletteOpenMobile(false)}
                className="rounded-lg p-1 text-blue-200 hover:bg-white/10"
                aria-label="Close question palette"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden">{renderPaletteContent()}</div>
          </div>
        </div>
      )}

      {/* Final Submission Confirmation Modal */}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1D36]/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center gap-3 border-b border-slate-200 bg-[#0F294A] px-6 py-4 text-white">
              <AlertTriangle className="h-5 w-5 text-amber-300" />
              <h2 className="text-base font-bold">Confirm Final Submission / अंतिम पुष्टि</h2>
            </div>

            <div className="space-y-4 px-6 py-5">
              <p className="text-sm text-slate-700">
                Once submitted, you cannot change your responses. Your score and official A4
                marksheet will be generated immediately.
              </p>

              <div className="grid grid-cols-3 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-center">
                <div>
                  <div className="tabular-nums text-xl font-bold text-[#15803D]">
                    {summaryCounts.totalAnswered}
                  </div>
                  <div className="text-[11px] font-medium text-slate-600">Answered</div>
                </div>
                <div>
                  <div className="tabular-nums text-xl font-bold text-slate-700">
                    {summaryCounts.unanswered}
                  </div>
                  <div className="text-[11px] font-medium text-slate-600">Unanswered</div>
                </div>
                <div>
                  <div className="tabular-nums text-xl font-bold text-amber-600">
                    {summaryCounts.markedOnly + summaryCounts.answeredAndMarked}
                  </div>
                  <div className="text-[11px] font-medium text-slate-600">Marked</div>
                </div>
              </div>

              {submitError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {submitError}
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmOpen(false)}
                  disabled={submitting}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Continue Exam
                </button>
                <button
                  type="button"
                  onClick={() => void handleFinalSubmit()}
                  disabled={submitting}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#15803D] px-5 py-2 text-sm font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
                >
                  <Send className="h-4 w-4" />
                  <span>{submitting ? 'Submitting...' : 'Yes, Final Submit'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Pause & Exit Confirmation Modal */}
      {pauseConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#0A1D36]/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="my-auto w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center gap-3 border-b border-slate-200 bg-[#0F294A] px-6 py-4 text-white">
              <PauseCircle className="h-5 w-5 text-amber-300" />
              <h2 className="text-base font-bold">Pause &amp; Exit / परीक्षा रोकें और बाहर जाएँ</h2>
            </div>

            <div className="space-y-4 px-6 py-5">
              <p className="text-sm leading-relaxed text-slate-700">
                Your countdown timer will be paused and all your saved answers will remain safe. You
                can restart right from <strong>Question {currentPosition}</strong> whenever you
                return.
              </p>

              <div className="grid grid-cols-3 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-center">
                <div>
                  <div className="tabular-nums text-lg font-bold text-[#0F294A]">
                    Q{currentPosition}
                  </div>
                  <div className="text-[11px] font-medium text-slate-600">Current Q</div>
                </div>
                <div>
                  <div className="tabular-nums text-lg font-bold text-[#15803D]">
                    {summaryCounts.totalAnswered}
                  </div>
                  <div className="text-[11px] font-medium text-slate-600">Answered</div>
                </div>
                <div>
                  <div className="tabular-nums text-lg font-bold text-amber-700">
                    {formatTimer(remainingSecRef.current)}
                  </div>
                  <div className="text-[11px] font-medium text-slate-600">Time Left</div>
                </div>
              </div>

              <div className="rounded-lg border border-blue-200 bg-[#EBF4FF]/70 px-3.5 py-2 text-xs text-[#0F294A]">
                Save your Attempt ID:{' '}
                <strong className="font-mono">{attempt.attemptId}</strong>
              </div>

              {pauseError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {pauseError}
                </div>
              )}

              <div className="flex flex-col-reverse gap-2.5 pt-1 sm:flex-row sm:items-center sm:justify-end">
                <button
                  type="button"
                  onClick={() => setPauseConfirmOpen(false)}
                  disabled={pausing}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Continue Exam
                </button>
                <button
                  type="button"
                  onClick={() => void handlePauseAndExit()}
                  disabled={pausing}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-amber-600 px-5 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                >
                  <PauseCircle className="h-4 w-4" />
                  <span>{pausing ? 'Saving & Pausing...' : 'Pause & Exit'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
