import { AlertCircle, ArrowRight, Building2, GraduationCap, User, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { ChapterSummary, StudentRegistrationData } from '../types/quiz';

interface RegistrationModalProps {
  chapter: ChapterSummary;
  initialStudent: StudentRegistrationData;
  submitting: boolean;
  serverError: string | null;
  onClose: () => void;
  onSubmit: (data: StudentRegistrationData) => void;
}

export function RegistrationModal({
  chapter,
  initialStudent,
  submitting,
  serverError,
  onClose,
  onSubmit,
}: RegistrationModalProps) {
  const [studentName, setStudentName] = useState(initialStudent.studentName);
  const [instituteName, setInstituteName] = useState(initialStudent.instituteName);
  const [className, setClassName] = useState(initialStudent.className || 'Class 12');
  const [fieldError, setFieldError] = useState<string | null>(null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanName = studentName.trim();
    const cleanInst = instituteName.trim();
    const cleanClass = className.trim();

    if (cleanName.length < 2) {
      setFieldError('Please enter your full name (कम से कम 2 अक्षर दर्ज करें)।');
      return;
    }
    if (cleanInst.length < 2) {
      setFieldError(
        'Please enter your School or Coaching Institute name (विद्यालय/कोचिंग का नाम आवश्यक है)।'
      );
      return;
    }
    if (!cleanClass) {
      setFieldError('Please select your class.');
      return;
    }

    setFieldError(null);
    onSubmit({
      studentName: cleanName,
      instituteName: cleanInst,
      className: cleanClass,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#0A1D36]/70 p-3 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reg-modal-title"
    >
      <div className="my-auto flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between bg-[#0F294A] px-5 py-4 text-white sm:px-6">
          <div>
            <p className="font-mono text-xs uppercase tracking-wider text-blue-200">
              Chapter {String(chapter.chapterNumber).padStart(2, '0')} · Mandatory Registration
            </p>
            <h2 id="reg-modal-title" className="mt-0.5 text-base font-bold sm:text-lg">
              Student Registration / छात्र पंजीकरण
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-lg p-1.5 text-blue-200 hover:bg-white/10 hover:text-white"
            aria-label="Close registration form"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Selected Chapter Summary Bar */}
        <div className="shrink-0 border-b border-slate-200 bg-[#EBF4FF]/70 px-5 py-3 sm:px-6">
          <p className="font-hindi text-sm font-bold text-[#0F294A]">{chapter.titleHi}</p>
          <p className="text-xs font-medium text-slate-700">{chapter.titleEn}</p>
          <p className="tabular-nums mt-1 text-xs font-semibold text-[#1E4E86]">
            {chapter.questionCount} Questions · {chapter.totalMarks} Marks ·{' '}
            {chapter.durationMinutes} Minutes · Pass {chapter.passingPercentage}%
          </p>
        </div>

        {/* Scrollable Form with Always-Visible Pinned Submit Footer */}
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
            {(fieldError || serverError) && (
              <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{fieldError || serverError}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="student-name"
                className="block text-sm font-semibold text-[#0F294A]"
              >
                Student Full Name / छात्र का पूरा नाम <span className="text-red-600">*</span>
              </label>
              <div className="relative mt-1.5">
                <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="student-name"
                  type="text"
                  required
                  maxLength={100}
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  placeholder="e.g., Rahul Kumar"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-3.5 pl-10 text-sm text-[#0F294A] focus:border-[#0F294A] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="institute-name"
                className="block text-sm font-semibold text-[#0F294A]"
              >
                School / Coaching Institute Name / विद्यालय या कोचिंग का नाम{' '}
                <span className="text-red-600">*</span>
              </label>
              <div className="relative mt-1.5">
                <Building2 className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="institute-name"
                  type="text"
                  required
                  maxLength={140}
                  value={instituteName}
                  onChange={(e) => setInstituteName(e.target.value)}
                  placeholder="e.g., +2 High School, Patna / Bio Classes"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-3.5 pl-10 text-sm text-[#0F294A] focus:border-[#0F294A] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="student-class"
                className="block text-sm font-semibold text-[#0F294A]"
              >
                Class / कक्षा <span className="text-red-600">*</span>
              </label>
              <div className="relative mt-1.5">
                <GraduationCap className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <select
                  id="student-class"
                  required
                  value={className}
                  onChange={(e) => setClassName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-3.5 pl-10 text-sm font-medium text-[#0F294A] focus:border-[#0F294A] focus:outline-none"
                >
                  <option value="Class 12">Class 12 (कक्षा 12 – BSEB)</option>
                </select>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-slate-500">
              All fields are mandatory. Your name and institute will appear on your official
              downloadable marksheet.
            </p>
          </div>

          {/* Pinned Submit Footer - Always Visible */}
          <div className="flex shrink-0 flex-col-reverse gap-2.5 border-t border-slate-200 bg-slate-50 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end sm:px-6">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 sm:w-auto"
            >
              Cancel / रद्द करें
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#15803D] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#166534] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            >
              <span>
                {submitting
                  ? 'Starting Quiz...'
                  : 'Submit & Start Quiz / सबमिट करें और क्विज़ शुरू करें'}
              </span>
              {!submitting && <ArrowRight className="h-4 w-4 shrink-0" />}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
