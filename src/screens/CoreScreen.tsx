import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Screen, Card, Body, Button, ChoiceButton, H2, Rom } from "../components/UI";
import { ActivityHeader } from "../components/ActivityHeader";
import { DoneCard } from "../components/DoneCard";
import { speak, stopSpeaking } from "../speech/speech";
import { coreLessons, coreWords } from "../data/core";
import type { VocabItem } from "../data/content";
import { getJSON, setJSON } from "../storage";
import { shuffle } from "../util";
import { colors, font, shape, spacing, MIN_TOUCH } from "../theme";

/**
 * Core Words: 40 lessons that follow the "Basic Vocabulary" video series
 * episode by episode (~20 words each). Study a lesson (hear each word and its
 * example sentence), take its listening quiz, and review earlier lessons.
 */

const BEST_KEY = "kt_core_best_v2"; // lesson index -> best quiz %
const PASS_PCT = 80;
const REVIEW_SIZE = 20;

type Best = Record<string, number>;
type View_ =
  | { kind: "list" }
  | { kind: "lesson"; lesson: number }
  | { kind: "quiz"; lesson: number | "review" };

export function CoreScreen({ onBack }: { onBack: () => void }) {
  const [view, setView] = useState<View_>({ kind: "list" });
  const [best, setBest] = useState<Best>(() => getJSON<Best>(BEST_KEY, {}));

  function saveBest(lesson: number, pct: number) {
    const next = { ...best, [lesson]: Math.max(best[lesson] ?? 0, pct) };
    setBest(next);
    setJSON(BEST_KEY, next);
  }

  if (view.kind === "lesson") {
    return (
      <LessonView
        index={view.lesson}
        onBack={() => setView({ kind: "list" })}
        onQuiz={() => setView({ kind: "quiz", lesson: view.lesson })}
      />
    );
  }
  if (view.kind === "quiz") {
    return (
      <Quiz
        lesson={view.lesson}
        best={best}
        onFinish={(pct) => { if (view.lesson !== "review") saveBest(view.lesson, pct); }}
        onBack={() => setView(view.lesson === "review" ? { kind: "list" } : { kind: "lesson", lesson: view.lesson })}
      />
    );
  }
  return (
    <LessonList
      best={best}
      onBack={onBack}
      onOpen={(i) => setView({ kind: "lesson", lesson: i })}
      onReview={() => setView({ kind: "quiz", lesson: "review" })}
    />
  );
}

/* ── Lesson list ─────────────────────────────────────────────────────────── */

