// Languages Voice Studio knows about, and the sentences offered for reading aloud when recording a sample.

export const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  ta: "Tamil",
  hi: "Hindi",
  si: "Sinhala",
};

// Sentences to read aloud. If the user reads one, it becomes the transcript automatically.
export const READ_ALOUD: Record<string, string> = {
  en: "The morning was bright and calm. I walked to the market, bought fresh fruit, and talked with a few old friends along the way.",
  ta: "வணக்கம், இது என் குரலின் ஒரு சிறிய மாதிரி. இன்று வானிலை மிகவும் நன்றாக இருக்கிறது.",
  hi: "नमस्ते, यह मेरी आवाज़ का एक छोटा नमूना है। आज मौसम बहुत अच्छा है।",
  si: "ආයුබෝවන්, මෙය මගේ කටහඬේ කුඩා නියැදියකි. අද කාලගුණය ඉතා හොඳයි.",
};

/** Limits the backend enforces; the apps check them first so people get the message sooner. */
export const LIMITS = {
  maxTextChars: 5000,
  maxSampleBytes: 50 * 1024 * 1024,
  minSampleSeconds: 3,
  referenceSecondsUsed: 12,
} as const;
