import { BSEB_BIOLOGY_12_CHAPTERS, type ChapterMeta, type CompactQuestionTuple } from './chaptersMeta.ts';
import { CH01_QUESTIONS } from './ch01.ts';
import { CH02_QUESTIONS } from './ch02.ts';
import { CH03_QUESTIONS } from './ch03.ts';
import { CH04_QUESTIONS } from './ch04.ts';
import { CH05_QUESTIONS } from './ch05.ts';
import { CH06_QUESTIONS } from './ch06.ts';
import { CH07_QUESTIONS } from './ch07.ts';
import { CH08_QUESTIONS } from './ch08.ts';
import { CH09_QUESTIONS } from './ch09.ts';
import { CH10_QUESTIONS } from './ch10.ts';
import { CH11_QUESTIONS } from './ch11.ts';
import { CH12_QUESTIONS } from './ch12.ts';
import { CH13_QUESTIONS } from './ch13.ts';
import { CH14_QUESTIONS } from './ch14.ts';
import { CH15_QUESTIONS } from './ch15.ts';
import { CH16_QUESTIONS } from './ch16.ts';

export { BSEB_BIOLOGY_12_CHAPTERS };
export type { ChapterMeta, CompactQuestionTuple };

export const CHAPTER_QUESTION_BANK: Record<string, CompactQuestionTuple[]> = {
  'bio12-ch01': CH01_QUESTIONS,
  'bio12-ch02': CH02_QUESTIONS,
  'bio12-ch03': CH03_QUESTIONS,
  'bio12-ch04': CH04_QUESTIONS,
  'bio12-ch05': CH05_QUESTIONS,
  'bio12-ch06': CH06_QUESTIONS,
  'bio12-ch07': CH07_QUESTIONS,
  'bio12-ch08': CH08_QUESTIONS,
  'bio12-ch09': CH09_QUESTIONS,
  'bio12-ch10': CH10_QUESTIONS,
  'bio12-ch11': CH11_QUESTIONS,
  'bio12-ch12': CH12_QUESTIONS,
  'bio12-ch13': CH13_QUESTIONS,
  'bio12-ch14': CH14_QUESTIONS,
  'bio12-ch15': CH15_QUESTIONS,
  'bio12-ch16': CH16_QUESTIONS,
};