function LessonList({
  best, onBack, onOpen, onReview,
}: { best: Best; onBack: () => void; onOpen: (i: number) => void; onReview: () => void }) {
  const passed = coreLessons.filter((_, i) => (best[i] ?? 0) >= PASS_PCT).length;
  const next = coreLessons.findIndex((_, i) => (best[i] ?? 0) < PASS_PCT);
  return (
    <Screen>
      <ActivityHeader title="핵심 단어 Core Words" onBack={onBack} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: spacing.xl }}>
        <Card style={{ marginTop: spacing.md, backgroundColor: colors.secondaryContainer }}>
          <Body style={{ color: colors.onSecondaryContainer, fontWeight: "700" }}>
            {coreWords.length} everyday words from the {coreLessons.length}-episode Basic Vocabulary series, one
            lesson per episode. Learn a lesson, pass its listening quiz ({PASS_PCT}%+), and keep earlier
            lessons fresh with Review.
          </Body>
          <Text style={s.progressLine}>
            ✓ {passed} / {coreLessons.length} lessons passed
          </Text>
        </Card>

        <View style={s.row}>
          {next >= 0 ? (
            <Button
              title={passed === 0 ? "시작 Start lesson 1" : `계속 Lesson ${next + 1}`}
              icon="▶️"
              onPress={() => onOpen(next)}
              style={{ flex: 1, marginRight: passed > 0 ? spacing.xs : 0 }}
            />
          ) : null}
          {passed > 0 ? (
            <Button
              title="복습 Review"
              icon="🔁"
              variant="tonal"
              onPress={onReview}
              style={{ flex: 1, marginLeft: next >= 0 ? spacing.xs : 0 }}
            />
          ) : null}
        </View>

        {coreLessons.map((l, i) => {
          const pct = best[i];
          const done = (pct ?? 0) >= PASS_PCT;
          return (
            <Pressable
              key={l.title}
              onPress={() => onOpen(i)}
              accessibilityRole="button"
              accessibilityLabel={`Lesson ${i + 1}, ${l.title}${pct != null ? `, best ${pct}%` : ""}`}
              style={({ pressed }) => [s.lessonTile, done && s.lessonDone, pressed && { opacity: 0.88 }]}
            >
              <View style={[s.lessonNum, done && { backgroundColor: colors.correct }]}>
                <Text style={[s.lessonNumText, done && { color: colors.onCorrect }]}>{done ? "✓" : i + 1}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.lessonKo}>{l.titleKo} · Episode {i + 1}</Text>
                <Text style={s.lessonEn}>{l.title} · {l.words.length} words</Text>
              </View>
              {pct != null ? <Text style={[s.lessonPct, { color: done ? colors.correct : colors.onSurfaceVariant }]}>{pct}%</Text> : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </Screen>
  );
}

/* ── One lesson: hear every word and its sentence ───────────────────────── */

function LessonView({ index, onBack, onQuiz }: { index: number; onBack: () => void; onQuiz: () => void }) {
  const lesson = coreLessons[index];
  const [playing, setPlaying] = useState<number>(-1); // word index being read
  const [showEn, setShowEn] = useState(true);
  const token = useRef(0);

  useEffect(() => () => { token.current++; stopSpeaking(); }, []);

  function stop() { token.current++; stopSpeaking(); setPlaying(-1); }

  /** Read the lesson aloud: each word, then its example sentence. */
  function playAll() {
    stop();
    const my = token.current;
    const step = (i: number, part: "word" | "sentence") => {
      if (token.current !== my) return;
      if (i >= lesson.words.length) { setPlaying(-1); return; }
      setPlaying(i);
      const w = lesson.words[i];
      speak(part === "word" ? w.ko : w.sentence.ko, {
        onDone: () => {
          if (token.current !== my) return;
          setTimeout(() => (part === "word" ? step(i, "sentence") : step(i + 1, "word")), part === "word" ? 500 : 900);
        },
      });
    };
    step(0, "word");
  }

  return (
    <Screen>
      <ActivityHeader title={`${lesson.titleKo} Lesson ${index + 1}`} onBack={() => { stop(); onBack(); }} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: spacing.xl }}>
        <Body style={{ color: colors.onSurfaceVariant, marginTop: spacing.md }}>
          {lesson.title} — tap a word to hear it, or play the whole lesson.
        </Body>
        <Button
          title={playing >= 0 ? "멈추기 Stop" : "전체 듣기 Play lesson"}
          icon={playing >= 0 ? "⏹️" : "▶️"}
          variant="tonal"
          onPress={playing >= 0 ? stop : playAll}
          style={{ marginTop: spacing.md }}
        />
        <Button
          title={showEn ? "영어 숨기기 Hide English" : "영어 보기 Show English"}
          icon="🌐"
          variant="outlined"
          onPress={() => setShowEn((v) => !v)}
          style={{ marginTop: spacing.sm }}
        />

        {lesson.words.map((w, i) => (
          <WordCard key={`${w.ko}-${i}`} word={w} n={i + 1} active={playing === i} showEn={showEn} onTap={stop} />
        ))}

        <Button title="퀴즈 Take the quiz" icon="✏️" onPress={() => { stop(); onQuiz(); }} style={{ marginTop: spacing.lg }} />
      </ScrollView>
    </Screen>
  );
}

