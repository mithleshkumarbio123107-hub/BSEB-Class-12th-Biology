import { Check, Code2, Copy, Globe, Layers, Smartphone } from 'lucide-react';
import { useState } from 'react';

export function WordPressEmbedGuide() {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const origin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://your-quiz-domain.com';

  const iframeSnippet = `<!-- BSEB Class 12 Biology Online Test Series Embed (with Smart Page Loading Screen) -->
<div id="bseb-quiz-wrap" style="position:relative;width:100%;max-width:1280px;margin:0 auto;min-height:420px;border-radius:12px;overflow:hidden;background:#F6F9FC;">
  <div id="bseb-quiz-loader" style="display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:420px;padding:32px;text-align:center;font-family:system-ui,-apple-system,sans-serif;color:#0F294A;">
    <div style="width:42px;height:42px;border:4px solid #CBD5E1;border-top-color:#0F294A;border-radius:50%;animation:bsebSpin 0.8s linear infinite;"></div>
    <p style="margin:16px 0 4px;font-size:18px;font-weight:700;">Page Loading...</p>
    <p style="margin:0;font-size:14px;color:#475569;">पेज लोड हो रहा है, कृपया प्रतीक्षा करें...</p>
    <p style="margin:12px 0 0;font-size:11px;font-weight:700;letter-spacing:0.06em;color:#15803D;">STUDENT COACHING INSTITUTE, GYANIMORE</p>
  </div>
  <iframe
    id="bseb-biology-quiz-frame"
    title="BSEB Class 12 Biology Online Test Series"
    style="display:none;width:100%;min-height:920px;border:0;border-radius:12px;background:#F6F9FC;"
    allow="clipboard-write"
  ></iframe>
</div>
<style>@keyframes bsebSpin{to{transform:rotate(360deg)}}</style>
<script>
  (function () {
    var origin = '${origin}';
    var frame = document.getElementById('bseb-biology-quiz-frame');
    var loader = document.getElementById('bseb-quiz-loader');
    function wakeAndLoad() {
      fetch(origin + '/api/health', { cache: 'no-store' })
        .then(function (r) { if (!r.ok) throw new Error('starting'); return r.json(); })
        .then(function () {
          frame.src = origin;
          frame.onload = function () {
            if (loader) loader.style.display = 'none';
            frame.style.display = 'block';
          };
        })
        .catch(function () { setTimeout(wakeAndLoad, 2500); });
    }
    wakeAndLoad();
    window.addEventListener('message', function (event) {
      if (event.origin !== origin) return;
      if (event.data && event.data.type === 'bseb-quiz-resize' && event.data.height) {
        frame.style.height = Math.max(880, Number(event.data.height) + 24) + 'px';
      }
    });
  })();
</script>`;

  const shortIframeSnippet = `<iframe src="${origin}" title="BSEB Class 12 Biology Quiz" width="100%" height="960" style="border:0;" loading="lazy"></iframe>`;

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setCopiedId(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
        <div className="flex items-start gap-3 border-b border-slate-200 pb-5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#EBF4FF] text-[#0F294A]">
            <Code2 className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#0F294A] sm:text-2xl">
              WordPress Integration &amp; Publishing Guide
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Embed the full bilingual BSEB Class 12 Biology Quiz Platform directly inside any
              WordPress page or post (Gutenberg, Classic Editor, or Elementor).
            </p>
          </div>
        </div>

        {/* Highlights */}
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <Smartphone className="h-5 w-5 text-[#0F294A]" />
            <h3 className="mt-2 text-sm font-bold text-[#0F294A]">Auto-Height Responsive</h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Built-in postMessage height synchronization adapts smoothly across mobile, tablet, and
              desktop screens inside WordPress.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <Layers className="h-5 w-5 text-[#15803D]" />
            <h3 className="mt-2 text-sm font-bold text-[#0F294A]">Zero Plugin Conflict</h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Isolated iframe architecture avoids CSS/JS conflicts with WordPress themes, caching
              plugins, or page builders.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <Globe className="h-5 w-5 text-[#1E4E86]" />
            <h3 className="mt-2 text-sm font-bold text-[#0F294A]">Persistent Server Database</h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Student registrations, shuffled sequences, answers, and marksheets persist on the
              server across reloads and devices.
            </p>
          </div>
        </div>

        {/* Step-by-Step Embed Code */}
        <div className="mt-8 space-y-6">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#0F294A]">
                Option 1: Responsive Auto-Resizing WordPress Embed (Recommended)
              </h2>
              <button
                type="button"
                onClick={() => void copyText('full', iframeSnippet)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#163A66]"
              >
                {copiedId === 'full' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-300" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Embed Code</span>
                  </>
                )}
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              In WordPress Block Editor (Gutenberg) or Elementor, add a{' '}
              <strong>Custom HTML</strong> block on a Full-Width page template and paste this code:
            </p>
            <pre className="mt-3 overflow-x-auto rounded-xl border border-slate-800 bg-[#0A1D36] p-4 font-mono text-xs leading-relaxed text-blue-100">
              <code>{iframeSnippet}</code>
            </pre>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#0F294A]">
                Option 2: Simple Iframe (No Script Required)
              </h2>
              <button
                type="button"
                onClick={() => void copyText('simple', shortIframeSnippet)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0F294A] hover:bg-slate-50"
              >
                {copiedId === 'simple' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#15803D]" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Simple Tag</span>
                  </>
                )}
              </button>
            </div>
            <pre className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-xs text-slate-800">
              <code>{shortIframeSnippet}</code>
            </pre>
          </div>

          {/* Step-by-Step Deployment Checklist */}
          <div className="rounded-xl border border-blue-200 bg-[#EBF4FF]/60 p-5">
            <h3 className="text-sm font-bold text-[#0F294A]">
              Quick WordPress Publishing Checklist
            </h3>
            <ol className="mt-2.5 list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-slate-700">
              <li>
                Deploy this application to your hosted URL (Cloud Run / Node.js VPS) with{' '}
                <code className="rounded bg-white px-1.5 py-0.5 font-mono">ADMIN_PASSCODE</code> and{' '}
                <code className="rounded bg-white px-1.5 py-0.5 font-mono">GEMINI_API_KEY</code> set
                as server environment variables.
              </li>
              <li>
                In WordPress Dashboard, go to <strong>Pages → Add New</strong>, title it{' '}
                <em>BSEB Class 12 Biology Online Quiz</em>, and choose a{' '}
                <strong>Full Width / No Sidebar</strong> template.
              </li>
              <li>
                Insert a <strong>Custom HTML</strong> block, paste Option 1 above (updating the URL
                to your live domain if different), and click <strong>Publish</strong>.
              </li>
              <li>
                If hosting on Render Free Tier, add{' '}
                <code className="rounded bg-white px-1.5 py-0.5 font-mono">{origin}/api/health</code>{' '}
                to a free uptime monitor (such as UptimeRobot or cron-job.org every 10 minutes) so
                the server stays awake 24/7 and visitors never see Render&apos;s cold-start screen.
              </li>
              <li>
                Test on both mobile and desktop: registration, question shuffling, timer, and A4 PDF
                marksheet download work directly inside WordPress.
              </li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
