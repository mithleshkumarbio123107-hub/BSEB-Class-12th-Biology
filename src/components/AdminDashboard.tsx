import {
  Award,
  BarChart3,
  BookOpen,
  Cloud,
  CloudUpload,
  Code2,
  Download,
  Eye,
  FileSpreadsheet,
  KeyRound,
  Lock,
  LogOut,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { lazy, Suspense, useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  downloadAdminExport,
  fetchAdminAttempts,
  fetchAdminAuthStatus,
  fetchAdminInstitutes,
  fetchAdminStats,
  fetchAttemptAnswerSheet,
  loginAdmin,
  setupAdminPassword,
} from '../lib/api';
import {
  downloadAnswerSheetPdf,
  formatSubmittedDateTime,
  formatTimeTaken,
} from '../lib/pdfMarksheet';
import type { AdminOverviewStats, AttemptResult, ChapterSummary } from '../types/quiz';
import { ResultMarksheet } from './ResultMarksheet';

const AdminQuestionManager = lazy(() =>
  import('./AdminQuestionManager').then((m) => ({ default: m.AdminQuestionManager }))
);
const WordPressEmbedGuide = lazy(() =>
  import('./WordPressEmbedGuide').then((m) => ({ default: m.WordPressEmbedGuide }))
);

interface AdminDashboardProps {
  chapters: ChapterSummary[];
  onChaptersChanged: () => void;
}

type AdminTab = 'overview' | 'questions' | 'results' | 'wordpress';

export function AdminDashboard({ chapters, onChaptersChanged }: AdminDashboardProps) {
  // Admin Bearer token is held ONLY in React memory (never localStorage/sessionStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<{
    loaded: boolean;
    configured: boolean;
    envLocked: boolean;
  }>({ loaded: false, configured: true, envLocked: false });

  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [stats, setStats] = useState<AdminOverviewStats | null>(null);
  const [attempts, setAttempts] = useState<AttemptResult[]>([]);
  const [institutes, setInstitutes] = useState<string[]>([]);
  const [previewResult, setPreviewResult] = useState<AttemptResult | null>(null);

  // Student Results Filters
  const [searchStudent, setSearchStudent] = useState('');
  const [filterInstitute, setFilterInstitute] = useState('ALL');
  const [filterChapter, setFilterChapter] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [sortBy, setSortBy] = useState('recent');
  const [exportError, setExportError] = useState<string | null>(null);
  const [downloadingSheetId, setDownloadingSheetId] = useState<string | null>(null);

  // Firebase Cloud Backup State (Google Auth + Firestore — loaded lazily on demand)
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [cloudResults, setCloudResults] = useState<AttemptResult[]>([]);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudNotice, setCloudNotice] = useState<string | null>(null);
  const [showCloudView, setShowCloudView] = useState(false);

  const handleConnectFirebase = async () => {
    setCloudBusy(true);
    setCloudNotice(null);
    try {
      const fb = await import('../lib/firebase');
      const user = await fb.signInWithGoogle();
      setFirebaseUser(user);
      const cloudList = await fb.fetchCloudResults(user);
      setCloudResults(cloudList);
      setCloudNotice(`Connected to Firebase as ${user.email} (${cloudList.length} cloud records).`);
    } catch (err) {
      setCloudNotice(err instanceof Error ? err.message : 'Firebase Google sign-in failed.');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleSyncToFirebase = async () => {
    setCloudBusy(true);
    setCloudNotice(null);
    try {
      const fb = await import('../lib/firebase');
      const user = firebaseUser || fb.auth.currentUser || (await fb.signInWithGoogle());
      setFirebaseUser(user);
      let uploaded = 0;
      for (const item of attempts.slice(0, 50)) {
        const created = await fb.saveResultToCloud(item, user);
        if (created) uploaded++;
      }
      const refreshed = await fb.fetchCloudResults(user);
      setCloudResults(refreshed);
      setCloudNotice(
        `Firebase backup complete: ${uploaded} new result(s) synced (${refreshed.length} total in Firestore).`
      );
    } catch (err) {
      setCloudNotice(err instanceof Error ? err.message : 'Firebase cloud sync failed.');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleDisconnectFirebase = async () => {
    const fb = await import('../lib/firebase');
    await fb.signOutGoogle();
    setFirebaseUser(null);
    setCloudResults([]);
    setShowCloudView(false);
  };

  useEffect(() => {
    fetchAdminAuthStatus()
      .then((res) => {
        setAuthStatus({ loaded: true, configured: res.configured, envLocked: res.envLocked });
      })
      .catch(() => {
        setAuthStatus({ loaded: true, configured: true, envLocked: false });
      });
  }, []);

  const loadDashboardData = useCallback(async () => {
    if (!adminToken) return;
    try {
      const [overviewData, instList] = await Promise.all([
        fetchAdminStats(adminToken),
        fetchAdminInstitutes(adminToken),
      ]);
      setStats(overviewData);
      setInstitutes(instList);
    } catch {
      setAdminToken(null);
      setAuthError('Admin session expired. Please sign in again.');
    }
  }, [adminToken]);

  const loadAttempts = useCallback(async () => {
    if (!adminToken) return;
    try {
      const list = await fetchAdminAttempts(adminToken, {
        search: searchStudent,
        institute: filterInstitute,
        chapterId: filterChapter,
        resultStatus: filterStatus,
        sortBy,
      });
      setAttempts(list);
    } catch {
      // handled gracefully
    }
  }, [adminToken, searchStudent, filterInstitute, filterChapter, filterStatus, sortBy]);

  useEffect(() => {
    if (adminToken) {
      void loadDashboardData();
    }
  }, [adminToken, loadDashboardData]);

  useEffect(() => {
    if (!adminToken) return;
    const t = window.setTimeout(() => {
      void loadAttempts();
    }, 200);
    return () => window.clearTimeout(t);
  }, [adminToken, loadAttempts]);

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (!authStatus.configured) {
      if (passwordInput.trim().length < 8) {
        setAuthError('Admin password must be at least 8 characters long.');
        return;
      }
      if (passwordInput !== confirmPasswordInput) {
        setAuthError('Passwords do not match.');
        return;
      }
    }

    setAuthLoading(true);
    try {
      const res = authStatus.configured
        ? await loginAdmin(passwordInput)
        : await setupAdminPassword(passwordInput);
      setAdminToken(res.token);
      setPasswordInput('');
      setConfirmPasswordInput('');
      setAuthStatus((prev) => ({ ...prev, configured: true }));
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleExport = async (format: 'csv' | 'xlsx') => {
    if (!adminToken) return;
    setExportError(null);
    try {
      await downloadAdminExport(adminToken, format, {
        search: searchStudent,
        institute: filterInstitute,
        chapterId: filterChapter,
        resultStatus: filterStatus,
        sortBy,
      });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Export failed.');
    }
  };

  const handleDownloadStudentAnswerSheet = async (attemptId: string) => {
    setExportError(null);
    setDownloadingSheetId(attemptId);
    try {
      const sheet = await fetchAttemptAnswerSheet(attemptId);
      await downloadAnswerSheetPdf(sheet);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Unable to download student Answer Sheet.'
      );
    } finally {
      setDownloadingSheetId(null);
    }
  };

  // Previewing an individual student's full printable A4 marksheet
  if (previewResult) {
    return (
      <ResultMarksheet
        result={previewResult}
        onTakeAnotherQuiz={() => setPreviewResult(null)}
        onBackToChapters={() => setPreviewResult(null)}
        isAdminPreview
        onCloseAdminPreview={() => setPreviewResult(null)}
      />
    );
  }

  // Protected Login / First-Run Setup Gate
  if (!adminToken) {
    return (
      <div className="mx-auto flex min-h-[calc(100vh-8rem)] max-w-md items-center px-4 py-12">
        <div className="w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg">
          <div className="bg-[#0F294A] px-6 py-6 text-white">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/10">
              {authStatus.configured ? (
                <Lock className="h-5 w-5 text-blue-200" />
              ) : (
                <KeyRound className="h-5 w-5 text-emerald-300" />
              )}
            </div>
            <h1 className="mt-3 text-xl font-bold">
              {authStatus.configured
                ? 'Admin Dashboard Sign In'
                : 'First-Run Admin Password Setup'}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-blue-200">
              {authStatus.configured
                ? 'Enter your administrator password to manage chapters, 1,600+ NCERT questions, and student results.'
                : 'Claim this administrator portal by setting a strong password (min 8 characters). This one-time setup locks automatically once saved.'}
            </p>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-4 p-6">
            {authError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
                {authError}
              </div>
            )}

            <div>
              <label htmlFor="admin-pass" className="block text-xs font-bold text-[#0F294A]">
                {authStatus.configured ? 'Admin Password' : 'Create Admin Password'}
              </label>
              <input
                id="admin-pass"
                type="password"
                required
                minLength={authStatus.configured ? 1 : 8}
                autoComplete={authStatus.configured ? 'current-password' : 'new-password'}
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="Enter password..."
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-[#0F294A] focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            {!authStatus.configured && (
              <div>
                <label
                  htmlFor="admin-pass-confirm"
                  className="block text-xs font-bold text-[#0F294A]"
                >
                  Confirm Admin Password
                </label>
                <input
                  id="admin-pass-confirm"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPasswordInput}
                  onChange={(e) => setConfirmPasswordInput(e.target.value)}
                  placeholder="Re-enter password..."
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-[#0F294A] focus:border-[#0F294A] focus:outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={authLoading || !authStatus.loaded}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F294A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#163A66] disabled:opacity-60"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>
                {authLoading
                  ? 'Verifying...'
                  : authStatus.configured
                    ? 'Unlock Admin Dashboard'
                    : 'Save Password & Unlock'}
              </span>
            </button>

            <p className="text-[11px] leading-relaxed text-slate-500">
              Credentials are verified strictly on the server with cryptographic hashing. You can
              also enforce a fixed passcode via the{' '}
              <code className="rounded bg-slate-100 px-1">ADMIN_PASSCODE</code> server secret.
            </p>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      {/* Admin Top Header */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-6 py-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#1E4E86]">
            Protected Control Center
          </p>
          <h1 className="text-xl font-bold text-[#0F294A] sm:text-2xl">
            BSEB Class 12 Biology — Admin Dashboard
          </h1>
        </div>

        <button
          type="button"
          onClick={() => setAdminToken(null)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <LogOut className="h-4 w-4" />
          <span>Sign Out</span>
        </button>
      </div>

      {/* Sidebar + Workspace Layout */}
      <div className="grid gap-6 lg:grid-cols-12">
        <aside className="lg:col-span-3">
          <nav className="space-y-1 rounded-2xl border border-slate-200 bg-white p-3">
            {[
              { id: 'overview', label: 'Overview & Analytics', icon: BarChart3 },
              { id: 'questions', label: 'Question Bank & PDFs', icon: BookOpen },
              { id: 'results', label: 'Students & Results', icon: Users },
              { id: 'wordpress', label: 'WordPress Embed', icon: Code2 },
            ].map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id as AdminTab)}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                    active
                      ? 'bg-[#0F294A] text-white'
                      : 'text-slate-700 hover:bg-[#EBF4FF] hover:text-[#0F294A]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        <section className="lg:col-span-9">
          {/* TAB 1: OVERVIEW & CHAPTER STATISTICS */}
          {activeTab === 'overview' && stats && (
            <div className="space-y-6">
              {/* KPI Strip */}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <p className="text-xs font-semibold text-slate-500">Total Chapters</p>
                  <p className="tabular-nums mt-2 text-3xl font-extrabold text-[#0F294A]">
                    {stats.totalChapters}
                  </p>
                  <p className="tabular-nums mt-1 text-xs text-slate-500">
                    {stats.totalQuestions.toLocaleString()} Bilingual MCQs
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <p className="text-xs font-semibold text-slate-500">Submitted Attempts</p>
                  <p className="tabular-nums mt-2 text-3xl font-extrabold text-[#0F294A]">
                    {stats.totalAttempts}
                  </p>
                  <p className="tabular-nums mt-1 text-xs text-slate-500">
                    {stats.totalStudents} Unique Students
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <p className="text-xs font-semibold text-slate-500">Overall Pass Rate</p>
                  <p className="tabular-nums mt-2 text-3xl font-extrabold text-[#15803D]">
                    {stats.overallPassRate}%
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Passing Benchmark: 33%</p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <p className="text-xs font-semibold text-slate-500">Average Score</p>
                  <p className="tabular-nums mt-2 text-3xl font-extrabold text-[#1E4E86]">
                    {stats.overallAverageScore}%
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Across All Attempts</p>
                </div>
              </div>

              {/* Highest-Scoring Students Leaderboard */}
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                  <div className="flex items-center gap-2">
                    <Award className="h-5 w-5 text-[#15803D]" />
                    <h2 className="text-base font-bold text-[#0F294A]">
                      Highest-Scoring Students
                    </h2>
                  </div>
                  <span className="text-xs text-slate-500">Top 10 Submitted Attempts</span>
                </div>

                {stats.topScorers.length === 0 ? (
                  <p className="px-5 py-8 text-center text-sm text-slate-500">
                    No student quiz attempts submitted yet. Results will populate here automatically.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="px-4 py-3 font-semibold">#</th>
                          <th className="px-4 py-3 font-semibold">Student</th>
                          <th className="px-4 py-3 font-semibold">Institute</th>
                          <th className="px-4 py-3 font-semibold">Chapter</th>
                          <th className="px-4 py-3 text-right font-semibold">Score</th>
                          <th className="px-4 py-3 text-right font-semibold">%</th>
                          <th className="px-4 py-3 text-right font-semibold">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {stats.topScorers.map((s, idx) => (
                          <tr key={s.attemptId} className="hover:bg-slate-50/70">
                            <td className="tabular-nums px-4 py-3 font-bold text-[#0F294A]">
                              {idx + 1}
                            </td>
                            <td className="px-4 py-3 font-semibold text-[#0F294A]">
                              {s.studentName}
                            </td>
                            <td className="px-4 py-3 text-slate-600">{s.instituteName}</td>
                            <td className="px-4 py-3 text-slate-700">
                              Ch {s.chapterNumber}: {s.chapterTitleEn}
                            </td>
                            <td className="tabular-nums px-4 py-3 text-right font-bold text-[#0F294A]">
                              {s.marksObtained}/{s.totalMarks}
                            </td>
                            <td className="tabular-nums px-4 py-3 text-right font-bold text-[#15803D]">
                              {s.percentage.toFixed(1)}%
                            </td>
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => setPreviewResult(s)}
                                className="inline-flex items-center gap-1 font-semibold text-[#1E4E86] hover:underline"
                              >
                                <Eye className="h-3.5 w-3.5" />
                                Marksheet
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Chapter-Wise Performance Statistics Table */}
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <div className="border-b border-slate-200 px-5 py-4">
                  <h2 className="text-base font-bold text-[#0F294A]">
                    Chapter-Wise Performance Statistics
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Ch.</th>
                        <th className="px-4 py-3 font-semibold">Chapter Title</th>
                        <th className="px-4 py-3 text-right font-semibold">MCQs</th>
                        <th className="px-4 py-3 text-right font-semibold">Attempts</th>
                        <th className="px-4 py-3 text-right font-semibold">Pass Rate</th>
                        <th className="px-4 py-3 text-right font-semibold">Avg %</th>
                        <th className="px-4 py-3 text-right font-semibold">Highest</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {stats.chapterStats.map((row) => (
                        <tr key={row.chapterId} className="hover:bg-slate-50/70">
                          <td className="tabular-nums px-4 py-2.5 font-mono font-bold text-[#1E4E86]">
                            {String(row.chapterNumber).padStart(2, '0')}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-[#0F294A]">{row.titleEn}</div>
                            <div className="font-hindi text-[11px] text-slate-500">
                              {row.titleHi}
                            </div>
                          </td>
                          <td className="tabular-nums px-4 py-2.5 text-right font-semibold text-[#0F294A]">
                            {row.questionCount}
                          </td>
                          <td className="tabular-nums px-4 py-2.5 text-right text-slate-700">
                            {row.attemptCount}
                          </td>
                          <td className="tabular-nums px-4 py-2.5 text-right font-semibold text-[#15803D]">
                            {row.attemptCount > 0 ? `${row.passRate}%` : '—'}
                          </td>
                          <td className="tabular-nums px-4 py-2.5 text-right text-slate-700">
                            {row.attemptCount > 0 ? `${row.avgScore}%` : '—'}
                          </td>
                          <td className="tabular-nums px-4 py-2.5 text-right font-bold text-[#0F294A]">
                            {row.attemptCount > 0 ? `${row.highestScore}` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: QUESTION BANK & NCERT PDF GENERATOR */}
          {activeTab === 'questions' && (
            <Suspense
              fallback={
                <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                  Loading Question Bank...
                </div>
              }
            >
              <AdminQuestionManager
                token={adminToken}
                chapters={chapters}
                onChaptersChanged={() => {
                  onChaptersChanged();
                  void loadDashboardData();
                }}
              />
            </Suspense>
          )}

          {/* TAB 3: REGISTERED STUDENTS, ATTEMPTS & EXPORT */}
          {activeTab === 'results' && (
            <div className="space-y-5">
              {/* Firebase Cloud Firestore Sync Panel */}
              <div className="rounded-xl border border-blue-200 bg-[#EBF4FF]/60 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Cloud className="h-5 w-5 text-[#1E4E86]" />
                    <div>
                      <p className="text-sm font-bold text-[#0F294A]">
                        Firebase Firestore Cloud Sync
                      </p>
                      <p className="text-xs text-slate-600">
                        {firebaseUser
                          ? `Signed in as ${firebaseUser.email} · ${cloudResults.length} cloud result(s) loaded`
                          : 'Connect with Google to back up and view student results in Cloud Firestore.'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!firebaseUser ? (
                      <button
                        type="button"
                        disabled={cloudBusy}
                        onClick={() => void handleConnectFirebase()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163A66] disabled:opacity-60"
                      >
                        <Cloud className="h-4 w-4" />
                        <span>{cloudBusy ? 'Connecting...' : 'Sign in with Google'}</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={cloudBusy}
                          onClick={() => void handleSyncToFirebase()}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
                        >
                          <CloudUpload className="h-4 w-4" />
                          <span>{cloudBusy ? 'Syncing...' : 'Sync Results to Cloud'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowCloudView((v) => !v)}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#0F294A] hover:bg-slate-50"
                        >
                          {showCloudView
                            ? `Show Server Results (${attempts.length})`
                            : `View Cloud Results (${cloudResults.length})`}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDisconnectFirebase()}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                        >
                          Disconnect
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {cloudNotice && (
                  <p className="mt-2.5 text-xs font-medium text-[#0F294A]">{cloudNotice}</p>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <h2 className="text-base font-bold text-[#0F294A]">
                      {showCloudView
                        ? 'Cloud Firestore Student Results'
                        : 'Registered Students & Quiz Results'}
                    </h2>
                    <p className="text-xs text-slate-500">
                      Search, filter by institute or chapter, inspect individual marksheets, and
                      export to CSV or Excel.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleExport('csv')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F294A] hover:bg-slate-50"
                    >
                      <Download className="h-4 w-4" />
                      <span>Export CSV</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExport('xlsx')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534]"
                    >
                      <FileSpreadsheet className="h-4 w-4" />
                      <span>Export Excel (.xlsx)</span>
                    </button>
                  </div>
                </div>

                {exportError && (
                  <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                    {exportError}
                  </div>
                )}

                {/* Filter Controls */}
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="relative lg:col-span-2">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchStudent}
                      onChange={(e) => setSearchStudent(e.target.value)}
                      placeholder="Search student name or Attempt ID..."
                      className="w-full rounded-lg border border-slate-300 py-2 pr-3 pl-9 text-xs text-[#0F294A]"
                    />
                  </div>

                  <select
                    value={filterInstitute}
                    onChange={(e) => setFilterInstitute(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-[#0F294A]"
                  >
                    <option value="ALL">All Institutes</option>
                    {institutes.map((inst) => (
                      <option key={inst} value={inst}>
                        {inst}
                      </option>
                    ))}
                  </select>

                  <select
                    value={filterChapter}
                    onChange={(e) => setFilterChapter(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-[#0F294A]"
                  >
                    <option value="ALL">All Chapters</option>
                    {chapters.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        Ch {ch.chapterNumber}: {ch.titleEn}
                      </option>
                    ))}
                  </select>

                  <div className="flex gap-2">
                    <select
                      value={filterStatus}
                      onChange={(e) => setFilterStatus(e.target.value)}
                      className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs font-medium text-[#0F294A]"
                    >
                      <option value="ALL">Status</option>
                      <option value="PASS">PASS</option>
                      <option value="FAIL">FAIL</option>
                    </select>
                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value)}
                      className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs font-medium text-[#0F294A]"
                    >
                      <option value="recent">Newest</option>
                      <option value="score_desc">Highest</option>
                      <option value="score_asc">Lowest</option>
                      <option value="name_asc">Name A–Z</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Attempts Results Table */}
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                {(showCloudView ? cloudResults : attempts).length === 0 ? (
                  <p className="px-6 py-12 text-center text-sm text-slate-500">
                    {showCloudView
                      ? 'No results synced to Cloud Firestore yet. Click "Sync Results to Cloud" above.'
                      : 'No matching student attempts found.'}
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Student / Attempt ID</th>
                          <th className="px-4 py-3 font-semibold">Institute</th>
                          <th className="px-4 py-3 font-semibold">Chapter</th>
                          <th className="px-4 py-3 text-right font-semibold">Marks</th>
                          <th className="px-4 py-3 text-right font-semibold">Status</th>
                          <th className="px-4 py-3 text-right font-semibold">Time / Date</th>
                          <th className="px-4 py-3 text-right font-semibold">View</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(showCloudView ? cloudResults : attempts).map((a) => (
                          <tr key={a.attemptId} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3">
                              <div className="font-bold text-[#0F294A]">{a.studentName}</div>
                              <div className="font-mono text-[11px] text-slate-500">
                                {a.attemptId}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-slate-700">{a.instituteName}</td>
                            <td className="px-4 py-3 text-slate-700">
                              Ch {a.chapterNumber}: {a.chapterTitleEn}
                            </td>
                            <td className="tabular-nums px-4 py-3 text-right">
                              <div className="font-bold text-[#0F294A]">
                                {a.marksObtained}/{a.totalMarks}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {a.percentage.toFixed(1)}%
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <span
                                className={`font-bold ${
                                  a.status === 'PASS' ? 'text-[#15803D]' : 'text-red-700'
                                }`}
                              >
                                {a.status}
                              </span>
                            </td>
                            <td className="tabular-nums px-4 py-3 text-right text-[11px] text-slate-600">
                              <div>{formatTimeTaken(a.timeTakenSeconds)}</div>
                              <div className="text-slate-400">
                                {formatSubmittedDateTime(a.submittedAt)}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setPreviewResult(a)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-[#0F294A] hover:bg-[#EBF4FF]"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  <span>Result</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={downloadingSheetId === a.attemptId}
                                  onClick={() => void handleDownloadStudentAnswerSheet(a.attemptId)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB] px-2.5 py-1.5 font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-65"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                  <span>
                                    {downloadingSheetId === a.attemptId ? '...' : 'Answer Sheet'}
                                  </span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: WORDPRESS EMBED */}
          {activeTab === 'wordpress' && (
            <Suspense
              fallback={
                <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                  Loading WordPress Embed Guide...
                </div>
              }
            >
              <WordPressEmbedGuide />
            </Suspense>
          )}
        </section>
      </div>
    </div>
  );
}
