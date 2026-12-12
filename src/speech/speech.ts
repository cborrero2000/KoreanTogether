import { Platform } from "react-native";
import * as Speech from "expo-speech";
import { ExpoSpeechRecognitionModule } from "expo-speech-recognition";
import { getItem, setItem, removeItem } from "../storage";

/* ================================================================== */
/*  TEXT TO SPEECH  (Korean)                                          */
/*  Goal: sound as natural as the device allows by choosing the best   */
/*  available "neural / natural" Korean voice instead of the robotic    */
/*  default — and make two dialog speakers sound like different people. */
/* ================================================================== */

export const LANG = "ko-KR";

export type VoiceInfo = {
  id: string; // identifier we pass back to speak()
  name: string; // friendly name shown in the picker
  lang: string;
  natural: boolean; // true for neural / enhanced / online voices
};

let webVoices: SpeechSynthesisVoice[] = [];
let nativeVoices: Speech.Voice[] = [];
let autoVoiceA: string | null = null; // best voice (primary)
let autoVoiceB: string | null = null; // a different voice, for dialog variety
let userVoiceId: string | null = null; // manual override (null = automatic)
let ready = false;

const NEURAL = /natural|neural|enhanced|premium|online/i;
// Known good-sounding Korean voices across platforms (Edge/Chrome/Apple/Android).
const NICE = /google|yuna|sunhi|sun-hi|injoon|in-joon|heami|seoyeon|jimin|nara|hyunsu/i;
// Loose gender heuristic so dialog speakers can differ (Korean names are tricky).
const FEMALE = /yuna|sunhi|sun-hi|heami|seoyeon|nara|aria|female|woman/i;
const MALE = /injoon|in-joon|jimin|hyunsu|male|\bman\b/i;

function isKo(lang: string): boolean {
  return /^ko/i.test(lang || "");
}

/* ---------- web voice handling ---------- */

function scoreWeb(v: SpeechSynthesisVoice): number {
  let s = 0;
  const n = v.name.toLowerCase();
  if (NEURAL.test(n)) s += 200;
  if (/google/.test(n)) s += 90;
  if (v.localService === false) s += 70;
  if (NICE.test(n)) s += 40;
  if (/ko[-_]kr/i.test(v.lang)) s += 15;
  return s;
}

function gender(name: string): "f" | "m" | "?" {
  if (FEMALE.test(name)) return "f";
  if (MALE.test(name)) return "m";
  return "?";
}

function autoPickWeb() {
  const korean = webVoices.filter((v) => isKo(v.lang));
  const pool = (korean.length ? korean : webVoices).slice();
  pool.sort((a, b) => scoreWeb(b) - scoreWeb(a));
  if (pool.length === 0) return;
  autoVoiceA = pool[0].voiceURI;
  // Pick B: prefer a different gender than A for natural-sounding dialogs.
  const gA = gender(pool[0].name);
  const diff = pool.find((v) => v.voiceURI !== autoVoiceA && gender(v.name) !== gA && gender(v.name) !== "?");
  autoVoiceB = (diff || pool[1] || pool[0]).voiceURI;
}

function loadWebVoices(): Promise<void> {
  return new Promise((resolve) => {
    const synth = (globalThis as any).speechSynthesis as SpeechSynthesis | undefined;
    if (!synth) return resolve();
    const grab = () => {
      const v = synth.getVoices();
      if (v.length) {
        webVoices = v;
        autoPickWeb();
        resolve();
      }
    };
    const existing = synth.getVoices();
    if (existing.length) {
      webVoices = existing;
      autoPickWeb();
      return resolve();
    }
    synth.onvoiceschanged = grab;
    setTimeout(grab, 1200); // safety net if the event never fires
  });
}

/* ---------- native voice handling ---------- */