function WordCard({
  word, n, active, showEn, onTap,
}: { word: VocabItem; n: number; active: boolean; showEn: boolean; onTap: () => void }) {
  return (
    <View style={[s.wordCard, active && { borderColor: colors.primary }]}>
      <Pressable
        onPress={() => { onTap(); speak(word.ko); }}
        accessibilityRole="button"
        accessibilityLabel={`${word.ko}, ${word.en}. Tap to hear`}
        style={s.wordHead}
      >
        <Text style={s.wordEmoji}>{word.emoji}</Text>
        <View style={{ flex: 1 }}>
          <Text style={s.wordKo}>{word.ko}</Text>
          <Rom>{word.rom}</Rom>
          {showEn ? <Text style={s.wordEn}>{word.en}</Text> : null}
        </View>
        <Text style={s.speaker}>🔊</Text>
      </Pressable>
      <Pressable
        onPress={() => { onTap(); speak(word.sentence.ko); }}
        accessibilityRole="button"
        accessibilityLabel={`Example: ${word.sentence.ko}. Tap to hear`}
        style={s.sentence}
      >
        <Text style={s.sentenceKo}>{n}. {word.sentence.ko} 🔊</Text>
        <Rom style={{ fontSize: font.labelLarge }}>{word.sentence.rom}</Rom>
        {showEn ? <Text style={s.sentenceEn}>{word.sentence.en}</Text> : null}
      </Pressable>
    </View>
  );
}

/* ── Listening quiz: hear the word, pick its meaning ────────────────────── */

