/**
 * Text preparation for text-to-speech: remove what must not be read aloud, and select the speech language.
 */

export type SpeechLanguage = "cs" | "en";

/** Convert agent text (possibly markdown) to plain text for speech. Returns "" when nothing speakable is left. */
export function toSpeechText(text: string): string {
  const cleaned = text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^\s*[-=_*]{3,}\s*$/gm, " ")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/[*~|]/g, " ")
    .replace(/(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, " ")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return /[\p{L}\p{N}]/u.test(cleaned) ? cleaned : "";
}

const CZECH_DIACRITICS = /[ěščřžýáíéúůďťňó]/i;
const CZECH_WORDS = new Set([
  "je", "se", "na", "to", "ze", "jsem", "jak", "co", "pro", "ale", "tak", "moc", "dobre", "ano", "ne", "jsou", "mam", "bych",
  "nebo", "uz", "si", "ve", "od", "za", "ten", "ta", "bude", "prosim", "dekuji", "jste", "mate", "kde", "kdy", "tam", "tady",
]);
const ENGLISH_WORDS = new Set([
  "the", "is", "are", "i", "you", "will", "that", "for", "and", "to", "of", "it", "this", "with", "have", "can", "what", "sure",
  "check", "your", "my", "in", "was", "not", "there", "here", "please", "yes",
]);

/** Select the speech language of one sentence. */
export function detectLanguage(text: string, fallback: SpeechLanguage): SpeechLanguage {
  if (CZECH_DIACRITICS.test(text)) return "cs";
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  let cs = 0;
  let en = 0;
  for (const word of words) {
    if (CZECH_WORDS.has(word)) cs++;
    if (ENGLISH_WORDS.has(word)) en++;
  }
  if (cs >= 2 && cs > en) return "cs";
  if (en >= 2 && en > cs) return "en";
  return fallback;
}
