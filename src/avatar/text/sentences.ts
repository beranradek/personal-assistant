/**
 * Incremental sentence splitter for streamed agent text.
 * The avatar speaks sentence by sentence, so a sentence must be given out as soon as it is complete.
 */

export interface SentenceSplitter {
  /** Add streamed text. Returns the sentences that are complete now. */
  push(delta: string): string[];
  /** Return the remaining text (end of the answer). */
  flush(): string[];
}

/** A shorter fragment is joined with the next sentence ("Ano. Hned to bude."). */
const MIN_SENTENCE_CHARS = 12;
const TERMINATORS = ".!?…:";
const ABBREVIATIONS = new Set([
  "např", "tj", "atd", "apod", "tzv", "mj", "resp", "popř", "cca", "str", "tzn",
  "mr", "mrs", "ms", "dr", "prof", "ing", "mgr", "vs", "etc", "st", "no",
]);
const FENCE = "```";

function isAbbreviationDot(text: string, dotIndex: number): boolean {
  const match = /(\p{L}+)$/u.exec(text.slice(0, dotIndex));
  if (!match) return false;
  const word = match[1]!;
  return word.length === 1 || ABBREVIATIONS.has(word.toLowerCase());
}

/** "12. listopadu": a digit, a dot, and then a lower-case word. */
function isOrdinalDot(text: string, dotIndex: number): boolean {
  if (!/\d/.test(text[dotIndex - 1] ?? "")) return false;
  const rest = text.slice(dotIndex + 1).trimStart();
  return rest.length === 0 || /^\p{Ll}/u.test(rest);
}

/**
 * Find the end (exclusive) of the first complete sentence in `buf`, or -1.
 * `buf` must not start with whitespace.
 */
function findBoundary(buf: string): number {
  let inFence = false;
  for (let i = 0; i < buf.length; i++) {
    if (buf.startsWith(FENCE, i) && (i === 0 || buf[i - 1] === "\n")) {
      if (!inFence) {
        if (i > 0 && buf.slice(0, i).trim().length > 0) return i;
        inFence = true;
        i += FENCE.length - 1;
        continue;
      }
      return i + FENCE.length;
    }
    if (inFence) continue;

    const ch = buf[i]!;
    const next = buf[i + 1];
    let boundary = false;
    if (ch === "\n") {
      boundary = true;
    } else if (TERMINATORS.includes(ch) && next !== undefined && /\s/.test(next)) {
      boundary = !(ch === "." && (isAbbreviationDot(buf, i) || isOrdinalDot(buf, i)));
    }
    if (boundary && buf.slice(0, i + 1).trim().length >= MIN_SENTENCE_CHARS) return i + 1;
  }
  return -1;
}

export function createSentenceSplitter(): SentenceSplitter {
  let buffer = "";

  function drain(): string[] {
    const out: string[] = [];
    for (;;) {
      buffer = buffer.trimStart();
      const end = findBoundary(buffer);
      if (end < 0) break;
      const sentence = buffer.slice(0, end).trim();
      buffer = buffer.slice(end);
      if (sentence) out.push(sentence);
    }
    return out;
  }

  return {
    push(delta: string): string[] {
      buffer += delta;
      return drain();
    },
    flush(): string[] {
      const out = drain();
      const rest = buffer.trim();
      buffer = "";
      if (rest) out.push(rest);
      return out;
    },
  };
}