async function loadNativeVoices() {
  try {
    nativeVoices = await Speech.getAvailableVoicesAsync();
  } catch {
    nativeVoices = [];
  }
  const korean = nativeVoices.filter((v) => isKo(v.language || ""));
  const score = (v: Speech.Voice) => {
    let s = 0;
    if (v.quality === Speech.VoiceQuality.Enhanced) s += 100;
    if (NEURAL.test(v.name || "") || NEURAL.test(v.identifier || "")) s += 120;
    // Android Google TTS: "-network" voices are the neural, human-sounding
    // ones; "-local" are the older offline voices. Prefer network.
    if (/network/i.test(v.identifier || "")) s += 150;
    if (/local/i.test(v.identifier || "")) s -= 20;
    if (NICE.test(v.name || "")) s += 30;
    return s;
  };
  const pool = korean.slice().sort((a, b) => score(b) - score(a));
  if (pool.length) {
    autoVoiceA = pool[0].identifier;
    const gA = gender(pool[0].name || pool[0].identifier);
    const diff = pool.find(
      (v) => v.identifier !== autoVoiceA && gender(v.name || v.identifier) !== gA && gender(v.name || v.identifier) !== "?"
    );
    autoVoiceB = (diff || pool[1] || pool[0]).identifier;
  }
}

/* ---------- public init + voice selection ---------- */

export async function initSpeech(): Promise<void> {
  if (ready) return;
  // restore the saved voice choice (web localStorage / phone file)
  userVoiceId = getItem("kt_voice") || null;
  if (Platform.OS === "web") await loadWebVoices();
  else await loadNativeVoices();
  // Ask for mic/speech permission up front so Say It / Talk Back can start
  // recognition immediately the first time the user taps the mic.
  if (Platform.OS !== "web") {
    try {
      await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    } catch {}
  }
  ready = true;
}

/** Korean voices available on this device, for the picker UI. */
export function listVoices(): VoiceInfo[] {
  if (Platform.OS === "web") {
    return webVoices
      .filter((v) => isKo(v.lang))
      .map((v) => ({ id: v.voiceURI, name: v.name, lang: v.lang, natural: NEURAL.test(v.name) || v.localService === false }))
      .sort((a, b) => Number(b.natural) - Number(a.natural) || a.name.localeCompare(b.name));
  }
  return nativeVoices
    .filter((v) => isKo(v.language || ""))
    .map((v) => ({
      id: v.identifier,
      name: v.name || v.identifier,
      lang: v.language || "ko-KR",
      natural:
        v.quality === Speech.VoiceQuality.Enhanced ||
        NEURAL.test(v.name || "") ||
        /network/i.test(v.identifier || ""),
    }))
    .sort((a, b) => Number(b.natural) - Number(a.natural) || a.name.localeCompare(b.name));
}

export function getPreferredVoiceId(): string | null {
  return userVoiceId; // null means "automatic best"
}

export function setPreferredVoiceId(id: string | null) {
  userVoiceId = id;
  if (id) setItem("kt_voice", id);
  else removeItem("kt_voice");
}

/** Whether this device offers at least one genuinely natural Korean voice. */
export function hasNaturalVoice(): boolean {
  return listVoices().some((v) => v.natural);
}

/** True if any Korean voice at all is installed. */
export function hasAnyVoice(): boolean {
  return listVoices().length > 0;
}

function resolveVoiceId(which: "a" | "b" | undefined): string | null {
  if (userVoiceId) {
    // Honor the user's pick for the main speaker; keep variety for "b".
    if (which === "b") return autoVoiceB && autoVoiceB !== userVoiceId ? autoVoiceB : userVoiceId;
    return userVoiceId;
  }
  return which === "b" ? autoVoiceB ?? autoVoiceA : autoVoiceA;
}

/* ---------- speak ---------- */

export type SpeakOpts = {
  rate?: number;
  voice?: "a" | "b"; // "a" = main speaker, "b" = the other person in a dialog
  voiceId?: string; // explicit voice (used by the picker's "Try it")
  onDone?: () => void;
  onStart?: () => void;
};

// When only one Korean voice exists, give speaker "b" a different pitch so the
// two people in a dialog don't sound identical.
function pitchFor(which: "a" | "b" | undefined, sameVoice: boolean): number {
  if (which === "b") return sameVoice ? 0.82 : 0.9;
  return 1.0; // natural pitch for the main voice — no pitch-shifting
}

// Every speak()/stopSpeaking() starts a new "generation". Callbacks from an
// older utterance (one that was interrupted or cancelled) are ignored, so a
// chain like "play next line when this one ends" can't fire twice or run on
// after the user pressed Stop/Play again or left the screen.
let generation = 0;

