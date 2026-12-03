export type LanguageCode = 'en' | 'tr';

export type DictionaryPronunciation = {
  ipa?: string;
  note?: string;
};

export type DictionaryExample = {
  source: string;
  translation: string;
};

export type DictionaryEntry = {
  partOfSpeech?: string;
  meaning?: string;
  translations: string[];
  usageLabel?: string;
  examples?: DictionaryExample[];
  synonyms?: string[];
};

export type RelatedPhrase = {
  phrase: string;
  meaning: string;
};

export type DictionaryResult = {
  query: string;
  sourceLanguage: LanguageCode;
  targetLanguage: LanguageCode;
  normalizedWord?: string;
  pronunciation?: DictionaryPronunciation;
  entries: DictionaryEntry[];
  relatedPhrases?: RelatedPhrase[];
  notes?: string[];
  generatedByAI: boolean;
};

export type ParseOutcome =
  | { ok: true; data: DictionaryResult }
  | { ok: false; error: string };