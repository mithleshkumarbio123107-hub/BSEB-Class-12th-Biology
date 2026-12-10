import type { AttemptAnswerSheet, AttemptResult } from '../types/quiz';

export function formatTimeTaken(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins} min ${String(secs).padStart(2, '0')} sec`;
}

export function formatSubmittedDateTime(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

function triggerPdfDownload(doc: { output: (type: 'blob') => Blob; save: (name: string) => void }, filename: string): void {
  try {
    const blob = doc.output('blob');
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  } catch {
    doc.save(filename);
  }
}

/**
 * Generates an official A4 PDF marksheet for direct download.
 * Dynamically imports jsPDF on demand to keep initial page load ultra-light.
 */
export async function downloadResultPdf(result: AttemptResult): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 210;
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;

  // Outer institutional frame
  doc.setDrawColor(15, 41, 74); // Navy #0F294A
  doc.setLineWidth(0.7);
  doc.rect(10, 10, 190, 277);
  doc.setDrawColor(191, 219, 254); // Light blue hairline
  doc.setLineWidth(0.3);
  doc.rect(12, 12, 186, 273);

  // Top Navy Banner
  doc.setFillColor(15, 41, 74);
  doc.rect(margin, 15, contentWidth, 34, 'F');

  doc.setTextColor(110, 231, 183);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('STUDENT COACHING INSTITUTE, GYANIMORE', pageWidth / 2, 22.5, { align: 'center' });

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text('BSEB CLASS 12 BIOLOGY ONLINE TEST SERIES', pageWidth / 2, 30, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(219, 234, 254);
  doc.text(
    'Bihar School Examination Board (Class 12)  |  NCERT Bilingual Assessment Portal',
    pageWidth / 2,
    36.5,
    { align: 'center' }
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(255, 255, 255);
  doc.text('STATEMENT OF MARKS / EXAMINATION MARKSHEET', pageWidth / 2, 44, { align: 'center' });

  // Attempt Reference Bar
  doc.setFillColor(235, 244, 255);
  doc.rect(margin, 52, contentWidth, 9.5, 'F');
  doc.setDrawColor(191, 219, 254);
  doc.rect(margin, 52, contentWidth, 9.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 41, 74);
  doc.text(`Attempt ID: ${result.attemptId}`, margin + 4, 58.2);
  doc.text(
    `Submitted: ${formatSubmittedDateTime(result.submittedAt)}`,
    pageWidth - margin - 4,
    58.2,
    { align: 'right' }
  );

  // Section 1: Candidate & Examination Details
  let y = 68;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 41, 74);
  doc.text('CANDIDATE & EXAMINATION DETAILS', margin, y);
  doc.setDrawColor(15, 41, 74);
  doc.setLineWidth(0.4);
  doc.line(margin, y + 2, pageWidth - margin, y + 2);

  y += 9;
  const detailsRows: Array<[string, string]> = [
    ['Student Name', result.studentName],
    ['School / Coaching Institute', result.instituteName],
    ['Class & Subject', `${result.className} — ${result.subjectNameEn} (BSEB / NCERT)`],
    ['Chapter', `Chapter ${result.chapterNumber}: ${result.chapterTitleEn}`],
    ['Maximum Duration', `${result.durationMinutes} Minutes`],
    ['Time Taken', formatTimeTaken(result.timeTakenSeconds)],
  ];

  doc.setFontSize(9.5);
  detailsRows.forEach(([label, value], i) => {
    const rowY = y + i * 8.5;
    if (i % 2 === 0) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, rowY - 5.5, contentWidth, 8.5, 'F');
    }
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(71, 85, 105);
    doc.text(label, margin + 3, rowY);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    const wrapped = doc.splitTextToSize(value, contentWidth - 62);
    doc.text(wrapped[0] || value, margin + 60, rowY);
  });

  // Section 2: Marks Summary Table
  y += detailsRows.length * 8.5 + 10;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 41, 74);
  doc.text('PERFORMANCE & MARKS SUMMARY', margin, y);
  doc.setDrawColor(15, 41, 74);
  doc.line(margin, y + 2, pageWidth - margin, y + 2);

  y += 8;
  // Table header
  doc.setFillColor(15, 41, 74);
  doc.rect(margin, y, contentWidth, 9, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Evaluation Parameter', margin + 4, y + 6);
  doc.text('Scoring Scheme', margin + 96, y + 6);
  doc.text('Result', pageWidth - margin - 4, y + 6, { align: 'right' });

  const metricsRows: Array<[string, string, string]> = [
    ['Total Questions', '1 Mark Each', String(result.totalQuestions)],
    ['Attempted Questions', 'Answered Responses', String(result.attemptedQuestions)],
    ['Correct Answers', '+1 Mark per Correct Answer', String(result.correctAnswers)],
    ['Incorrect Answers', '0 Mark (No Negative Marking)', String(result.incorrectAnswers)],
    ['Unattempted Questions', '0 Mark', String(result.unattemptedQuestions)],
    ['Total Marks Obtained', `Out of ${result.totalMarks} Marks`, `${result.marksObtained} / ${result.totalMarks}`],
    ['Percentage Secured', `Passing Criteria: ${result.passingPercentage}%`, `${result.percentage.toFixed(2)}%`],
  ];

  y += 9;
  doc.setFontSize(9.5);
  metricsRows.forEach(([param, scheme, val], idx) => {
    const rowTop = y + idx * 9;
    const isHighlight = idx >= 5;
    if (isHighlight) {
      doc.setFillColor(235, 244, 255);
      doc.rect(margin, rowTop, contentWidth, 9, 'F');
    } else if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, rowTop, contentWidth, 9, 'F');
    }

    doc.setDrawColor(226, 232, 240);
    doc.line(margin, rowTop + 9, pageWidth - margin, rowTop + 9);

    doc.setFont('helvetica', isHighlight ? 'bold' : 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(param, margin + 4, rowTop + 6);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(scheme, margin + 96, rowTop + 6);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 41, 74);
    doc.text(val, pageWidth - margin - 4, rowTop + 6, { align: 'right' });
  });

  // Final Result Status Banner
  y += metricsRows.length * 9 + 12;
  const isPass = result.status === 'PASS';
  if (isPass) {
    doc.setFillColor(220, 252, 231);
    doc.setDrawColor(21, 128, 61);
  } else {
    doc.setFillColor(254, 226, 226);
    doc.setDrawColor(185, 28, 28);
  }
  doc.setLineWidth(0.6);
  doc.rect(margin, y, contentWidth, 24, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(isPass ? 21 : 185, isPass ? 128 : 28, isPass ? 61 : 28);
  doc.text(`FINAL RESULT STATUS: ${result.status}`, margin + 6, y + 10);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  doc.text(
    isPass
      ? `Congratulations! Secured ${result.percentage.toFixed(2)}% (Minimum required: ${result.passingPercentage}%).`
      : `Secured ${result.percentage.toFixed(2)}%. Minimum ${result.passingPercentage}% is required to pass.`,
    margin + 6,
    y + 18
  );

  // Score highlight box on right side of banner
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 41, 74);
  doc.text(`${result.marksObtained}/${result.totalMarks}`, pageWidth - margin - 6, y + 14.5, {
    align: 'right',
  });

  // Official Institute & Signatory Block
  const sigY = Math.min(y + 32, 232);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.rect(margin, sigY, contentWidth, 23, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 41, 74);
  doc.text('STUDENT COACHING INSTITUTE, GYANIMORE', pageWidth / 2, sigY + 6.5, {
    align: 'center',
  });

  doc.setDrawColor(226, 232, 240);
  doc.line(margin + 6, sigY + 9.5, pageWidth - margin - 6, sigY + 9.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 41, 74);
  doc.text('Mr. Vishwajeet Kumar', margin + contentWidth * 0.25, sigY + 15.5, { align: 'center' });
  doc.text('Mr. Mithlesh Kumar', margin + contentWidth * 0.75, sigY + 15.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Director', margin + contentWidth * 0.25, sigY + 20, { align: 'center' });
  doc.text('Incharge', margin + contentWidth * 0.75, sigY + 20, { align: 'center' });

  // Footer verification block
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.line(margin, 261, pageWidth - margin, 261);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Electronically generated marksheet  |  STUDENT COACHING INSTITUTE, GYANIMORE  |  BSEB Class 12 Biology',
    pageWidth / 2,
    267,
    { align: 'center' }
  );
  doc.text(
    `Attempt Reference: ${result.attemptId}  |  Passing Benchmark: ${result.passingPercentage}%  |  Scoring: +1 Correct, 0 Incorrect`,
    pageWidth / 2,
    272,
    { align: 'center' }
  );

  const safeStudent = result.studentName.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 30) || 'Student';
  triggerPdfDownload(doc, `BSEB_Class12_Biology_Ch${result.chapterNumber}_${safeStudent}.pdf`);
}

function pdfSafeText(text: string): string {
  return String(text || '')
    .replace(/→/g, '->')
    .replace(/←/g, '<-')
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/×/g, 'x')
    .replace(/÷/g, '/')
    .replace(/°/g, ' deg ')
    .replace(/µ/g, 'u')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Generates a clean OMR-style A4 Answer Sheet PDF with ONLY Question Number + A, B, C, D circles:
 * - GREEN  = Correct option selected by student
 * - BLUE   = Correct option (when student picked wrong or skipped)
 * - RED    = Wrong option selected by student
 * Followed by pure answer-only descriptions for wrong/blue questions (no filler text).
 */
export async function downloadAnswerSheetPdf(
  answerSheet: AttemptAnswerSheet,
  options: { wrongOnly?: boolean } = {}
): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const { result } = answerSheet;
  const items = options.wrongOnly
    ? answerSheet.items.filter((i) => i.outcome === 'wrong')
    : answerSheet.items;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const bottomLimit = pageHeight - 18;
  const optionLabels = ['A', 'B', 'C', 'D'];

  const drawPageChrome = (pageNum: number, isFirst: boolean) => {
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.rect(8, 8, pageWidth - 16, pageHeight - 16);

    if (!isFirst) {
      doc.setFillColor(15, 41, 74);
      doc.rect(margin, 11, contentWidth, 8.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.3);
      doc.setTextColor(255, 255, 255);
      doc.text(
        pdfSafeText(
          `STUDENT COACHING INSTITUTE, GYANIMORE  |  Answer Sheet: Ch ${result.chapterNumber} (${result.studentName})`
        ),
        margin + 3,
        16.5
      );
      doc.text(`Page ${pageNum}`, pageWidth - margin - 3, 16.5, { align: 'right' });
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      pdfSafeText(
        `STUDENT COACHING INSTITUTE, GYANIMORE  |  Director: Mr. Vishwajeet Kumar  |  Incharge: Mr. Mithlesh Kumar  |  Ref: ${result.attemptId}`
      ),
      pageWidth / 2,
      pageHeight - 11,
      { align: 'center' }
    );
  };

  let pageNumber = 1;
  drawPageChrome(pageNumber, true);

  // Page 1 Header Banner
  doc.setFillColor(15, 41, 74);
  doc.rect(margin, 12, contentWidth, 28, 'F');

  doc.setTextColor(110, 231, 183);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('STUDENT COACHING INSTITUTE, GYANIMORE', pageWidth / 2, 18.2, { align: 'center' });

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(12.5);
  doc.text(
    options.wrongOnly
      ? 'BSEB CLASS 12 BIOLOGY - WRONG ANSWERS SHEET'
      : 'BSEB CLASS 12 BIOLOGY - STUDENT ANSWER SHEET',
    pageWidth / 2,
    25,
    { align: 'center' }
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(219, 234, 254);
  doc.text(
    pdfSafeText(
      `Director: Mr. Vishwajeet Kumar  |  Incharge: Mr. Mithlesh Kumar  |  Chapter ${result.chapterNumber}: ${result.chapterTitleEn}`
    ),
    pageWidth / 2,
    31.5,
    { align: 'center' }
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(255, 255, 255);
  doc.text(
    pdfSafeText(
      `Student: ${result.studentName}  |  Score: ${result.marksObtained}/${result.totalMarks} (${result.percentage.toFixed(2)}% - ${result.status})  |  Ref: ${result.attemptId}`
    ),
    pageWidth / 2,
    37.2,
    { align: 'center' }
  );

  // Color Legend Bar
  let y = 43.5;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.rect(margin, y, contentWidth, 9, 'FD');

  doc.setFillColor(21, 128, 61);
  doc.circle(margin + 6, y + 4.5, 2.2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 41, 74);
  doc.text('Green = Correct (Selected)', margin + 10, y + 5.5);

  doc.setFillColor(37, 99, 235);
  doc.circle(margin + 64, y + 4.5, 2.2, 'F');
  doc.text('Blue = Correct Answer', margin + 68, y + 5.5);

  doc.setFillColor(220, 38, 38);
  doc.circle(margin + 116, y + 4.5, 2.2, 'F');
  doc.text('Red = Wrong (Selected)', margin + 120, y + 5.5);

  y += 13;

  // 3-Column OMR Grid of Q# + [A] [B] [C] [D]
  const cols = 3;
  const colGap = 4;
  const colWidth = (contentWidth - colGap * (cols - 1)) / cols;
  const rowHeight = 9.5;
  const rowsPerColBlock = Math.ceil(items.length / cols);

  // Render in clean horizontal rows across 3 columns so pagination is super crisp
  let idx = 0;
  while (idx < items.length) {
    if (y + rowHeight > bottomLimit) {
      doc.addPage();
      pageNumber += 1;
      drawPageChrome(pageNumber, false);
      y = 24;
    }

    for (let c = 0; c < cols && idx < items.length; c++) {
      const item = items[idx++];
      const cellX = margin + c * (colWidth + colGap);

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.roundedRect(cellX, y, colWidth, rowHeight - 1.2, 1.5, 1.5, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(15, 41, 74);
      doc.text(`Q${item.position}`, cellX + 3, y + 5.4);

      const startBubbleX = cellX + 18;
      const bubbleGap = 9.5;
      for (let optIdx = 0; optIdx < 4; optIdx++) {
        const cx = startBubbleX + optIdx * bubbleGap;
        const cy = y + 4.2;
        const isCorrect = optIdx === item.correctOptionIndex;
        const isSelected = optIdx === item.selectedOptionIndex;
        const isGreen = isCorrect && isSelected;
        const isBlue = isCorrect && !isSelected;
        const isRed = !isCorrect && isSelected;

        if (isGreen) {
          doc.setFillColor(21, 128, 61);
          doc.setDrawColor(21, 128, 61);
          doc.circle(cx, cy, 3.1, 'FD');
          doc.setTextColor(255, 255, 255);
        } else if (isBlue) {
          doc.setFillColor(37, 99, 235);
          doc.setDrawColor(37, 99, 235);
          doc.circle(cx, cy, 3.1, 'FD');
          doc.setTextColor(255, 255, 255);
        } else if (isRed) {
          doc.setFillColor(220, 38, 38);
          doc.setDrawColor(220, 38, 38);
          doc.circle(cx, cy, 3.1, 'FD');
          doc.setTextColor(255, 255, 255);
        } else {
          doc.setFillColor(255, 255, 255);
          doc.setDrawColor(203, 213, 225);
          doc.circle(cx, cy, 3.1, 'FD');
          doc.setTextColor(100, 116, 139);
        }

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.text(optionLabels[optIdx], cx, cy + 1.1, { align: 'center' });
      }
    }

    y += rowHeight;
  }

  // Pure Answer Key Notes for Blue (Correct Unselected / Wrong) items
  const blueItems = items.filter((i) => i.selectedOptionIndex !== i.correctOptionIndex);
  if (blueItems.length > 0 && rowsPerColBlock > 0) {
    y += 4;
    if (y + 18 > bottomLimit) {
      doc.addPage();
      pageNumber += 1;
      drawPageChrome(pageNumber, false);
      y = 24;
    }

    doc.setFillColor(37, 99, 235);
    doc.rect(margin, y, contentWidth, 7.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(255, 255, 255);
    doc.text('ANSWER KEY (BLUE OPTIONS - PURE ANSWERS)', margin + 3.5, y + 5.2);
    y += 10.5;

    for (const item of blueItems) {
      const correctOptEn = pdfSafeText(item.options[item.correctOptionIndex]?.en || '');
      const pureLine = item.answerDescEn
        ? `Q${item.position} (${item.correctOptionLabel}): ${correctOptEn} - ${pdfSafeText(item.answerDescEn)}`
        : `Q${item.position} (${item.correctOptionLabel}): ${correctOptEn}`;

      const wrapped = doc.splitTextToSize(pureLine, contentWidth - 6);
      const blockH = wrapped.length * 4 + 2.5;

      if (y + blockH > bottomLimit) {
        doc.addPage();
        pageNumber += 1;
        drawPageChrome(pageNumber, false);
        y = 24;
      }

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.1);
      doc.setTextColor(15, 41, 74);
      doc.text(wrapped, margin + 2.5, y);
      y += blockH;
    }
  }

  const safeStudent = result.studentName.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 30) || 'Student';
  const suffix = options.wrongOnly ? 'WrongAnswers' : 'AnswerSheet';
  triggerPdfDownload(
    doc,
    `BSEB_Class12_Biology_Ch${result.chapterNumber}_${suffix}_${safeStudent}.pdf`
  );
}