export function speak(text: string, opts?: SpeakOpts) {
  const gen = ++generation;
  const live = () => gen === generation;
  const guarded: SpeakOpts = {
    ...opts,
    onStart: opts?.onStart && (() => { if (live()) opts.onStart!(); }),
    onDone: opts?.onDone && (() => { if (live()) opts.onDone!(); }),
  };
  if (Platform.OS === "web") speakWeb(text, guarded, live);
  else speakNative(text, guarded, live);
}

function speakWeb(text: string, opts: SpeakOpts | undefined, live: () => boolean) {
  const synth = (globalThis as any).speechSynthesis as SpeechSynthesis | undefined;
  if (!synth) return;

  // Cancel any current utterance first.
  synth.cancel();

  // Chrome bug: cancel() can leave the engine in a paused state where
  // subsequent speak() calls are silently queued but never played.
  // Calling resume() un-pauses the engine before we queue the new utterance.
  if (synth.paused) synth.resume();

  const u = new (globalThis as any).SpeechSynthesisUtterance(text) as SpeechSynthesisUtterance;
  const id = opts?.voiceId ?? resolveVoiceId(opts?.voice);
  const v = id ? webVoices.find((x) => x.voiceURI === id) : null;
  if (v) {
    u.voice = v;
    u.lang = v.lang;
  } else {
    u.lang = LANG;
  }
  u.rate = opts?.rate ?? 0.95;
  u.pitch = pitchFor(opts?.voice, autoVoiceA === autoVoiceB || !!opts?.voiceId);
  if (opts?.onStart) u.onstart = opts.onStart;
  u.onend = () => opts?.onDone?.();
  u.onerror = () => opts?.onDone?.();

  // Small delay so the engine has a tick to settle after cancel/resume.
  // Skip it if something newer was spoken (or Stop pressed) in the meantime.
  setTimeout(() => { if (live()) synth.speak(u); }, 50);
}

function speakNative(text: string, opts: SpeakOpts | undefined, live: () => boolean) {
  // Android's TTS engine is asynchronous — stop() signals it to halt but the
  // engine takes a moment to fully reset. Calling speak() immediately after
  // can fire before the engine is ready, causing silent failures on repeat
  // presses. A short delay lets the engine complete its stop cycle first.
  Speech.stop();
  const id = opts?.voiceId ?? resolveVoiceId(opts?.voice);
  setTimeout(() => {
    if (!live()) return; // superseded by a newer speak() or stopSpeaking()
    Speech.speak(text, {
      language: LANG,
      voice: id ?? undefined,
      rate: opts?.rate ?? 0.95,
      pitch: pitchFor(opts?.voice, autoVoiceA === autoVoiceB || !!opts?.voiceId),
      onStart: opts?.onStart,
      onDone: opts?.onDone,
      onStopped: opts?.onDone,
      onError: opts?.onDone,
    });
  }, 100);
}

export function stopSpeaking() {
  generation++; // cancels any pending start and silences old callbacks
  if (Platform.OS === "web") (globalThis as any).speechSynthesis?.cancel();
  else Speech.stop();
}

/* ================================================================== */
/*  SPEECH TO TEXT                                                      */
/*  Web: browser Web Speech API. Native (iOS/Android): on-device/      */
/*  system speech recognizer via expo-speech-recognition.              */
/* ================================================================== */

export function isRecognitionAvailable(): boolean {
  if (Platform.OS === "web") {
    const w = globalThis as any;
    return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
  }
  try {
    return ExpoSpeechRecognitionModule.isRecognitionAvailable();
  } catch {
    return false;
  }
}

export type RecognitionHandle = { stop: () => void };

