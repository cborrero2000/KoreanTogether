import { vocab, speaking } from "./content";
import { coreWords } from "./core";

/**
 * A flat pool of bite-size items that the Recall and Exposure modes draw from.
 * Each item has a STABLE id so spaced-repetition progress survives across
 * sessions. Built from vocabulary (word + its example sentence) and the
 * "Say It" sentences. `emoji` doubles as the picture for the visual sense.
 */
export type ReviewItem = {
  id: string;
  ko: string;
  rom: string;
  en: string;
  emoji?: string;
  kind: "word" | "sentence";
};

const words: ReviewItem[] = vocab.map((v, i) => ({ id: `v${i}`, ko: v.ko, rom: v.rom, en: v.en, emoji: v.emoji, kind: "word" as const }));
const wordSentences: ReviewItem[] = vocab.map((v, i) => ({
  id: `vs${i}`,
  ko: v.sentence.ko,
  rom: v.sentence.rom,
  en: v.sentence.en,
  emoji: v.emoji,
  kind: "sentence" as const,
}));
const sayIt: ReviewItem[] = speaking.map((s, i) => ({ id: `s${i}`, ko: s.ko, rom: s.rom, en: s.en, kind: "sentence" as const }));

// Core Words that aren't already in the vocabulary list, plus homonyms whose
// meaning is genuinely new (e.g. 개 "dog" vs. vocab's 개 counter), each added
// once — so Recall gets no duplicate cards.
const vocabKo = new Set(vocab.map((v) => v.ko));
const NEW_MEANINGS = new Set(["일|one", "이|two", "눈|snow", "개|dog", "배|boat / ship"]);
const CORE_HOMONYMS = new Set(["팔|arm"]); // second meaning of a new word
const coreNew: ReviewItem[] = [];
const seenCore = new Set<string>();
coreWords.forEach((w, i) => {
  const key = `${w.ko}|${w.en}`;
  let take: boolean;
  if (NEW_MEANINGS.has(key)) take = !seenCore.has(key);
  else if (vocabKo.has(w.ko)) take = false;
  else take = !seenCore.has(w.ko) || CORE_HOMONYMS.has(key);
  if (!take) return;
  seenCore.add(w.ko);
  seenCore.add(key);
  coreNew.push(
    { id: `k${i}`, ko: w.ko, rom: w.rom, en: w.en, emoji: w.emoji, kind: "word" },
    { id: `ks${i}`, ko: w.sentence.ko, rom: w.sentence.rom, en: w.sentence.en, emoji: w.emoji, kind: "sentence" },
  );
});

/**
 * Ordered so new cards arrive mixed: a word, then that word in a sentence,
 * with a "Say It" sentence every few words (ids stay stable regardless).
 */
export const reviewItems: ReviewItem[] = [];
for (let i = 0; i < words.length; i++) {
  reviewItems.push(words[i], wordSentences[i]);
  const k = Math.floor(i / 4);
  if (i % 4 === 3 && k < sayIt.length) reviewItems.push(sayIt[k]);
}
for (let k = Math.floor(words.length / 4); k < sayIt.length; k++) reviewItems.push(sayIt[k]);

// Mix the new Core words in: one Core word + its sentence after every two vocab words.
{
  const merged: ReviewItem[] = [];
  let c = 0;
  let vocabWordsSeen = 0;
  for (const item of reviewItems) {
    merged.push(item);
    if (item.id.startsWith("v") && !item.id.startsWith("vs")) vocabWordsSeen++;
    if (item.id.startsWith("vs") && vocabWordsSeen % 2 === 0 && c < coreNew.length) {
      merged.push(coreNew[c], coreNew[c + 1]);
      c += 2;
    }
  }
  while (c < coreNew.length) merged.push(coreNew[c++]);
  reviewItems.splice(0, reviewItems.length, ...merged);
}

export function reviewItemById(id: string): ReviewItem | undefined {
  return reviewItems.find((r) => r.id === id);
}
