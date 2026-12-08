import {
  CheckCircle2,
  Edit3,
  FileUp,
  FolderPlus,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  addQuestionAdmin,
  bulkImportQuestionsAdmin,
  createAdminChapter,
  deleteQuestionAdmin,
  fetchChapterQuestionsAdmin,
  generateMcqsFromPdfAdmin,
  updateQuestionAdmin,
  type QuestionUpsertPayload,
} from '../lib/api';
import type { AdminQuestionRecord, ChapterSummary } from '../types/quiz';

interface AdminQuestionManagerProps {
  token: string;
  chapters: ChapterSummary[];
  onChaptersChanged: () => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];
const PAGE_SIZE = 20;

const EMPTY_FORM: QuestionUpsertPayload = {
  questionHi: '',
  questionEn: '',
  options: [
    { hi: '', en: '' },
    { hi: '', en: '' },
    { hi: '', en: '' },
    { hi: '', en: '' },
  ],
  correctIndex: 0,
  topicTag: '',
};

export function AdminQuestionManager({
  token,
  chapters,
  onChaptersChanged,
}: AdminQuestionManagerProps) {
  const [selectedChapterId, setSelectedChapterId] = useState<string>(chapters[0]?.id || '');
  const [questions, setQuestions] = useState<AdminQuestionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Add/Edit Question Modal State
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<QuestionUpsertPayload>(EMPTY_FORM);
  const [savingQuestion, setSavingQuestion] = useState(false);

  // Bulk Import Modal State
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkReplace, setBulkReplace] = useState(false);
  const [bulkImporting, setBulkImporting] = useState(false);

  // New Chapter Modal State
  const [chapterModalOpen, setChapterModalOpen] = useState(false);
  const [newCh, setNewCh] = useState({
    chapterNumber: chapters.length + 1,
    unitNumber: 'Unit XI',
    unitNameEn: 'Additional Module',
    unitNameHi: 'अतिरिक्त इकाई',
    titleEn: '',
    titleHi: '',
    targetQuestions: 100,
    totalMarks: 100,
    durationMinutes: 90,
    passingPercentage: 33,
  });

  // NCERT PDF Upload & Gemini Generator State
  const [pdfOpen, setPdfOpen] = useState(false);
  const [hindiPdfFile, setHindiPdfFile] = useState<File | null>(null);
  const [englishPdfFile, setEnglishPdfFile] = useState<File | null>(null);
  const [pdfCount, setPdfCount] = useState(25);
  const [pdfReplace, setPdfReplace] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);

  useEffect(() => {
    if (!selectedChapterId && chapters.length > 0) {
      setSelectedChapterId(chapters[0].id);
    }
  }, [chapters, selectedChapterId]);

  const loadQuestions = useCallback(async () => {
    if (!selectedChapterId) return;
    setLoading(true);
    try {
      const list = await fetchChapterQuestionsAdmin(token, selectedChapterId, search);
      setQuestions(list);
      setPage(1);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to load questions.',
      });
    } finally {
      setLoading(false);
    }
  }, [token, selectedChapterId, search]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadQuestions();
    }, 220);
    return () => window.clearTimeout(timer);
  }, [loadQuestions]);

  const activeChapter = chapters.find((c) => c.id === selectedChapterId);
  const totalPages = Math.max(1, Math.ceil(questions.length / PAGE_SIZE));
  const paginatedQuestions = questions.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const openAddModal = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setEditorOpen(true);
  };

  const openEditModal = (q: AdminQuestionRecord) => {
    setEditingId(q.id);
    setForm({
      questionHi: q.questionHi,
      questionEn: q.questionEn,
      options: [
        { hi: q.options[0].hi, en: q.options[0].en },
        { hi: q.options[1].hi, en: q.options[1].en },
        { hi: q.options[2].hi, en: q.options[2].en },
        { hi: q.options[3].hi, en: q.options[3].en },
      ],
      correctIndex: q.correctIndex,
      topicTag: q.topicTag || '',
    });
    setEditorOpen(true);
  };

  const handleSaveQuestion = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedChapterId) return;
    setSavingQuestion(true);
    setFeedback(null);
    try {
      if (editingId) {
        await updateQuestionAdmin(token, editingId, form);
        setFeedback({ type: 'ok', text: 'Question updated successfully.' });
      } else {
        await addQuestionAdmin(token, selectedChapterId, form);
        setFeedback({ type: 'ok', text: 'New bilingual question added to chapter.' });
      }
      setEditorOpen(false);
      await loadQuestions();
      onChaptersChanged();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save question.',
      });
    } finally {
      setSavingQuestion(false);
    }
  };

  const handleDeleteQuestion = async (questionId: string) => {
    setFeedback(null);
    try {
      await deleteQuestionAdmin(token, questionId);
      setFeedback({ type: 'ok', text: 'Question deleted.' });
      await loadQuestions();
      onChaptersChanged();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete question.',
      });
    }
  };

  const handleBulkImport = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedChapterId || !bulkText.trim()) return;
    setBulkImporting(true);
    setFeedback(null);
    try {
      let parsedList: QuestionUpsertPayload[] = [];
      const trimmed = bulkText.trim();

      if (trimmed.startsWith('[')) {
        const raw = JSON.parse(trimmed);
        if (!Array.isArray(raw)) throw new Error('JSON must be an array of question objects.');
        parsedList = raw;
      } else {
        // Pipe-separated lines: questionHi | questionEn | optA_hi/optA_en | optB_hi/optB_en | optC_hi/optC_en | optD_hi/optD_en | correctIndex(0-3)
        const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
        for (const line of lines) {
          const cols = line.split('||').map((c) => c.trim());
          if (cols.length < 7) continue;
          const parsePair = (pair: string) => {
            const parts = pair.split('/');
            return {
              hi: (parts[0] || '').trim(),
              en: (parts.slice(1).join('/') || parts[0] || '').trim(),
            };
          };
          parsedList.push({
            questionHi: cols[0],
            questionEn: cols[1],
            options: [
              parsePair(cols[2]),
              parsePair(cols[3]),
              parsePair(cols[4]),
              parsePair(cols[5]),
            ],
            correctIndex: Number(cols[6]) || 0,
            topicTag: cols[7] || '',
          });
        }
      }

      if (parsedList.length === 0) {
        throw new Error('Could not parse any valid questions from input.');
      }

      const res = await bulkImportQuestionsAdmin(token, selectedChapterId, parsedList, bulkReplace);
      setFeedback({
        type: 'ok',
        text: `Imported ${res.importedCount} bilingual questions into Chapter ${activeChapter?.chapterNumber}.`,
      });
      setBulkOpen(false);
      setBulkText('');
      await loadQuestions();
      onChaptersChanged();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Bulk import failed.',
      });
    } finally {
      setBulkImporting(false);
    }
  };

  const handleGenerateFromPdf = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedChapterId) return;
    if (!hindiPdfFile && !englishPdfFile) {
      setFeedback({
        type: 'err',
        text: 'Please upload at least one NCERT PDF (Hindi Medium or English Medium).',
      });
      return;
    }

    setGeneratingPdf(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      if (hindiPdfFile) fd.append('hindiPdf', hindiPdfFile);
      if (englishPdfFile) fd.append('englishPdf', englishPdfFile);
      fd.append('count', String(pdfCount));
      fd.append('replaceExisting', String(pdfReplace));

      const res = await generateMcqsFromPdfAdmin(token, selectedChapterId, fd);
      setFeedback({
        type: 'ok',
        text: `Generated and saved ${res.generatedCount} NCERT-aligned bilingual MCQs for Chapter ${res.chapter.chapterNumber}.`,
      });
      setPdfOpen(false);
      setHindiPdfFile(null);
      setEnglishPdfFile(null);
      await loadQuestions();
      onChaptersChanged();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'NCERT PDF extraction failed.',
      });
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleCreateChapter = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const created = await createAdminChapter(token, newCh);
      setChapterModalOpen(false);
      setFeedback({
        type: 'ok',
        text: `Chapter ${created.chapterNumber}: ${created.titleEn} created.`,
      });
      onChaptersChanged();
      setSelectedChapterId(created.id);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not create chapter.',
      });
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div className="flex-1 space-y-1.5">
            <label htmlFor="admin-chapter-select" className="block text-xs font-bold uppercase tracking-wider text-slate-500">
              Select Chapter ({chapters.length} Total)
            </label>
            <select
              id="admin-chapter-select"
              value={selectedChapterId}
              onChange={(e) => setSelectedChapterId(e.target.value)}
              className="w-full max-w-xl rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-[#0F294A] focus:border-[#0F294A] focus:outline-none"
            >
              {chapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  Ch {String(ch.chapterNumber).padStart(2, '0')} — {ch.titleEn} ({ch.titleHi}) [
                  {ch.questionCount} Qs]
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163A66]"
            >
              <Plus className="h-4 w-4" />
              <span>Add Question</span>
            </button>
            <button
              type="button"
              onClick={() => setBulkOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F294A] hover:bg-slate-50"
            >
              <Upload className="h-4 w-4" />
              <span>Bulk Import</span>
            </button>
            <button
              type="button"
              onClick={() => setPdfOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534]"
            >
              <Sparkles className="h-4 w-4" />
              <span>Upload NCERT PDFs</span>
            </button>
            <button
              type="button"
              onClick={() => setChapterModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <FolderPlus className="h-4 w-4" />
              <span>New Chapter</span>
            </button>
          </div>
        </div>

        {/* Search & Count */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search questions or options in this chapter..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-[#0F294A] focus:border-[#0F294A] focus:outline-none"
            />
          </div>
          <p className="tabular-nums text-xs font-semibold text-slate-600">
            Showing {questions.length} questions · Page {page} of {totalPages}
          </p>
        </div>

        {feedback && (
          <div
            className={`mt-4 rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
              feedback.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-red-200 bg-red-50 text-red-800'
            }`}
          >
            {feedback.text}
          </div>
        )}
      </div>

      {/* Question List */}
      <div className="space-y-3">
        {loading ? (
          <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white py-12 text-sm text-slate-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading chapter questions...
          </div>
        ) : paginatedQuestions.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white py-12 text-center text-sm text-slate-500">
            No questions match your search in this chapter.
          </div>
        ) : (
          paginatedQuestions.map((q, idx) => {
            const serial = (page - 1) * PAGE_SIZE + idx + 1;
            return (
              <div
                key={q.id}
                className="rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                      <span className="font-mono text-[#1E4E86]">Q{serial}</span>
                      <span>·</span>
                      <span className="font-mono">{q.id}</span>
                      {q.topicTag && (
                        <>
                          <span>·</span>
                          <span>{q.topicTag}</span>
                        </>
                      )}
                    </div>
                    <p className="font-hindi text-base font-bold text-[#0F294A]">{q.questionHi}</p>
                    <p className="text-sm font-medium text-slate-700">{q.questionEn}</p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditModal(q)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-[#0F294A] hover:bg-[#EBF4FF]"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteQuestion(q.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>

                <div className="mt-3.5 grid gap-2 sm:grid-cols-2">
                  {q.options.map((opt, oIdx) => {
                    const isCorrect = oIdx === q.correctIndex;
                    return (
                      <div
                        key={oIdx}
                        className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                          isCorrect
                            ? 'border-[#15803D] bg-emerald-50/80 font-semibold text-emerald-950'
                            : 'border-slate-200 bg-slate-50/60 text-slate-700'
                        }`}
                      >
                        <span className="font-mono font-bold">{OPTION_LETTERS[oIdx]}.</span>
                        <span className="flex-1">
                          <span className="font-hindi">{opt.hi}</span> / {opt.en}
                        </span>
                        {isCorrect && (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Pagination Controls */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-[#0F294A] hover:bg-slate-50 disabled:opacity-45"
          >
            Previous Page
          </button>
          <span className="tabular-nums text-xs font-semibold text-slate-600">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-[#0F294A] hover:bg-slate-50 disabled:opacity-45"
          >
            Next Page
          </button>
        </div>
      )}

      {/* Add / Edit Question Modal */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1D36]/70 p-4">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="sticky top-0 flex items-center justify-between border-b border-slate-200 bg-[#0F294A] px-6 py-4 text-white">
              <h3 className="text-base font-bold">
                {editingId ? 'Edit Bilingual Question' : 'Add New Bilingual Question'}
              </h3>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="rounded p-1 text-blue-200 hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveQuestion} className="space-y-4 p-6">
              <div>
                <label className="block text-xs font-bold text-[#0F294A]">
                  Question (Hindi / प्रश्न) *
                </label>
                <textarea
                  required
                  rows={2}
                  value={form.questionHi}
                  onChange={(e) => setForm({ ...form, questionHi: e.target.value })}
                  className="font-hindi mt-1 w-full rounded-lg border border-slate-300 p-2.5 text-sm text-[#0F294A]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0F294A]">
                  Question (English) *
                </label>
                <textarea
                  required
                  rows={2}
                  value={form.questionEn}
                  onChange={(e) => setForm({ ...form, questionEn: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 p-2.5 text-sm text-[#0F294A]"
                />
              </div>

              <div className="space-y-2.5">
                <p className="text-xs font-bold text-[#0F294A]">
                  Bilingual Options &amp; Correct Answer Selection *
                </p>
                {form.options.map((opt, idx) => (
                  <div
                    key={idx}
                    className={`grid gap-2 rounded-xl border p-3 sm:grid-cols-12 ${
                      form.correctIndex === idx
                        ? 'border-[#15803D] bg-emerald-50/60'
                        : 'border-slate-200 bg-slate-50/50'
                    }`}
                  >
                    <label className="flex items-center gap-2 text-xs font-bold text-[#0F294A] sm:col-span-2">
                      <input
                        type="radio"
                        name="correct-option"
                        checked={form.correctIndex === idx}
                        onChange={() => setForm({ ...form, correctIndex: idx })}
                      />
                      <span>Option {OPTION_LETTERS[idx]}</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={`Option ${OPTION_LETTERS[idx]} (Hindi)`}
                      value={opt.hi}
                      onChange={(e) => {
                        const nextOpts = [...form.options] as QuestionUpsertPayload['options'];
                        nextOpts[idx] = { ...nextOpts[idx], hi: e.target.value };
                        setForm({ ...form, options: nextOpts });
                      }}
                      className="font-hindi rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-5"
                    />
                    <input
                      type="text"
                      required
                      placeholder={`Option ${OPTION_LETTERS[idx]} (English)`}
                      value={opt.en}
                      onChange={(e) => {
                        const nextOpts = [...form.options] as QuestionUpsertPayload['options'];
                        nextOpts[idx] = { ...nextOpts[idx], en: e.target.value };
                        setForm({ ...form, options: nextOpts });
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-5"
                    />
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingQuestion}
                  className="rounded-lg bg-[#0F294A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#163A66] disabled:opacity-60"
                >
                  {savingQuestion ? 'Saving...' : 'Save Question'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Import Modal */}
      {bulkOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1D36]/70 p-4">
          <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-[#0F294A] px-6 py-4 text-white">
              <h3 className="text-base font-bold">Bulk Import Bilingual Questions (JSON or Text)</h3>
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                className="rounded p-1 text-blue-200 hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleBulkImport} className="space-y-4 p-6">
              <p className="text-xs leading-relaxed text-slate-600">
                Paste a JSON array of objects (
                <code className="rounded bg-slate-100 px-1">
                  {`[{"questionHi":"...","questionEn":"...","options":[{"hi":"...","en":"..."},...],"correctIndex":0}]`}
                </code>
                ) OR one question per line separated by <code className="rounded bg-slate-100 px-1">||</code>:
                <br />
                <code className="text-[11px] text-slate-700">
                  प्रश्न हिंदी || English Question || विकल्पA/OptionA || विकल्पB/OptionB || विकल्पC/OptionC || विकल्पD/OptionD || 1
                </code>
              </p>

              <textarea
                required
                rows={8}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder="Paste JSON array or || separated bilingual lines here..."
                className="w-full rounded-lg border border-slate-300 p-3 font-mono text-xs text-[#0F294A]"
              />

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={bulkReplace}
                  onChange={(e) => setBulkReplace(e.target.checked)}
                />
                <span>Replace existing questions in this chapter (unchecked = append)</span>
              </label>

              <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setBulkOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={bulkImporting}
                  className="rounded-lg bg-[#0F294A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#163A66] disabled:opacity-60"
                >
                  {bulkImporting ? 'Importing...' : 'Import Questions'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* NCERT PDF Upload & Gemini Bilingual MCQ Generator Modal */}
      {pdfOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1D36]/70 p-4">
          <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-[#0F294A] px-6 py-4 text-white">
              <div className="flex items-center gap-2">
                <FileUp className="h-5 w-5 text-emerald-300" />
                <h3 className="text-base font-bold">
                  NCERT Textbook PDF Analyzer &amp; Bilingual MCQ Generator
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPdfOpen(false)}
                disabled={generatingPdf}
                className="rounded p-1 text-blue-200 hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleGenerateFromPdf} className="space-y-4 p-6">
              <div className="rounded-lg border border-blue-200 bg-[#EBF4FF]/70 px-4 py-3 text-xs text-[#0F294A]">
                Target Chapter:{' '}
                <strong>
                  Ch {activeChapter?.chapterNumber}: {activeChapter?.titleEn} (
                  {activeChapter?.titleHi})
                </strong>
                <p className="mt-1 text-slate-600">
                  Upload your NCERT Class 12 Biology Hindi Medium and/or English Medium PDF. The
                  server analyzes the uploaded textbook strictly and saves unique bilingual MCQs
                  directly into this chapter&apos;s question bank.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-[#0F294A]">
                    NCERT Hindi Medium PDF
                  </label>
                  <input
                    type="file"
                    accept="application/pdf"
                    onChange={(e) => setHindiPdfFile(e.target.files?.[0] || null)}
                    className="mt-1.5 block w-full text-xs text-slate-600 file:mr-2 file:rounded-lg file:border-0 file:bg-[#EBF4FF] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#0F294A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0F294A]">
                    NCERT English Medium PDF
                  </label>
                  <input
                    type="file"
                    accept="application/pdf"
                    onChange={(e) => setEnglishPdfFile(e.target.files?.[0] || null)}
                    className="mt-1.5 block w-full text-xs text-slate-600 file:mr-2 file:rounded-lg file:border-0 file:bg-[#EBF4FF] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#0F294A]"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-[#0F294A]">
                    Questions to Generate
                  </label>
                  <select
                    value={pdfCount}
                    onChange={(e) => setPdfCount(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-[#0F294A]"
                  >
                    <option value={25}>25 Bilingual MCQs (Fast Batch)</option>
                    <option value={50}>50 Bilingual MCQs (2 Batches)</option>
                    <option value={100}>100 Bilingual MCQs (Full Chapter Set)</option>
                  </select>
                </div>

                <div className="flex items-end pb-1">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={pdfReplace}
                      onChange={(e) => setPdfReplace(e.target.checked)}
                    />
                    <span>Replace existing questions in chapter</span>
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  disabled={generatingPdf}
                  onClick={() => setPdfOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={generatingPdf}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#15803D] px-5 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
                >
                  {generatingPdf && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{generatingPdf ? 'Analyzing PDFs...' : 'Extract & Save MCQs'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* New Chapter Modal (Scalability) */}
      {chapterModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1D36]/70 p-4">
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-[#0F294A] px-6 py-4 text-white">
              <h3 className="text-base font-bold">Add New Chapter</h3>
              <button
                type="button"
                onClick={() => setChapterModalOpen(false)}
                className="rounded p-1 text-blue-200 hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateChapter} className="space-y-3.5 p-6">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#0F294A]">Chapter Number *</label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    required
                    value={newCh.chapterNumber}
                    onChange={(e) => setNewCh({ ...newCh, chapterNumber: Number(e.target.value) })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0F294A]">Unit Label</label>
                  <input
                    type="text"
                    value={newCh.unitNumber}
                    onChange={(e) => setNewCh({ ...newCh, unitNumber: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#0F294A]">
                  Chapter Title (English) *
                </label>
                <input
                  type="text"
                  required
                  value={newCh.titleEn}
                  onChange={(e) => setNewCh({ ...newCh, titleEn: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#0F294A]">
                  Chapter Title (Hindi) *
                </label>
                <input
                  type="text"
                  required
                  value={newCh.titleHi}
                  onChange={(e) => setNewCh({ ...newCh, titleHi: e.target.value })}
                  className="font-hindi mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setChapterModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#0F294A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#163A66]"
                >
                  Create Chapter
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