export function startRecognition(handlers: {
  onResult: (transcript: string, isFinal: boolean) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
}): RecognitionHandle | null {
  if (!isRecognitionAvailable()) return null;
  // Some recognizers (several Android phones, Safari) stop listening without
  // ever flagging a result as final, which left screens waiting forever. Track
  // the latest transcript and hand it over as final when listening ends.
  let last = "";
  let finalSent = false;
  let stoppedByUser = false;
  const wrapped = {
    onResult: (t: string, isFinal: boolean) => {
      if (finalSent) return;
      last = t;
      if (isFinal) finalSent = true;
      handlers.onResult(t, isFinal);
    },
    onError: handlers.onError,
    onEnd: () => {
      if (!finalSent && !stoppedByUser && last) {
        finalSent = true;
        handlers.onResult(last, true);
      }
      handlers.onEnd?.();
    },
  };
  const h = Platform.OS === "web" ? startRecognitionWeb(wrapped) : startRecognitionNative(wrapped);
  if (!h) return null;
  return {
    stop: () => {
      stoppedByUser = true;
      h.stop();
    },
  };
}

function startRecognitionWeb(handlers: {
  onResult: (transcript: string, isFinal: boolean) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
}): RecognitionHandle | null {
  const w = globalThis as any;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  const rec = new Ctor();
  rec.lang = LANG;
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;

  rec.onresult = (event: any) => {
    let transcript = "";
    let isFinal = false;
    for (let i = event.resultIndex; i < event.results.length; i++) {
      transcript += event.results[i][0].transcript;
      if (event.results[i].isFinal) isFinal = true;
    }
    handlers.onResult(transcript.trim(), isFinal);
  };
  rec.onerror = (e: any) => handlers.onError?.(e?.error || "Recognition error");
  rec.onend = () => handlers.onEnd?.();

  try {
    rec.start();
  } catch {
    return null;
  }
  return { stop: () => rec.stop() };
}

function startRecognitionNative(handlers: {
  onResult: (transcript: string, isFinal: boolean) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
}): RecognitionHandle | null {
  const subs: { remove: () => void }[] = [];
  let ended = false;

  const cleanup = () => {
    subs.forEach((s) => s.remove());
    subs.length = 0;
  };

  subs.push(
    ExpoSpeechRecognitionModule.addListener("result", (event) => {
      const result = event.results?.[0];
      if (!result) return;
      handlers.onResult(result.transcript.trim(), !!event.isFinal);
    })
  );
  subs.push(
    ExpoSpeechRecognitionModule.addListener("error", (event) => {
      handlers.onError?.(event.message || event.error);
    })
  );
  subs.push(
    ExpoSpeechRecognitionModule.addListener("end", () => {
      if (ended) return;
      ended = true;
      cleanup();
      handlers.onEnd?.();
    })
  );

  try {
    ExpoSpeechRecognitionModule.start({
      lang: LANG,
      interimResults: true,
      continuous: false,
    });
  } catch {
    cleanup();
    return null;
  }

  return {
    stop: () => {
      if (!ended) {
        ended = true;
        cleanup();
      }
      try {
        ExpoSpeechRecognitionModule.stop();
      } catch {}
    },
  };
}

/* ================================================================== */
/*  Scoring helpers — compare what they said to the target sentence.    */
/*  Korean has flexible spacing and particles, so we compare on a       */
/*  space-stripped, punctuation-free string using edit distance.        */
/* ================================================================== */

function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[.,!?;:"'’“”\-…~()\[\]]/g, "")
    .replace(/\s+/g, "")
    .trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[b.length];
}

/** 0..1 similarity between the target sentence and what was spoken. */
export function matchScore(target: string, spoken: string): number {
  const t = normalize(target);
  const s = normalize(spoken);
  if (!t) return 0;
  if (!s) return 0;
  const dist = levenshtein(t, s);
  const sim = 1 - dist / Math.max(t.length, s.length);
  return Math.max(0, sim);
}

export function isCloseEnough(target: string, spoken: string, threshold = 0.6): boolean {
  return matchScore(target, spoken) >= threshold;
}

/**
 * For Talk Back: does the spoken reply match any acceptable answer?
 * Accepts an exact-ish match (edit distance) OR a normalized substring hit
 * so short key phrases ("네", "감사합니다") count inside a longer reply.
 */
export function acceptMatch(accept: string[], spoken: string): boolean {
  const s = normalize(spoken);
  if (!s) return false;
  return accept.some((a) => {
    const na = normalize(a);
    if (!na) return false;
    if (s.includes(na) || na.includes(s)) return true;
    return matchScore(a, spoken) >= 0.7;
  });
}
