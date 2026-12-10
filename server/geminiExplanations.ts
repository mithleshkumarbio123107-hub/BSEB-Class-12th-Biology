import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export interface PureAnswerExplainInput {
  questionEn: string;
  questionHi: string;
  correctOptionEn: string;
  correctOptionHi: string;
}

export interface PureAnswerDescription {
  answerDescEn: string;
  answerDescHi: string;
}

const PURE_ANSWER_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    answerDescEn: {
      type: Type.STRING,
      description:
        'ONLY the direct, pure NCERT Class 12 Biology answer explanation in English (1-2 crisp sentences). No filler phrases, no option letters, no chapter titles.',
    },
    answerDescHi: {
      type: Type.STRING,
      description:
        'ONLY the direct, pure NCERT Class 12 Biology answer explanation in Hindi Devanagari (1-2 crisp sentences). No filler phrases, no option letters, no chapter titles.',
    },
  },
  required: ['answerDescEn', 'answerDescHi'],
};

/**
 * Generates ONLY the direct, pure NCERT Class 12 Biology answer description for a single question
 * when a student clicks the Blue (correct) option on the Answer Sheet.
 */
export async function generatePureAnswerDescription(
  input: PureAnswerExplainInput
): Promise<PureAnswerDescription> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      timeout: 15000,
    },
  });

  const prompt = `Question (EN): ${input.questionEn}
Question (HI): ${input.questionHi}
Correct Answer: ${input.correctOptionEn} (${input.correctOptionHi})

Write ONLY the direct scientific answer description in 1-2 short, clear sentences in both English (answerDescEn) and Hindi Devanagari (answerDescHi).
STRICT RULES:
- Give ONLY the direct biological fact/reason that explains the answer.
- Do NOT write "You selected...", "This is incorrect", "The correct option is...", "Option A/B/C/D", "According to NCERT", chapter names, or "Concept check".
- Keep it clean, direct, and strictly limited to the answer explanation itself.`;

  const attempts: Array<{ model: string; thinkingLevel: ThinkingLevel }> = [
    { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL },
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW },
  ];

  let lastError: unknown = null;
  for (const cfg of attempts) {
    try {
      const response = await ai.models.generateContent({
        model: cfg.model,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: cfg.thinkingLevel },
          responseMimeType: 'application/json',
          responseSchema: PURE_ANSWER_SCHEMA,
        },
      });

      const raw = (response.text ?? '{}').trim();
      const parsed = JSON.parse(raw) as Partial<PureAnswerDescription>;
      const answerDescEn = String(parsed.answerDescEn ?? '').trim();
      const answerDescHi = String(parsed.answerDescHi ?? '').trim();

      if (answerDescEn || answerDescHi) {
        return {
          answerDescEn: answerDescEn || answerDescHi,
          answerDescHi: answerDescHi || answerDescEn,
        };
      }
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Could not generate answer description.');
}
