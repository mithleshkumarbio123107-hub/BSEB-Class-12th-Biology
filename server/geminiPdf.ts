import { GoogleGenAI, Type } from '@google/genai';

export interface GeneratedBilingualMcq {
  questionHi: string;
  questionEn: string;
  options: [
    { hi: string; en: string },
    { hi: string; en: string },
    { hi: string; en: string },
    { hi: string; en: string },
  ];
  correctIndex: 0 | 1 | 2 | 3;
  topicTag?: string;
}

interface GenerateFromPdfOptions {
  hindiPdfBase64?: string;
  englishPdfBase64?: string;
  chapterNumber: number;
  chapterTitleEn: string;
  chapterTitleHi: string;
  count: number;
  existingEnglishQuestions: string[];
}

const MCQ_RESPONSE_SCHEMA = {
  type: Type.ARRAY,
  description: 'Array of unique bilingual NCERT Class 12 Biology MCQs.',
  items: {
    type: Type.OBJECT,
    properties: {
      questionHi: {
        type: Type.STRING,
        description: 'Question strictly in Hindi (Devanagari script) matching NCERT Hindi Medium terminology.',
      },
      questionEn: {
        type: Type.STRING,
        description: 'Exact matching English question matching NCERT English Medium terminology.',
      },
      options: {
        type: Type.ARRAY,
        description: 'Exactly 4 distinct bilingual options.',
        items: {
          type: Type.OBJECT,
          properties: {
            hi: { type: Type.STRING, description: 'Option text in Hindi' },
            en: { type: Type.STRING, description: 'Option text in English' },
          },
          required: ['hi', 'en'],
        },
      },
      correctIndex: {
        type: Type.INTEGER,
        description: '0-based index (0, 1, 2, or 3) of the single correct option.',
      },
      topicTag: {
        type: Type.STRING,
        description: 'Short NCERT subheading or concept covered by this question.',
      },
    },
    required: ['questionHi', 'questionEn', 'options', 'correctIndex'],
  },
};

export async function generateQuestionsFromNcertPdfs(
  opts: GenerateFromPdfOptions
): Promise<GeneratedBilingualMcq[]> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Secrets to enable NCERT PDF MCQ extraction.'
    );
  }

  if (!opts.hindiPdfBase64 && !opts.englishPdfBase64) {
    throw new Error('Please upload at least one NCERT PDF file (Hindi Medium or English Medium).');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const targetCount = Math.max(1, Math.min(100, opts.count));
  const batchSize = 25;
  const collected: GeneratedBilingualMcq[] = [];
  const seenNormalized = new Set(
    opts.existingEnglishQuestions.map((q) => q.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim())
  );

  const totalBatches = Math.ceil(targetCount / batchSize);

  for (let batchIdx = 0; batchIdx < totalBatches; batchIdx++) {
    const remaining = targetCount - collected.length;
    if (remaining <= 0) break;
    const askCount = Math.min(batchSize, remaining);

    const avoidSample = Array.from(seenNormalized).slice(-40);
    const promptText = `
You are an expert BSEB (Bihar School Examination Board) Class 12 Biology examiner.
Analyze the attached NCERT Class 12 Biology PDF document(s) strictly for:
Chapter ${opts.chapterNumber}: ${opts.chapterTitleEn} (${opts.chapterTitleHi}).

Generate EXACTLY ${askCount} unique, non-repetitive, academically accurate Multiple Choice Questions (MCQs) strictly based ONLY on the content, headings, subheadings, tables, examples, and diagram-based concepts in the uploaded NCERT textbook PDF(s).

STRICT RULES:
1. Do NOT include any information outside the uploaded NCERT textbook.
2. Every question MUST be bilingual: both Hindi (Devanagari, using NCERT Hindi terminology) and English (matching NCERT English terminology).
3. Every question MUST have EXACTLY 4 distinct options, each with both Hindi (hi) and English (en) text.
4. Distribute correctIndex evenly across 0, 1, 2, and 3.
5. Batch ${batchIdx + 1} of ${totalBatches}: focus on distinct subtopics, facts, enzymes, diagrams, cycles, and definitions not yet covered.
${
  avoidSample.length > 0
    ? `6. Do NOT repeat or paraphrase any of these already-generated questions:\n${avoidSample
        .map((q, i) => `- ${i + 1}. ${q}`)
        .join('\n')}`
    : ''
}
`.trim();

    const parts: Array<
      | { inlineData: { mimeType: string; data: string } }
      | { text: string }
    > = [];

    if (opts.hindiPdfBase64) {
      parts.push({
        inlineData: {
          mimeType: 'application/pdf',
          data: opts.hindiPdfBase64,
        },
      });
    }
    if (opts.englishPdfBase64) {
      parts.push({
        inlineData: {
          mimeType: 'application/pdf',
          data: opts.englishPdfBase64,
        },
      });
    }
    parts.push({ text: promptText });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [{ role: 'user', parts }],
      config: {
        temperature: 0.25,
        responseMimeType: 'application/json',
        responseSchema: MCQ_RESPONSE_SCHEMA,
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      continue;
    }

    if (!Array.isArray(parsed)) continue;

    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const candidate = item as Partial<GeneratedBilingualMcq>;
      if (
        typeof candidate.questionHi !== 'string' ||
        typeof candidate.questionEn !== 'string' ||
        !Array.isArray(candidate.options) ||
        candidate.options.length !== 4 ||
        typeof candidate.correctIndex !== 'number' ||
        candidate.correctIndex < 0 ||
        candidate.correctIndex > 3
      ) {
        continue;
      }

      const validOpts = candidate.options.every(
        (o) =>
          o &&
          typeof o.hi === 'string' &&
          o.hi.trim().length > 0 &&
          typeof o.en === 'string' &&
          o.en.trim().length > 0
      );
      if (!validOpts) continue;

      const normKey = candidate.questionEn
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
      if (!normKey || seenNormalized.has(normKey)) continue;

      seenNormalized.add(normKey);
      collected.push({
        questionHi: candidate.questionHi.trim(),
        questionEn: candidate.questionEn.trim(),
        options: [
          { hi: candidate.options[0].hi.trim(), en: candidate.options[0].en.trim() },
          { hi: candidate.options[1].hi.trim(), en: candidate.options[1].en.trim() },
          { hi: candidate.options[2].hi.trim(), en: candidate.options[2].en.trim() },
          { hi: candidate.options[3].hi.trim(), en: candidate.options[3].en.trim() },
        ],
        correctIndex: candidate.correctIndex as 0 | 1 | 2 | 3,
        topicTag: typeof candidate.topicTag === 'string' ? candidate.topicTag.trim() : '',
      });

      if (collected.length >= targetCount) break;
    }
  }

  return collected;
}
