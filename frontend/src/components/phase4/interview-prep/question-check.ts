/**
 * Reads a pasted AI list in the browser (UX §3.3.1). Guidance only: the authoritative import parser is
 * server-side (O-9) and is part of gate G5. Nothing here is saved or sent anywhere.
 */
import type { CategoryKey } from "./content";

export interface ParsedQuestion {
  /** 1-based line in the pasted text. */
  line: number;
  text: string;
  category: CategoryKey | null;
}

export interface ParsedList {
  questions: ParsedQuestion[];
  /** 1-based line numbers that look like an answer, explanation or sample response. */
  answerLines: number[];
  /** Pairs of question numbers (1-based, in pasted order) with the same text. */
  duplicates: [number, number][];
}

export interface QuestionEstimate {
  count: number;
  answerLines: number[];
}

/** "Technical questions:", "## Behavioural" and similar headings are not questions. */
const HEADING = /^(#{1,6}\s+.*|.*:)$/;
/** "Answer: …", "A: …", "Sample answer - …", "Explanation: …" */
const ANSWER = /^(?:[-*•]\s*)?(?:\*\*)?(?:model answer|sample (?:answer|response)|answer|explanation|ans|a)(?:\*\*)?\s*[:\-–]/i;
/** Leading numbering or bullets: "12.", "12)", "Q12:", "- ", "• ". */
const NUMBERING = /^(?:[-*•]\s*)?(?:q(?:uestion)?\s*)?\d{1,3}\s*[.):\-–]\s*|^[-*•]\s+/i;
const CATEGORY_WORDS: [RegExp, CategoryKey][] = [
  [/^technical\b/i, "technical"],
  [/^scenario(?:[- ]based)?\b/i, "scenario"],
  [/^project(?:[- ]related|[- ]based)?\b/i, "project"],
  [/^behaviou?ral\b/i, "behavioural"],
];

function categoryOf(label: string): CategoryKey | null {
  const clean = label.replace(/^#{1,6}\s*/, "").replace(/[*_]/g, "").trim();
  for (const [re, key] of CATEGORY_WORDS) if (re.test(clean)) return key;
  return null;
}

/** "[Technical] What is…", "(Behavioural) Tell me…", "Technical: What is…?" */
const INLINE = /^[[(]\s*([a-z -]+?)\s*[\])]\s*[:\-–]?\s*(.+)$|^([a-z -]+?)\s*[:\-–]\s+(.+\?)$/i;

const normalise = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function parseQuestionList(text: string): ParsedList {
  const questions: ParsedQuestion[] = [];
  const answerLines: number[] = [];
  let section: CategoryKey | null = null;
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim().replace(/^\*\*(.+)\*\*$/, "$1");
    if (!line) return;
    if (ANSWER.test(line)) {
      answerLines.push(i + 1);
      return;
    }
    if (HEADING.test(line)) {
      // A heading names the category of the questions under it (if it is one of the four).
      section = categoryOf(line) ?? section;
      return;
    }
    let body = line.replace(NUMBERING, "").trim();
    let category: CategoryKey | null = section;
    const inline = INLINE.exec(body);
    if (inline) {
      const label = inline[1] ?? inline[3];
      const rest = inline[2] ?? inline[4];
      const c = categoryOf(label);
      if (c) {
        category = c;
        body = rest.trim();
      }
    }
    if (body) questions.push({ line: i + 1, text: body, category });
  });
  const seen = new Map<string, number>();
  const duplicates: [number, number][] = [];
  questions.forEach((q, i) => {
    const key = normalise(q.text);
    const first = seen.get(key);
    if (first !== undefined) duplicates.push([first + 1, i + 1]);
    else seen.set(key, i);
  });
  return { questions, answerLines, duplicates };
}

/** Count only (the earlier "About N questions detected" estimate). */
export function estimateQuestions(text: string): QuestionEstimate {
  const r = parseQuestionList(text);
  return { count: r.questions.length, answerLines: r.answerLines };
}