function Quiz({
  lesson, best, onFinish, onBack,
}: { lesson: number | "review"; best: Best; onFinish: (pct: number) => void; onBack: () => void }) {
  const questions = useMemo<VocabItem[]>(() => {
    if (lesson !== "review") return shuffle(coreLessons[lesson].words);
    // Review mixes words from every lesson you've passed (or opened a quiz for).
    const pool = coreLessons.flatMap((l, i) => ((best[i] ?? 0) > 0 ? l.words : []));
    return shuffle(pool.length ? pool : coreLessons[0].words).slice(0, REVIEW_SIZE);
  }, []);
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [done, setDone] = useState(false);
  const reported = useRef(false);

  const q = questions[i];
  const options = useMemo(() => {
    const pool = lesson === "review" ? coreWords : coreLessons[lesson].words.concat(coreWords);
    const wrong: string[] = [];
    for (const w of shuffle(pool)) {
      if (wrong.length >= 3) break;
      if (w.en !== q.en && !wrong.includes(w.en)) wrong.push(w.en);
    }
    return shuffle([q.en, ...wrong]);
  }, [i]);
  const answer = options.indexOf(q.en);

  useEffect(() => {
    const t = setTimeout(() => speak(q.ko), 300);
    return () => { clearTimeout(t); stopSpeaking(); };
  }, [i]);

  useEffect(() => {
    if (done && !reported.current) {
      reported.current = true;
      onFinish(Math.round((score / questions.length) * 100));
    }
  }, [done]);

  function choose(idx: number) {
    if (picked != null) return;
    setPicked(idx);
    if (idx === answer) setScore((n) => n + 1);
  }
  function next() {
    setPicked(null);
    if (i + 1 >= questions.length) setDone(true);
    else setI(i + 1);
  }
  function restart() {
    reported.current = false;
    setI(0); setPicked(null); setScore(0); setDone(false);
  }

  const title = lesson === "review" ? "복습 Review" : `${lesson + 1}. 퀴즈 Quiz`;

  if (done) {
    const pct = Math.round((score / questions.length) * 100);
    return (
      <Screen>
        <ActivityHeader title={title} onBack={onBack} />
        <DoneCard
          score={score}
          total={questions.length}
          onRestart={restart}
          onBack={onBack}
          mode="core"
          modeLabel="핵심 단어 Core Words"
          note={lesson === "review" ? undefined : pct >= PASS_PCT ? "Lesson passed! ✓" : `Score ${PASS_PCT}% or more to pass this lesson.`}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <ActivityHeader title={title} onBack={onBack} step={i + 1} total={questions.length} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: spacing.xl }}>
        <Card style={{ marginTop: spacing.md, alignItems: "center" }}>
          {picked == null ? (
            <>
              <Text style={s.quizEmoji}>🎧</Text>
              <Body style={{ color: colors.onSurfaceVariant, textAlign: "center" }}>
                Listen, then pick what it means.
              </Body>
            </>
          ) : (
            <>
              <Text style={s.quizEmoji}>{q.emoji}</Text>
              <Text style={s.quizKo}>{q.ko}</Text>
              <Rom>{q.rom}</Rom>
            </>
          )}
          <View style={[s.row, { alignSelf: "stretch" }]}>
            <Button title="다시 Again" icon="🔊" variant="tonal" onPress={() => speak(q.ko)} style={{ flex: 1, marginRight: spacing.xs }} />
            <Button title="천천히" icon="🐢" iconSize={font.headlineLarge} variant="tonal" onPress={() => speak(q.ko, { rate: 0.6 })} style={{ flex: 1, marginLeft: spacing.xs }} />
          </View>
        </Card>

        <H2 style={{ marginTop: spacing.lg, marginBottom: spacing.xs }}>무슨 뜻이에요? What does it mean?</H2>
        {options.map((opt, idx) => (
          <ChoiceButton
            key={`${i}-${idx}`}
            label={opt}
            state={picked == null ? "idle" : idx === answer ? "correct" : idx === picked ? "wrong" : "dim"}
            disabled={picked != null}
            onPress={() => choose(idx)}
          />
        ))}

        {picked != null ? (
          <View style={{ marginTop: spacing.md }}>
            <Body style={{ color: picked === answer ? colors.correct : colors.error, fontWeight: "700" }}>
              {picked === answer ? "✓ 맞아요! Correct!" : "아쉬워요 — the highlighted one is right."}
            </Body>
            <Pressable onPress={() => speak(q.sentence.ko)} accessibilityRole="button" accessibilityLabel={`Example: ${q.sentence.ko}`} style={s.quizSentence}>
              <Text style={s.sentenceKo}>{q.sentence.ko} 🔊</Text>
              <Text style={s.sentenceEn}>{q.sentence.en}</Text>
            </Pressable>
            <Button title={i + 1 >= questions.length ? "See results" : "다음 Next"} onPress={next} style={{ marginTop: spacing.md }} />
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", marginTop: spacing.md },
  progressLine: { marginTop: spacing.sm, fontSize: font.titleMedium, fontWeight: "800", color: colors.onSecondaryContainer },

  lessonTile: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderRadius: shape.large,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    padding: spacing.md,
    marginTop: spacing.sm,
    minHeight: MIN_TOUCH + 16,
  },
  lessonDone: { borderColor: colors.correct, backgroundColor: colors.correctBg },
  lessonNum: {
    width: 40,
    height: 40,
    borderRadius: shape.full,
    backgroundColor: colors.primaryContainer,
    alignItems: "center",
    justifyContent: "center",
    marginRight: spacing.md,
  },
  lessonNumText: { fontSize: font.titleMedium, fontWeight: "800", color: colors.onPrimaryContainer },
  lessonKo: { fontSize: font.titleLarge, fontWeight: "800", color: colors.onSurface },
  lessonEn: { fontSize: font.bodyMedium, fontWeight: "600", color: colors.secondary, marginTop: spacing.xxs },
  lessonPct: { fontSize: font.titleMedium, fontWeight: "800", marginLeft: spacing.sm },

  wordCard: {
    backgroundColor: colors.surface,
    borderRadius: shape.large,
    borderWidth: 2,
    borderColor: colors.outlineVariant,
    marginTop: spacing.sm,
    overflow: "hidden",
  },
  wordHead: { flexDirection: "row", alignItems: "center", padding: spacing.md },
  wordEmoji: { fontSize: font.emojiMd, marginRight: spacing.md, width: 56, textAlign: "center" },
  wordKo: { fontSize: font.headlineSmall, fontWeight: "800", color: colors.onSurface },
  wordEn: { fontSize: font.bodyLarge, fontWeight: "700", color: colors.onSurface, marginTop: spacing.xxs },
  speaker: { fontSize: font.headlineSmall, marginLeft: spacing.sm },
  sentence: {
    backgroundColor: colors.surfaceVariant,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  sentenceKo: { fontSize: font.bodyXL, fontWeight: "700", color: colors.onSurface },
  sentenceEn: { fontSize: font.bodyMedium, color: colors.onSurfaceVariant, marginTop: spacing.xxs },

  quizEmoji: { fontSize: font.emojiLg },
  quizKo: { fontSize: font.hangul - 8, fontWeight: "800", color: colors.onSurface },
  quizSentence: {
    marginTop: spacing.sm,
    backgroundColor: colors.surfaceVariant,
    borderRadius: shape.medium,
    padding: spacing.sm,
  },
});
