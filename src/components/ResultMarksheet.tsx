import {
  ArrowLeft,
  CheckCircle2,
  Cloud,
  Download,
  FileCheck2,
  ListChecks,
  Printer,
  RotateCw,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { fetchAttemptAnswerSheet, fetchQuestionAnswerDescription } from '../lib/api';
import {
  downloadAnswerSheetPdf,
  downloadResultPdf,
  formatSubmittedDateTime,
  formatTimeTaken,
} from '../lib/pdfMarksheet';
import type { AttemptAnswerSheet, AttemptResult } from '../types/quiz';

interface ResultMarksheetProps {
  result: AttemptResult;
  onTakeAnotherQuiz: () => void;
  onBackToChapters: () => void;
  isAdminPreview?: boolean;
  onCloseAdminPreview?: () => void;
}

export function ResultMarksheet({
  result,
  onTakeAnotherQuiz,
  onBackToChapters,
  isAdminPreview = false,
  onCloseAdminPreview,
}: ResultMarksheetProps) {
  const isPass = result.status === 'PASS';
  const [cloudStatus, setCloudStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [cloudMessage, setCloudMessage] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const [answerSheet, setAnswerSheet] = useState<AttemptAnswerSheet | null>(null);
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [downloadingSheet, setDownloadingSheet] = useState(false);
  const [showAnswerSheet, setShowAnswerSheet] = useState(true);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [sheetFilter, setSheetFilter] = useState<'all' | 'wrong' | 'correct' | 'unattempted'>('all');
  const [openExplainPos, setOpenExplainPos] = useState<number | null>(null);
  const [loadingExplainPos, setLoadingExplainPos] = useState<number | null>(null);
  const [explainErrors, setExplainErrors] = useState<Record<number, string>>({});

  useEffect(() => {
    let active = true;
    setAnswerSheet(null);
    setSheetError(null);
    setOpenExplainPos(null);
    setLoadingSheet(true);

    fetchAttemptAnswerSheet(result.attemptId)
      .then((data) => {
        if (active) {
          setAnswerSheet(data);
        }
      })
      .catch((err) => {
        if (active) {
          setSheetError(
            err instanceof Error
              ? err.message
              : 'Unable to load Answer Sheet for this attempt right now.'
          );
        }
      })
      .finally(() => {
        if (active) {
          setLoadingSheet(false);
        }
      });

    return () => {
      active = false;
    };
  }, [result.attemptId]);

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPdf = async () => {
    setSheetError(null);
    setDownloadingPdf(true);
    try {
      await downloadResultPdf(result);
    } catch (err) {
      setSheetError(
        err instanceof Error ? err.message : 'Unable to download Marksheet PDF right now.'
      );
    } finally {
      setDownloadingPdf(false);
    }
  };

  const ensureAnswerSheet = async (): Promise<AttemptAnswerSheet | null> => {
    if (answerSheet) return answerSheet;
    setSheetError(null);
    setLoadingSheet(true);
    try {
      const data = await fetchAttemptAnswerSheet(result.attemptId);
      setAnswerSheet(data);
      return data;
    } catch (err) {
      setSheetError(
        err instanceof Error
          ? err.message
          : 'Unable to load Answer Sheet for this attempt right now.'
      );
      return null;
    } finally {
      setLoadingSheet(false);
    }
  };

  const handleDownloadAnswerSheet = async (wrongOnly = false) => {
    setSheetError(null);
    setDownloadingSheet(true);
    try {
      const sheet = await ensureAnswerSheet();
      if (sheet) {
        await downloadAnswerSheetPdf(sheet, { wrongOnly });
      }
    } catch (err) {
      setSheetError(
        err instanceof Error ? err.message : 'Unable to download Answer Sheet PDF right now.'
      );
    } finally {
      setDownloadingSheet(false);
    }
  };

  const handleToggleAnswerSheet = async () => {
    if (showAnswerSheet) {
      setShowAnswerSheet(false);
      return;
    }
    const sheet = await ensureAnswerSheet();
    if (sheet) {
      setShowAnswerSheet(true);
    }
  };

  const handleBlueCorrectClick = async (position: number) => {
    if (openExplainPos === position) {
      setOpenExplainPos(null);
      return;
    }
    setOpenExplainPos(position);

    const existing = answerSheet?.items.find((i) => i.position === position);
    if (existing && (existing.answerDescHi || existing.answerDescEn)) {
      return;
    }

    setLoadingExplainPos(position);
    setExplainErrors((prev) => {
      const next = { ...prev };
      delete next[position];
      return next;
    });

    try {
      const desc = await fetchQuestionAnswerDescription(result.attemptId, position);
      setAnswerSheet((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          items: prev.items.map((item) =>
            item.position === position
              ? {
                  ...item,
                  answerDescEn: desc.answerDescEn,
                  answerDescHi: desc.answerDescHi,
                }
              : item
          ),
        };
      });
    } catch (err) {
      setExplainErrors((prev) => ({
        ...prev,
        [position]:
          err instanceof Error ? err.message : 'Unable to load answer description right now.',
      }));
    } finally {
      setLoadingExplainPos((cur) => (cur === position ? null : cur));
    }
  };

  const filteredSheetItems = answerSheet
    ? answerSheet.items.filter((item) =>
        sheetFilter === 'all' ? true : item.outcome === sheetFilter
      )
    : [];

  const handleSaveToCloud = async () => {
    setCloudStatus('saving');
    setCloudMessage(null);
    try {
      const fb = await import('../lib/firebase');
      const user = fb.auth.currentUser || (await fb.signInWithGoogle());
      await fb.saveResultToCloud(result, user);
      setCloudStatus('saved');
      setCloudMessage('Result saved to Firebase Cloud.');
    } catch (err) {
      setCloudStatus('error');
      setCloudMessage(
        err instanceof Error ? err.message : 'Unable to save to Firebase Cloud right now.'
      );
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Top Action Toolbar (Hidden in Print) */}
      <div className="no-print mb-6 space-y-2.5 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handlePrint}
              className="touch-manipulation inline-flex items-center gap-2 rounded-lg bg-[#0F294A] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#163A66]"
            >
              <Printer className="h-4 w-4" />
              <span>Print Result</span>
            </button>

            <button
              type="button"
              disabled={downloadingPdf}
              onClick={() => void handleDownloadPdf()}
              className="touch-manipulation inline-flex items-center gap-2 rounded-lg bg-[#15803D] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#166534] disabled:opacity-65"
            >
              <Download className="h-4 w-4" />
              <span>{downloadingPdf ? 'Preparing PDF...' : 'Download Marksheet PDF'}</span>
            </button>

            <button
              type="button"
              disabled={downloadingSheet}
              onClick={() => void handleDownloadAnswerSheet()}
              className="touch-manipulation inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-65"
            >
              <FileCheck2 className="h-4 w-4" />
              <span>
                {downloadingSheet ? 'Downloading Answer Sheet...' : 'Download Answer Sheet'}
              </span>
            </button>

            <button
              type="button"
              disabled={loadingSheet}
              onClick={() => void handleToggleAnswerSheet()}
              className="touch-manipulation inline-flex items-center gap-2 rounded-lg border border-[#0F294A] bg-white px-4 py-2.5 text-sm font-semibold text-[#0F294A] transition-colors hover:bg-[#EBF4FF] disabled:opacity-65"
            >
              <ListChecks className="h-4 w-4" />
              <span>
                {loadingSheet && !downloadingSheet
                  ? 'Loading...'
                  : showAnswerSheet
                    ? 'Hide Answer Sheet'
                    : 'View Answer Sheet'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleSaveToCloud()}
              disabled={cloudStatus === 'saving' || cloudStatus === 'saved'}
              className="touch-manipulation inline-flex items-center gap-2 rounded-lg border border-[#1E4E86] bg-[#EBF4FF] px-4 py-2.5 text-sm font-semibold text-[#0F294A] transition-colors hover:bg-blue-100 disabled:opacity-65"
            >
              <Cloud className="h-4 w-4" />
              <span>
                {cloudStatus === 'saving'
                  ? 'Saving...'
                  : cloudStatus === 'saved'
                    ? 'Saved to Cloud'
                    : 'Save to Cloud'}
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isAdminPreview && onCloseAdminPreview ? (
              <button
                type="button"
                onClick={onCloseAdminPreview}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-[#0F294A] hover:bg-slate-50"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Back to Admin</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onTakeAnotherQuiz}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F294A] bg-white px-4 py-2.5 text-sm font-semibold text-[#0F294A] hover:bg-[#EBF4FF]"
                >
                  <RotateCw className="h-4 w-4" />
                  <span>Take Another Quiz</span>
                </button>

                <button
                  type="button"
                  onClick={onBackToChapters}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Back to Chapter Selection</span>
                </button>
              </>
            )}
          </div>
        </div>

        {cloudMessage && (
          <p
            className={`text-xs font-medium ${
              cloudStatus === 'error' ? 'text-red-700' : 'text-[#15803D]'
            }`}
          >
            {cloudMessage}
          </p>
        )}

        {sheetError && <p className="text-xs font-medium text-red-700">{sheetError}</p>}
      </div>

      {/* Official A4 Printable Marksheet */}
      <article className="marksheet-sheet overflow-hidden rounded-2xl border-2 border-[#0F294A] bg-white shadow-lg">
        {/* Institutional Header */}
        <header className="bg-[#0F294A] px-6 py-6 text-center text-white sm:px-8">
          <p className="text-sm font-extrabold uppercase tracking-widest text-emerald-300 sm:text-base">
            STUDENT COACHING INSTITUTE, GYANIMORE
          </p>
          <p className="mt-1 text-xs font-semibold uppercase tracking-widest text-blue-200">
            Bihar School Examination Board (Class 12) · NCERT Bilingual Assessment
          </p>
          <h1 className="mt-1.5 text-xl font-extrabold tracking-tight sm:text-2xl">
            BSEB CLASS 12 BIOLOGY ONLINE TEST SERIES
          </h1>
          <p className="font-hindi mt-1 text-base font-medium text-blue-100">
            बिहार विद्यालय परीक्षा समिति – कक्षा 12 जीवविज्ञान ऑनलाइन टेस्ट सीरीज
          </p>
          <div className="mx-auto mt-3 inline-block border-t border-b border-white/30 px-4 py-1 text-xs font-bold uppercase tracking-widest text-white">
            Statement of Marks / परीक्षा अंकपत्र
          </div>
        </header>

        {/* Attempt Reference Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-[#EBF4FF] px-6 py-3 text-xs font-semibold text-[#0F294A] sm:px-8">
          <span>
            Attempt ID: <strong className="font-mono">{result.attemptId}</strong>
          </span>
          <span>
            Submitted On:{' '}
            <strong className="tabular-nums">{formatSubmittedDateTime(result.submittedAt)}</strong>
          </span>
        </div>

        <div className="space-y-6 px-6 py-6 sm:px-8 sm:py-7">
          {/* Section 1: Student & Examination Details */}
          <section>
            <h2 className="border-b-2 border-[#0F294A] pb-1.5 text-xs font-bold uppercase tracking-wider text-[#0F294A]">
              Student &amp; Examination Details / छात्र एवं परीक्षा विवरण
            </h2>

            <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-2.5">
                <dt className="text-xs font-medium text-slate-500">Student Name / छात्र का नाम</dt>
                <dd className="mt-0.5 font-bold text-[#0F294A]">{result.studentName}</dd>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-2.5">
                <dt className="text-xs font-medium text-slate-500">
                  Institute Name / विद्यालय या कोचिंग
                </dt>
                <dd className="mt-0.5 font-bold text-[#0F294A]">{result.instituteName}</dd>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-2.5">
                <dt className="text-xs font-medium text-slate-500">Class &amp; Subject / कक्षा व विषय</dt>
                <dd className="mt-0.5 font-semibold text-[#0F294A]">
                  {result.className} — {result.subjectNameEn} ({result.subjectNameHi})
                </dd>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-2.5">
                <dt className="text-xs font-medium text-slate-500">Time Taken / लिया गया समय</dt>
                <dd className="tabular-nums mt-0.5 font-semibold text-[#0F294A]">
                  {formatTimeTaken(result.timeTakenSeconds)}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    (out of {result.durationMinutes} min)
                  </span>
                </dd>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-2.5 sm:col-span-2">
                <dt className="text-xs font-medium text-slate-500">Chapter / अध्याय</dt>
                <dd className="mt-0.5 font-bold text-[#0F294A]">
                  Chapter {result.chapterNumber}: {result.chapterTitleEn}{' '}
                  <span className="font-hindi font-semibold text-[#1E4E86]">
                    ({result.chapterTitleHi})
                  </span>
                </dd>
              </div>
            </dl>
          </section>

          {/* Section 2: Marks Summary Table */}
          <section>
            <h2 className="border-b-2 border-[#0F294A] pb-1.5 text-xs font-bold uppercase tracking-wider text-[#0F294A]">
              Marks Summary / अंक विवरण
            </h2>

            <div className="mt-3 overflow-hidden rounded-lg border border-slate-200">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="bg-[#0F294A] text-xs uppercase tracking-wider text-white">
                    <th className="px-4 py-2.5 font-semibold">Evaluation Parameter</th>
                    <th className="px-4 py-2.5 font-semibold">Marking Scheme</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Score / Count</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  <tr>
                    <td className="px-4 py-2.5 font-medium text-slate-800">
                      Total Questions / कुल प्रश्न
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-500">1 Mark Each</td>
                    <td className="tabular-nums px-4 py-2.5 text-right font-bold text-[#0F294A]">
                      {result.totalQuestions}
                    </td>
                  </tr>
                  <tr className="bg-slate-50/60">
                    <td className="px-4 py-2.5 font-medium text-slate-800">
                      Correct Answers / सही उत्तर
                    </td>
                    <td className="px-4 py-2.5 text-xs text-[#15803D]">+1 Mark per Correct Answer</td>
                    <td className="tabular-nums px-4 py-2.5 text-right font-bold text-[#15803D]">
                      {result.correctAnswers}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 font-medium text-slate-800">
                      Incorrect Answers / गलत उत्तर
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-500">0 Mark (No Negative)</td>
                    <td className="tabular-nums px-4 py-2.5 text-right font-bold text-red-700">
                      {result.incorrectAnswers}
                    </td>
                  </tr>
                  <tr className="bg-slate-50/60">
                    <td className="px-4 py-2.5 font-medium text-slate-800">
                      Unattempted Questions / अनुत्तरित प्रश्न
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-500">0 Mark</td>
                    <td className="tabular-nums px-4 py-2.5 text-right font-bold text-slate-600">
                      {result.unattemptedQuestions}
                    </td>
                  </tr>
                  <tr className="bg-[#EBF4FF]">
                    <td className="px-4 py-3 font-bold text-[#0F294A]">
                      Total Marks Obtained / प्राप्त अंक
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-600">
                      Out of {result.totalMarks} Marks
                    </td>
                    <td className="tabular-nums px-4 py-3 text-right text-base font-extrabold text-[#0F294A]">
                      {result.marksObtained} / {result.totalMarks}
                    </td>
                  </tr>
                  <tr className="bg-[#EBF4FF]/60">
                    <td className="px-4 py-3 font-bold text-[#0F294A]">
                      Percentage / प्रतिशत
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-600">
                      Passing Criteria: {result.passingPercentage}%
                    </td>
                    <td className="tabular-nums px-4 py-3 text-right text-base font-extrabold text-[#0F294A]">
                      {result.percentage.toFixed(2)}%
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* Section 3: Final Pass / Fail Status Banner */}
          <section
            className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border-2 px-5 py-4 ${
              isPass
                ? 'border-[#15803D] bg-emerald-50 text-emerald-950'
                : 'border-red-700 bg-red-50 text-red-950'
            }`}
          >
            <div className="flex items-center gap-3">
              {isPass ? (
                <CheckCircle2 className="h-9 w-9 shrink-0 text-[#15803D]" />
              ) : (
                <XCircle className="h-9 w-9 shrink-0 text-red-700" />
              )}
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider opacity-80">
                  Final Result Status / अंतिम परिणाम
                </p>
                <p className="text-2xl font-extrabold tracking-tight">
                  {result.status} {isPass ? '— उत्तीर्ण' : '— अनुत्तीर्ण'}
                </p>
              </div>
            </div>

            <div className="text-right">
              <div className="tabular-nums text-3xl font-extrabold text-[#0F294A]">
                {result.percentage.toFixed(2)}%
              </div>
              <div className="tabular-nums text-xs font-semibold text-slate-600">
                Score: {result.marksObtained} / {result.totalMarks}
              </div>
            </div>
          </section>

          {/* Direct Download Action Bar (Hidden in Print) */}
          <div className="no-print flex flex-wrap items-center justify-center gap-3 rounded-xl border border-blue-200 bg-[#EBF4FF]/80 px-4 py-3">
            <button
              type="button"
              disabled={downloadingSheet}
              onClick={() => void handleDownloadAnswerSheet(false)}
              className="touch-manipulation inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-bold text-white shadow-xs transition-colors hover:bg-[#1D4ED8] disabled:opacity-65"
            >
              <Download className="h-4 w-4" />
              <span>
                {downloadingSheet
                  ? 'Downloading Answer Sheet...'
                  : 'Download Answer Sheet / उत्तर पुस्तिका डाउनलोड'}
              </span>
            </button>
            <button
              type="button"
              disabled={downloadingPdf}
              onClick={() => void handleDownloadPdf()}
              className="touch-manipulation inline-flex items-center gap-2 rounded-lg bg-[#15803D] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#166534] disabled:opacity-65"
            >
              <Download className="h-4 w-4" />
              <span>{downloadingPdf ? 'Preparing PDF...' : 'Download Marksheet PDF'}</span>
            </button>
          </div>

          {/* Official Institute & Signatory Block */}
          <section className="rounded-xl border border-slate-200 bg-slate-50/80 px-5 py-4">
            <p className="text-center text-sm font-extrabold uppercase tracking-wider text-[#0F294A]">
              STUDENT COACHING INSTITUTE, GYANIMORE
            </p>
            <div className="mt-4 grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 text-center sm:grid-cols-2">
              <div>
                <p className="text-sm font-bold text-[#0F294A]">Mr. Vishwajeet Kumar</p>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Director
                </p>
              </div>
              <div>
                <p className="text-sm font-bold text-[#0F294A]">Mr. Mithlesh Kumar</p>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Incharge
                </p>
              </div>
            </div>
          </section>

          {/* Footer Verification */}
          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 text-[11px] text-slate-500">
            <span>
              Electronically generated marksheet · STUDENT COACHING INSTITUTE, GYANIMORE · BSEB
              Class 12 Biology Online Test Series
            </span>
            <span className="font-mono">Ref: {result.attemptId}</span>
          </footer>
        </div>
      </article>

      {/* Compact Color-Coded A/B/C/D Answer Sheet (Auto-shown below Marksheet, hidden when printing 1-page Marksheet) */}
      {showAnswerSheet && (
        <section
          id="answer-sheet-section"
          className="no-print mt-8 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
        >
          {!answerSheet ? (
            <div className="px-6 py-8 text-center text-sm font-medium text-slate-600">
              {loadingSheet
                ? 'Loading Answer Sheet / उत्तर पुस्तिका लोड हो रही है...'
                : sheetError || 'Answer Sheet unavailable.'}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-[#0F294A] px-5 py-4 text-white sm:px-6">
            <div>
              <h2 className="text-base font-bold sm:text-lg">
                Answer Sheet / उत्तर पुस्तिका (A, B, C, D)
              </h2>
              <p className="text-xs text-blue-200">
                Blue विकल्प पर क्लिक करके केवल उसका सही उत्तर विवरण देखें।
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {result.incorrectAnswers > 0 && (
                <button
                  type="button"
                  disabled={downloadingSheet}
                  onClick={() => void handleDownloadAnswerSheet(true)}
                  className="touch-manipulation inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-65"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Wrong Only PDF ({result.incorrectAnswers})</span>
                </button>
              )}
              <button
                type="button"
                disabled={downloadingSheet}
                onClick={() => void handleDownloadAnswerSheet(false)}
                className="touch-manipulation inline-flex items-center gap-2 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-65"
              >
                <Download className="h-4 w-4" />
                <span>{downloadingSheet ? 'Preparing PDF...' : 'Download Answer Sheet PDF'}</span>
              </button>
            </div>
          </div>

          {/* Color Legend + Filter Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3 sm:px-6">
            <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-700">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-full bg-[#15803D]" />
                <span>Correct (Selected)</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-full bg-[#2563EB]" />
                <span>Correct Answer (Click)</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-full bg-[#DC2626]" />
                <span>Wrong (Selected)</span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${answerSheet.items.length})` },
                  { id: 'wrong', label: `Wrong (${result.incorrectAnswers})` },
                  { id: 'correct', label: `Correct (${result.correctAnswers})` },
                  { id: 'unattempted', label: `Skipped (${result.unattemptedQuestions})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSheetFilter(tab.id)}
                  className={`touch-manipulation rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                    sheetFilter === tab.id
                      ? 'border-[#0F294A] bg-[#0F294A] text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-[#EBF4FF]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Clean OMR A, B, C, D Rows */}
          <div className="p-4 sm:p-6">
            {filteredSheetItems.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                No questions in this category.
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {filteredSheetItems.map((item) => {
                  const labels: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];
                  const isExpanded = openExplainPos === item.position;
                  const isLoadingExplain = loadingExplainPos === item.position;
                  const explainErr = explainErrors[item.position];
                  const correctOpt = item.options[item.correctOptionIndex];

                  return (
                    <div
                      key={item.questionId}
                      className="rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="tabular-nums min-w-[3.2rem] text-sm font-extrabold text-[#0F294A]">
                          Q{item.position}
                        </span>

                        <div className="flex items-center gap-2.5">
                          {labels.map((label, idx) => {
                            const isCorrect = idx === item.correctOptionIndex;
                            const isSelected = idx === item.selectedOptionIndex;

                            const isGreen = isCorrect && isSelected;
                            const isBlue = isCorrect && !isSelected;
                            const isRed = !isCorrect && isSelected;

                            if (isBlue) {
                              return (
                                <button
                                  key={label}
                                  type="button"
                                  onClick={() => void handleBlueCorrectClick(item.position)}
                                  title="Click to view Answer Description"
                                  aria-expanded={isExpanded}
                                  className={`touch-manipulation flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border-2 border-[#2563EB] bg-[#2563EB] text-xs font-extrabold text-white shadow-xs transition-transform hover:scale-105 hover:bg-[#1D4ED8] ${
                                    isExpanded ? 'ring-2 ring-[#2563EB] ring-offset-2' : ''
                                  }`}
                                >
                                  {label}
                                </button>
                              );
                            }

                            return (
                              <span
                                key={label}
                                className={`flex h-9 w-9 select-none items-center justify-center rounded-full border-2 text-xs font-extrabold ${
                                  isGreen
                                    ? 'border-[#15803D] bg-[#15803D] text-white'
                                    : isRed
                                      ? 'border-[#DC2626] bg-[#DC2626] text-white'
                                      : 'border-slate-300 bg-white text-slate-600'
                                }`}
                              >
                                {label}
                              </span>
                            );
                          })}
                        </div>
                      </div>

                      {/* Pure Answer Description Panel (Opens ONLY on clicking the Blue correct option) */}
                      {isExpanded && (
                        <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50/80 px-3.5 py-2.5 text-xs leading-relaxed text-[#0F294A]">
                          <p className="font-hindi font-bold text-[#1D4ED8]">
                            {item.correctOptionLabel}. {correctOpt?.hi}{' '}
                            {correctOpt?.en && correctOpt.en !== correctOpt.hi
                              ? `(${correctOpt.en})`
                              : ''}
                          </p>
                          {isLoadingExplain ? (
                            <p className="mt-1.5 text-xs text-slate-600">Loading answer...</p>
                          ) : explainErr ? (
                            <p className="mt-1.5 text-xs text-red-700">{explainErr}</p>
                          ) : (
                            <>
                              {item.answerDescHi && (
                                <p className="font-hindi mt-1.5 text-sm font-medium text-[#0F294A]">
                                  {item.answerDescHi}
                                </p>
                              )}
                              {item.answerDescEn && (
                                <p className="mt-1 text-xs text-slate-700">{item.answerDescEn}</p>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
