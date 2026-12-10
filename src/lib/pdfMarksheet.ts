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
  doc.save(`BSEB_Class12_Biology_Ch${result.chapterNumber}_${safeStudent}.pdf`);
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
 * Generates a complete multi-page A4 Answer Sheet PDF with:
 * - Question Number & Question Text
 * - Correct Option
 * - Student's Selected Option (or Not Attempted)
 * - Detailed NCERT Answer Description for every wrongly selected answer
 */
export async function downloadAnswerSheetPdf(answerSheet: AttemptAnswerSheet): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const { result, items } = answerSheet;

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

  const drawPageChrome = (pageNum: number, isFirst: boolean) => {
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.rect(8, 8, pageWidth - 16, pageHeight - 16);

    if (!isFirst) {
      doc.setFillColor(15, 41, 74);
      doc.rect(margin, 11, contentWidth, 9, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(255, 255, 255);
      doc.text(
        pdfSafeText(
          `STUDENT COACHING INSTITUTE, GYANIMORE  |  Answer Sheet: Ch ${result.chapterNumber} (${result.studentName})`
        ),
        margin + 3,
        16.8
      );
      doc.text(`Page ${pageNum}`, pageWidth - margin - 3, 16.8, { align: 'right' });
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

  // Page 1 Official Header Banner
  doc.setFillColor(15, 41, 74);
  doc.rect(margin, 12, contentWidth, 30, 'F');

  doc.setTextColor(110, 231, 183);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('STUDENT COACHING INSTITUTE, GYANIMORE', pageWidth / 2, 18.5, { align: 'center' });

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(12.5);
  doc.text('BSEB CLASS 12 BIOLOGY — STUDENT ANSWER SHEET', pageWidth / 2, 25.5, {
    align: 'center',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(219, 234, 254);
  doc.text(
    'Director: Mr. Vishwajeet Kumar  |  Incharge: Mr. Mithlesh Kumar  |  Question-wise Response & Solution Key',
    pageWidth / 2,
    32,
    { align: 'center' }
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text(
    pdfSafeText(
      `Chapter ${result.chapterNumber}: ${result.chapterTitleEn}  |  Attempt ID: ${result.attemptId}`
    ),
    pageWidth / 2,
    38.5,
    { align: 'center' }
  );

  // Student & Score Summary Box
  let y = 46;
  doc.setFillColor(235, 244, 255);
  doc.setDrawColor(191, 219, 254);
  doc.setLineWidth(0.35);
  doc.rect(margin, y, contentWidth, 18, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 41, 74);
  doc.text(pdfSafeText(`Student: ${result.studentName}`), margin + 3.5, y + 5.8);
  doc.text(pdfSafeText(`Institute: ${result.instituteName}`), margin + 78, y + 5.8);
  doc.text(
    `Score: ${result.marksObtained}/${result.totalMarks} (${result.percentage.toFixed(2)}% - ${result.status})`,
    pageWidth - margin - 3.5,
    y + 5.8,
    { align: 'right' }
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(30, 41, 59);
  doc.text(
    `Total: ${result.totalQuestions}   |   Correct: ${result.correctAnswers}   |   Wrong: ${result.incorrectAnswers}   |   Unattempted: ${result.unattemptedQuestions}`,
    margin + 3.5,
    y + 12.8
  );
  doc.text(
    `Submitted: ${pdfSafeText(formatSubmittedDateTime(result.submittedAt))}`,
    pageWidth - margin - 3.5,
    y + 12.8,
    { align: 'right' }
  );

  y += 23;

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > bottomLimit) {
      doc.addPage();
      pageNumber += 1;
      drawPageChrome(pageNumber, false);
      y = 24;
    }
  };

  for (const item of items) {
    const correctOptText = pdfSafeText(
      `${item.correctOptionLabel}) ${item.options[item.correctOptionIndex]?.en || ''}`
    );
    const selectedOptText =
      item.selectedOptionIndex !== null && item.selectedOptionLabel !== null
        ? pdfSafeText(
            `${item.selectedOptionLabel}) ${item.options[item.selectedOptionIndex]?.en || ''}`
          )
        : 'Not Attempted';

    const qLines = doc.splitTextToSize(
      pdfSafeText(`Q${item.position}. ${item.questionEn}`),
      contentWidth - 32
    );
    const correctLines = doc.splitTextToSize(`Correct Option: ${correctOptText}`, contentWidth - 8);
    const selectedLines = doc.splitTextToSize(
      `Student Selected: ${selectedOptText}`,
      contentWidth - 8
    );
    const descLines =
      item.outcome === 'wrong' && item.descriptionEn
        ? doc.splitTextToSize(
            pdfSafeText(`Answer Description: ${item.descriptionEn}`),
            contentWidth - 10
          )
        : [];

    const lineH = 4.2;
    const descBoxH = descLines.length > 0 ? descLines.length * 4 + 5.5 : 0;
    const cardH =
      4 +
      qLines.length * lineH +
      2 +
      correctLines.length * lineH +
      selectedLines.length * lineH +
      (descBoxH > 0 ? descBoxH + 2.5 : 0) +
      3;

    ensureSpace(cardH + 2.5);

    // Card Background & Border by outcome
    if (item.outcome === 'wrong') {
      doc.setFillColor(255, 250, 250);
      doc.setDrawColor(252, 165, 165);
    } else if (item.outcome === 'correct') {
      doc.setFillColor(247, 254, 249);
      doc.setDrawColor(187, 247, 208);
    } else {
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
    }
    doc.setLineWidth(0.35);
    doc.rect(margin, y, contentWidth, cardH, 'FD');

    // Status Tag (top right)
    const statusLabel =
      item.outcome === 'correct'
        ? 'CORRECT (+1)'
        : item.outcome === 'wrong'
          ? 'WRONG (0)'
          : 'UNATTEMPTED';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    if (item.outcome === 'correct') {
      doc.setTextColor(21, 128, 61);
    } else if (item.outcome === 'wrong') {
      doc.setTextColor(185, 28, 28);
    } else {
      doc.setTextColor(100, 116, 139);
    }
    doc.text(statusLabel, pageWidth - margin - 3.5, y + 5.5, { align: 'right' });

    // Question Number & Text
    let curY = y + 5.5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(15, 41, 74);
    doc.text(qLines, margin + 3.5, curY);
    curY += qLines.length * lineH + 1.5;

    // Correct Option
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.3);
    doc.setTextColor(21, 128, 61);
    doc.text(correctLines, margin + 4, curY);
    curY += correctLines.length * lineH;

    // Student Selected Option
    doc.setFont('helvetica', item.outcome === 'unattempted' ? 'normal' : 'bold');
    doc.setFontSize(8.3);
    if (item.outcome === 'correct') {
      doc.setTextColor(21, 128, 61);
    } else if (item.outcome === 'wrong') {
      doc.setTextColor(185, 28, 28);
    } else {
      doc.setTextColor(100, 116, 139);
    }
    doc.text(selectedLines, margin + 4, curY);
    curY += selectedLines.length * lineH;

    // Wrong Answer Description Box
    if (descLines.length > 0) {
      curY += 1;
      doc.setFillColor(254, 242, 242);
      doc.setDrawColor(248, 113, 113);
      doc.setLineWidth(0.25);
      doc.rect(margin + 3.5, curY - 2.5, contentWidth - 7, descBoxH, 'FD');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.9);
      doc.setTextColor(127, 29, 29);
      doc.text(descLines, margin + 5.5, curY + 1.5);
    }

    y += cardH + 2.5;
  }

  const safeStudent = result.studentName.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 30) || 'Student';
  doc.save(`BSEB_Class12_Biology_Ch${result.chapterNumber}_AnswerSheet_${safeStudent}.pdf`);
}
