import {
  ArrowRight,
  Award,
  BookOpenCheck,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  FileText,
  PlayCircle,
  RotateCcw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { fetchAttemptAnswerSheet, lookupSubmittedAttempts } from '../lib/api';
import { downloadAnswerSheetPdf } from '../lib/pdfMarksheet';
import type {
  ChapterSummary,
  PausedAttemptSummary,
  RecentSubmittedAttempt,
} from '../types/quiz';

interface HomePageProps {
  chapters: ChapterSummary[];
  loading: boolean;
  error: string | null;
  resumeAttemptId: string | null;
  pausedSummary: PausedAttemptSummary | null;
  recentResults: RecentSubmittedAttempt[];
  resumeError: string | null;
  onSelectChapter: (chapter: ChapterSummary) => void;
  onResumeAttempt: (attemptId: string) => void;
  onDismissResume: () => void;
}

const UNIT_FILTERS = [
  { id: 'ALL', labelEn: 'All Chapters', labelHi: 'सभी अध्याय' },
  { id: 'Unit VI', labelEn: 'Unit VI · Reproduction', labelHi: 'जनन' },
  { id: 'Unit VII', labelEn: 'Unit VII · Genetics & Evolution', labelHi: 'आनुवंशिकी एवं विकास' },
  { id: 'Unit VIII', labelEn: 'Unit VIII · Human Welfare', labelHi: 'मानव कल्याण' },
  { id: 'Unit IX', labelEn: 'Unit IX · Biotechnology', labelHi: 'जैव प्रौद्योगिकी' },
  { id: 'Unit X', labelEn: 'Unit X · Ecology', labelHi: 'पारिस्थितिकी' },
];

function formatRemainingClock(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function HomePage({
  chapters,
  loading,
  error,
  resumeAttemptId,
  pausedSummary,
  recentResults,
  resumeError,
  onSelectChapter,
  onResumeAttempt,
  onDismissResume,
}: HomePageProps) {
  const [selectedUnit, setSelectedUnit] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [manualAttemptId, setManualAttemptId] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [lookupResults, setLookupResults] = useState<RecentSubmittedAttempt[] | null>(null);
  const [searchingSheets, setSearchingSheets] = useState(false);

  const filteredChapters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return chapters.filter((ch) => {
      const unitMatch = selectedUnit === 'ALL' || ch.unitNumber === selectedUnit;
      if (!unitMatch) return false;
      if (!q) return true;
      return (
        ch.titleEn.toLowerCase().includes(q) ||
        ch.titleHi.toLowerCase().includes(q) ||
        String(ch.chapterNumber).includes(q) ||
        ch.unitNameEn.toLowerCase().includes(q)
      );
    });
  }, [chapters, selectedUnit, searchQuery]);

  const totalQuestionsBank = useMemo(
    () => chapters.reduce((sum, ch) => sum + ch.questionCount, 0),
    [chapters]
  );

  const activeResumeId = pausedSummary?.attemptId || resumeAttemptId;

  const isExactAttemptId = (val: string) => /^BSEB\d+-CH\d+-[A-Z0-9]+$/i.test(val.trim());

  const handleManualLookup = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = manualAttemptId.trim();
    setDownloadError(null);

    if (isExactAttemptId(cleaned)) {
      onResumeAttempt(cleaned.toUpperCase());
      return;
    }

    setSearchingSheets(true);
    try {
      const found = await lookupSubmittedAttempts(cleaned);
      setLookupResults(found);
      if (found.length === 0) {
        setDownloadError(
          cleaned
            ? `"${cleaned}" के लिए कोई सबमिट किया हुआ टेस्ट नहीं मिला। सही नाम या Attempt ID डालें।`
            : 'अभी कोई सबमिट किया हुआ टेस्ट उपलब्ध नहीं है। पहले कोई अध्याय चुनकर टेस्ट सबमिट करें।'
        );
      }
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : 'Unable to search submitted answer sheets right now.'
      );
    } finally {
      setSearchingSheets(false);
    }
  };

  const handleDirectDownloadAnswerSheet = async (attemptId: string) => {
    const cleaned = attemptId.trim();
    setDownloadError(null);

    if (!cleaned || !isExactAttemptId(cleaned)) {
      setSearchingSheets(true);
      try {
        const found = await lookupSubmittedAttempts(cleaned);
        setLookupResults(found);
        if (found.length === 1) {
          const singleId = found[0].attemptId;
          setDownloadingId(singleId);
          try {
            const sheet = await fetchAttemptAnswerSheet(singleId);
            await downloadAnswerSheetPdf(sheet);
          } finally {
            setDownloadingId(null);
          }
          return;
        }
        if (found.length === 0) {
          setDownloadError(
            cleaned
              ? `"${cleaned}" के लिए कोई Answer Sheet नहीं मिली। पहले टेस्ट सबमिट करें या सही Attempt ID डालें।`
              : 'Answer Sheet डाउनलोड करने के लिए अपना नाम या Attempt ID डालें (या पहले कोई टेस्ट सबमिट करें)।'
          );
        }
      } catch (err) {
        setDownloadError(
          err instanceof Error ? err.message : 'Unable to find Answer Sheet right now.'
        );
      } finally {
        setSearchingSheets(false);
      }
      return;
    }

    const upper = cleaned.toUpperCase();
    setDownloadingId(upper);
    try {
      const sheet = await fetchAttemptAnswerSheet(upper);
      await downloadAnswerSheetPdf(sheet);
    } catch (err) {
      setDownloadError(
        err instanceof Error
          ? err.message
          : 'Unable to download Answer Sheet. Verify that this Attempt ID has been submitted.'
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const displayedResults = lookupResults !== null ? lookupResults : recentResults;

  return (
    <main className="pb-20">
      {/* Resume Paused / In-Progress Exam Banner */}
      {activeResumeId && (
        <div className="border-b border-amber-300 bg-amber-50">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6 lg:px-8">
            <div className="flex items-start gap-2.5 text-sm text-amber-950">
              <RotateCcw className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                {pausedSummary ? (
                  <>
                    <p className="font-semibold">
                      Paused Quiz Ready to Resume / रुकी हुई परीक्षा वहीं से शुरू करें —{' '}
                      <span className="font-hindi">
                        Ch {pausedSummary.chapterNumber}: {pausedSummary.chapterTitleHi}
                      </span>
                    </p>
                    <p className="tabular-nums mt-0.5 text-xs text-amber-900">
                      Attempt ID: <strong className="font-mono">{pausedSummary.attemptId}</strong> ·
                      Stopped at <strong>Q{pausedSummary.currentPosition}</strong> · Answered{' '}
                      <strong>
                        {pausedSummary.answeredCount}/{pausedSummary.totalQuestions}
                      </strong>{' '}
                      · Time Left:{' '}
                      <strong>{formatRemainingClock(pausedSummary.remainingSeconds)}</strong>
                    </p>
                  </>
                ) : (
                  <span>
                    You have a saved quiz session (
                    <strong className="font-mono">{activeResumeId}</strong>). Your timer and
                    responses are preserved.
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onResumeAttempt(activeResumeId)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534]"
              >
                <PlayCircle className="h-4 w-4" />
                <span>Resume Quiz / वहीं से शुरू करें</span>
              </button>
              <button
                type="button"
                onClick={onDismissResume}
                className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Answer Sheet Download & Resume Portal */}
      <div id="answer-sheet-portal" className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2 text-xs font-bold text-[#0F294A] sm:text-sm">
            <FileCheck2 className="h-4 w-4 shrink-0 text-[#15803D]" />
            <span>
              Download Answer Sheet / उत्तर पुस्तिका डाउनलोड (Student Name या Attempt ID):
            </span>
          </div>
          <form onSubmit={(e) => void handleManualLookup(e)} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={manualAttemptId}
              onChange={(e) => setManualAttemptId(e.target.value)}
              placeholder="Student Name or Attempt ID..."
              className="w-56 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0F294A] placeholder:text-slate-400 focus:border-[#0F294A] focus:outline-none"
            />
            <button
              type="submit"
              disabled={searchingSheets}
              className="touch-manipulation rounded-lg bg-[#0F294A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163A66] disabled:opacity-65"
            >
              {searchingSheets ? 'Searching...' : 'Find / Open'}
            </button>
            <button
              type="button"
              disabled={downloadingId !== null || searchingSheets}
              onClick={() => void handleDirectDownloadAnswerSheet(manualAttemptId)}
              className="touch-manipulation inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-65"
            >
              <Download className="h-3.5 w-3.5" />
              <span>
                {downloadingId ? 'Downloading...' : 'Download Answer Sheet'}
              </span>
            </button>
          </form>
        </div>

        {(resumeError || downloadError) && (
          <div className="mx-auto max-w-7xl px-4 pb-3 text-xs font-medium text-red-700 sm:px-6 lg:px-8">
            {downloadError || resumeError}
          </div>
        )}

        {/* Matching / Recent Submitted Tests — Direct 1-Click View & Download Answer Sheet */}
        {displayedResults.length > 0 && (
          <div className="border-t border-blue-100 bg-[#EBF4FF]/70">
            <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6 lg:px-8">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#0F294A]">
                  {lookupResults !== null
                    ? `Matching Submitted Answer Sheets (${lookupResults.length}):`
                    : 'Your Recent Submitted Tests — View & Download Answer Sheet:'}
                </p>
                {lookupResults !== null && (
                  <button
                    type="button"
                    onClick={() => setLookupResults(null)}
                    className="text-[11px] font-semibold text-[#1E4E86] hover:underline"
                  >
                    Clear Search
                  </button>
                )}
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {displayedResults.slice(0, 6).map((rec) => (
                  <div
                    key={rec.attemptId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-bold text-[#0F294A]">
                        Ch {rec.chapterNumber} · {rec.studentName}
                      </p>
                      <p className="tabular-nums text-[11px] text-slate-600">
                        <span className="font-mono">{rec.attemptId}</span> ·{' '}
                        <strong className={rec.status === 'PASS' ? 'text-[#15803D]' : 'text-red-700'}>
                          {rec.marksObtained}/{rec.totalMarks} ({rec.percentage.toFixed(0)}%)
                        </strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onResumeAttempt(rec.attemptId)}
                        className="touch-manipulation rounded-md border border-[#0F294A] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F294A] hover:bg-[#EBF4FF]"
                      >
                        View Sheet
                      </button>
                      <button
                        type="button"
                        disabled={downloadingId === rec.attemptId}
                        onClick={() => void handleDirectDownloadAnswerSheet(rec.attemptId)}
                        className="touch-manipulation inline-flex items-center gap-1 rounded-md bg-[#15803D] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#166534] disabled:opacity-65"
                      >
                        <Download className="h-3 w-3" />
                        <span>
                          {downloadingId === rec.attemptId ? '...' : 'Download Answer Sheet'}
                        </span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Institutional Split Hero Banner */}
      <section className="border-b border-slate-200 bg-[#0F294A] text-white">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:px-8 lg:py-16">
          <div className="lg:col-span-7">
            <p className="text-xs font-semibold uppercase tracking-widest text-blue-200">
              Bihar School Examination Board · NCERT Bilingual Portal
            </p>
            <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-white sm:text-4xl lg:text-[42px] lg:leading-[1.15]">
              BSEB CLASS 12 BIOLOGY ONLINE TEST SERIES
            </h1>
            <p className="font-hindi mt-3 text-xl font-semibold text-blue-100 sm:text-2xl">
              बिहार विद्यालय परीक्षा समिति – कक्षा 12 जीवविज्ञान ऑनलाइन टेस्ट सीरीज
            </p>
            <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-200 sm:text-base">
              Attempt authentic chapter-wise bilingual (Hindi + English) objective tests strictly
              aligned with NCERT Class 12 Biology. Each chapter features 100 randomized MCQs, a
              90-minute examination timer, and an instant printable A4 marksheet.
            </p>

            {/* Clean Typographic Metric Strip */}
            <div className="mt-8 grid max-w-xl grid-cols-2 gap-6 border-t border-white/15 pt-6 sm:grid-cols-4">
              <div>
                <div className="tabular-nums text-2xl font-bold text-white">{chapters.length || 16}</div>
                <div className="mt-0.5 text-xs text-blue-200">NCERT Chapters</div>
              </div>
              <div>
                <div className="tabular-nums text-2xl font-bold text-white">
                  {totalQuestionsBank.toLocaleString()}
                </div>
                <div className="mt-0.5 text-xs text-blue-200">Bilingual MCQs</div>
              </div>
              <div>
                <div className="tabular-nums text-2xl font-bold text-white">90 Min</div>
                <div className="mt-0.5 text-xs text-blue-200">Per Chapter Test</div>
              </div>
              <div>
                <div className="tabular-nums text-2xl font-bold text-emerald-300">33%</div>
                <div className="mt-0.5 text-xs text-blue-200">Passing Criteria</div>
              </div>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <a
                href="#chapter-selection"
                className="inline-flex items-center gap-2 rounded-lg bg-[#15803D] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#166534]"
              >
                Select Your Chapter / अपना अध्याय चुनें
                <ArrowRight className="h-4 w-4" />
              </a>
              <button
                type="button"
                onClick={() => {
                  document
                    .getElementById('answer-sheet-portal')
                    ?.scrollIntoView({ behavior: 'smooth' });
                  void handleDirectDownloadAnswerSheet(manualAttemptId);
                }}
                className="touch-manipulation inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8]"
              >
                <Download className="h-4 w-4" />
                <span>Download Answer Sheet</span>
              </button>
              <a
                href="#exam-rules"
                className="inline-flex items-center gap-2 rounded-lg border border-white/25 bg-white/5 px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-white/10"
              >
                Examination Rules
              </a>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="overflow-hidden rounded-xl border border-white/15 bg-[#163A66] shadow-2xl">
              <img
                src="/src/assets/images/hero_biology_bseb_1796744092367.jpg"
                alt="Class 12 Biology Plant Cell and DNA Double Helix Scientific Illustration"
                width={800}
                height={500}
                decoding="async"
                fetchPriority="high"
                referrerPolicy="no-referrer"
                className="aspect-[16/10] w-full object-cover"
              />
              <div className="flex items-center justify-between border-t border-white/10 bg-[#0A1D36]/90 px-4 py-3 text-xs text-blue-100">
                <span>NCERT Class 12 Biology (Units VI – X)</span>
                <span className="font-mono text-emerald-300">Hindi + English</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Chapter Selection Grid */}
      <section id="chapter-selection" className="mx-auto max-w-7xl px-4 pt-12 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 md:flex-row md:items-end">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-[#0F294A] sm:text-3xl">
              Select Your Chapter{' '}
              <span className="font-hindi font-semibold text-[#1E4E86]">
                / अपना अध्याय चुनें
              </span>
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Choose any chapter below to register and start its full 100-question bilingual
              examination.
            </p>
          </div>

          {/* Search Input */}
          <div className="relative w-full md:w-80">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chapter (Hindi or English)..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-3.5 pl-10 text-sm text-[#0F294A] placeholder:text-slate-400 focus:border-[#0F294A] focus:outline-none"
            />
          </div>
        </div>

        {/* Unit Filter Tabs */}
        <div className="mt-5 flex gap-2 overflow-x-auto pb-2">
          {UNIT_FILTERS.map((unit) => {
            const active = selectedUnit === unit.id;
            return (
              <button
                key={unit.id}
                type="button"
                onClick={() => setSelectedUnit(unit.id)}
                className={`touch-manipulation shrink-0 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors sm:text-sm ${
                  active
                    ? 'border-[#0F294A] bg-[#0F294A] text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-[#0F294A]/40 hover:bg-[#EBF4FF]/60'
                }`}
              >
                {unit.labelEn}
              </button>
            );
          })}
        </div>

        {/* Error / Loading / Grid */}
        {error && (
          <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}

        {loading ? (
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-56 animate-pulse rounded-xl border border-slate-200 bg-white p-6"
              >
                <div className="h-4 w-24 rounded bg-slate-200" />
                <div className="mt-4 h-6 w-3/4 rounded bg-slate-200" />
                <div className="mt-2 h-5 w-2/3 rounded bg-slate-100" />
                <div className="mt-10 h-10 w-full rounded bg-slate-200" />
              </div>
            ))}
          </div>
        ) : filteredChapters.length === 0 ? (
          <div className="mt-8 rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
            <p className="text-base font-semibold text-[#0F294A]">No matching chapters found.</p>
            <p className="mt-1 text-sm text-slate-500">
              Try clearing your search keyword or selecting All Chapters.
            </p>
          </div>
        ) : (
          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredChapters.map((ch) => (
              <article
                key={ch.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-6 shadow-xs transition-all hover:border-[#0F294A]/40 hover:shadow-md"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-500">
                    <span className="font-mono uppercase tracking-wider text-[#1E4E86]">
                      Chapter {String(ch.chapterNumber).padStart(2, '0')} · {ch.unitNumber}
                    </span>
                    <span className="truncate text-right text-slate-500">{ch.unitNameEn}</span>
                  </div>

                  <h3 className="font-hindi mt-3 text-lg font-bold leading-snug text-[#0F294A]">
                    {ch.titleHi}
                  </h3>
                  <p className="mt-1 text-sm font-medium text-slate-700">{ch.titleEn}</p>

                  {/* Clean tabular specification table (Zero-pill discipline) */}
                  <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-slate-100 pt-4 text-xs text-slate-600">
                    <div className="flex items-center justify-between">
                      <dt className="text-slate-500">Questions</dt>
                      <dd className="tabular-nums font-semibold text-[#0F294A]">
                        {ch.questionCount}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between">
                      <dt className="text-slate-500">Total Marks</dt>
                      <dd className="tabular-nums font-semibold text-[#0F294A]">{ch.totalMarks}</dd>
                    </div>
                    <div className="flex items-center justify-between">
                      <dt className="text-slate-500">Duration</dt>
                      <dd className="tabular-nums font-semibold text-[#0F294A]">
                        {ch.durationMinutes} Min
                      </dd>
                    </div>
                    <div className="flex items-center justify-between">
                      <dt className="text-slate-500">Passing</dt>
                      <dd className="tabular-nums font-semibold text-[#15803D]">
                        {ch.passingPercentage}%
                      </dd>
                    </div>
                  </dl>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectChapter(ch)}
                  disabled={ch.questionCount === 0}
                  className="touch-manipulation mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F294A] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#163A66] disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  <span>Start Quiz / क्विज़ शुरू करें</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Examination Rules & Format Section */}
      <section id="exam-rules" className="mx-auto mt-16 max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
          <div className="border-b border-slate-200 pb-5">
            <h2 className="text-xl font-bold text-[#0F294A] sm:text-2xl">
              Examination Guidelines{' '}
              <span className="font-hindi font-semibold text-[#1E4E86]">/ परीक्षा के नियम</span>
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Review the standard Bihar Board (BSEB) online MCQ test rules before starting.
            </p>
          </div>

          <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#EBF4FF] text-[#0F294A]">
                <FileText className="h-5 w-5" />
              </div>
              <h3 className="text-sm font-bold text-[#0F294A]">100 Bilingual NCERT MCQs</h3>
              <p className="text-xs leading-relaxed text-slate-600">
                Every question and all four options appear simultaneously in Hindi and English.
                Questions and options are freshly shuffled for every attempt.
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#EBF4FF] text-[#0F294A]">
                <Clock className="h-5 w-5" />
              </div>
              <h3 className="text-sm font-bold text-[#0F294A]">90-Minute Auto-Submit Timer</h3>
              <p className="text-xs leading-relaxed text-slate-600">
                A live countdown timer tracks your attempt. Your progress auto-saves on every
                question, and the quiz submits automatically when time expires.
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-[#15803D]">
                <Award className="h-5 w-5" />
              </div>
              <h3 className="text-sm font-bold text-[#0F294A]">Scoring &amp; 33% Pass Rule</h3>
              <p className="text-xs leading-relaxed text-slate-600">
                +1 mark for each correct answer, 0 marks for incorrect or unattempted questions (no
                negative marking). Minimum 33% is required to pass.
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-50 text-amber-800">
                <ShieldAlert className="h-5 w-5" />
              </div>
              <h3 className="text-sm font-bold text-[#0F294A]">Strict Examination Mode</h3>
              <p className="text-xs leading-relaxed text-slate-600">
                Correct answers, explanations, and scores remain strictly hidden until final
                submission. Print or download your A4 marksheet right after finishing.
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-slate-100 pt-5 text-xs text-slate-600">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-[#15803D]" />
              Mandatory student registration saved with every attempt
            </span>
            <span className="flex items-center gap-1.5">
              <BookOpenCheck className="h-4 w-4 text-[#1E4E86]" />
              Unique Attempt ID prevents accidental duplicate submissions
            </span>
          </div>
        </div>
      </section>
    </main>
  );
}
