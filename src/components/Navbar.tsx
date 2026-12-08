import { BookOpen, Code2, Menu, ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';

export type ActiveRoute = 'home' | 'exam' | 'result' | 'admin' | 'embed';

interface NavbarProps {
  activeRoute: ActiveRoute;
  onNavigate: (route: ActiveRoute) => void;
  onJumpToChapters: () => void;
  onJumpToRules: () => void;
}

export function Navbar({
  activeRoute,
  onNavigate,
  onJumpToChapters,
  onJumpToRules,
}: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLink = (fn: () => void) => {
    setMobileOpen(false);
    fn();
  };

  return (
    <header className="no-print sticky top-0 z-40 border-b border-slate-200/90 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => handleLink(() => onNavigate('home'))}
          className="flex items-center gap-2.5 text-left focus:outline-none"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0F294A] text-white">
            <BookOpen className="h-5 w-5" />
          </span>
          <span className="whitespace-nowrap text-base font-bold tracking-tight text-[#0F294A] sm:text-lg">
            BSEB Biology 12
          </span>
        </button>

        {/* Zone 2: Clean Desktop Navigation Links */}
        <nav className="hidden items-center gap-7 md:flex" aria-label="Primary Navigation">
          <button
            type="button"
            onClick={onJumpToChapters}
            className={`text-sm font-medium transition-colors ${
              activeRoute === 'home'
                ? 'text-[#0F294A] underline decoration-[#15803D] decoration-2 underline-offset-8'
                : 'text-slate-600 hover:text-[#0F294A]'
            }`}
          >
            Chapters
          </button>
          <button
            type="button"
            onClick={onJumpToRules}
            className="text-sm font-medium text-slate-600 transition-colors hover:text-[#0F294A]"
          >
            Exam Rules
          </button>
          <button
            type="button"
            onClick={() => onNavigate('embed')}
            className={`flex items-center gap-1.5 text-sm font-medium transition-colors ${
              activeRoute === 'embed'
                ? 'text-[#0F294A] underline decoration-[#15803D] decoration-2 underline-offset-8'
                : 'text-slate-600 hover:text-[#0F294A]'
            }`}
          >
            <Code2 className="h-4 w-4" />
            WordPress
          </button>
          <button
            type="button"
            onClick={() => onNavigate('admin')}
            className={`flex items-center gap-1.5 text-sm font-medium transition-colors ${
              activeRoute === 'admin'
                ? 'text-[#0F294A] underline decoration-[#15803D] decoration-2 underline-offset-8'
                : 'text-slate-600 hover:text-[#0F294A]'
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            Admin
          </button>
        </nav>

        {/* Zone 3: Single Primary CTA */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onJumpToChapters}
            className="hidden rounded-lg bg-[#0F294A] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#163A66] sm:inline-flex"
          >
            Start Test
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-[#0F294A] md:hidden"
            aria-label="Toggle Menu"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-3 md:hidden">
          <div className="flex flex-col gap-1">
            <button
              type="button"
              onClick={() => handleLink(onJumpToChapters)}
              className="rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-[#0F294A] hover:bg-[#EBF4FF]"
            >
              Chapters / अध्याय चुनें
            </button>
            <button
              type="button"
              onClick={() => handleLink(onJumpToRules)}
              className="rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 hover:bg-[#EBF4FF]"
            >
              Exam Rules / परीक्षा नियम
            </button>
            <button
              type="button"
              onClick={() => handleLink(() => onNavigate('embed'))}
              className="rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 hover:bg-[#EBF4FF]"
            >
              WordPress Embed Guide
            </button>
            <button
              type="button"
              onClick={() => handleLink(() => onNavigate('admin'))}
              className="rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 hover:bg-[#EBF4FF]"
            >
              Admin Dashboard
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
