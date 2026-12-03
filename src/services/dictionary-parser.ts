import {
  DictionaryEntry,
  DictionaryExample,
  DictionaryResult,
  LanguageCode,
  ParseOutcome,
  RelatedPhrase,
} from '@/types/dictionary';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of value) {
    const str = asNonEmptyString(item);
    if (str && !seen.has(str)) {
      seen.add(str);
      result.push(str);
    }
  }
  return result;
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }
  return trimmed;
}

function parseExamples(rawExamples: unknown): DictionaryExample[] {
  if (!Array.isArray(rawExamples)) {
    return [];
  }
  const examples: DictionaryExample[] = [];

  for (const item of rawExamples) {
    if (!isRecord(item)) {
      continue;
    }
    const source = asNonEmptyString(item.source);
    const translation = asNonEmptyString(item.translation);
    if (source && translation) {
      examples.push({ source, translation });
    }
  }
  return examples;
}

function parseEntry(rawEntry: unknown): DictionaryEntry | null {
  if (!isRecord(rawEntry)) {
    return null;
  }

  const translations = asStringArray(rawEntry.translations);
  if (translations.length === 0) {
    return null;
  }

  const meaning = asNonEmptyString(rawEntry.meaning);
  const partOfSpeech = asNonEmptyString(rawEntry.partOfSpeech);
  const usageLabel = asNonEmptyString(rawEntry.usageLabel);
  const examples = parseExamples(rawEntry.examples);
  const synonyms = asStringArray(rawEntry.synonyms);

  return {
    ...(partOfSpeech ? { partOfSpeech } : {}),
    ...(meaning ? { meaning } : {}),
    translations,
    ...(usageLabel ? { usageLabel } : {}),
    ...(examples.length > 0 ? { examples } : {}),
    ...(synonyms.length > 0 ? { synonyms } : {}),
  };
}

function parseRelatedPhrases(rawPhrases: unknown): RelatedPhrase[] {
  if (!Array.isArray(rawPhrases)) {
    return [];
  }
  const phrases: RelatedPhrase[] = [];

  for (const item of rawPhrases) {
    if (!isRecord(item)) {
      continue;
    }
    const phrase = asNonEmptyString(item.phrase);
    const meaning = asNonEmptyString(item.meaning);
    if (phrase && meaning) {
      phrases.push({ phrase, meaning });
    }
  }
  return phrases;
}

export function parseDictionaryResponse(
  rawText: string,
  fallbackQuery: string,
  fallbackSource: LanguageCode,
  options?: { generatedByAI?: boolean }
): ParseOutcome {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, error: 'Empty response received.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonFences(rawText));
  } catch {
    return { ok: false, error: 'Response was not valid JSON.' };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: 'Response root must be a JSON object.' };
  }

  const sourceLanguage: LanguageCode =
    parsed.sourceLanguage === 'en' || parsed.sourceLanguage === 'tr'
      ? parsed.sourceLanguage
      : fallbackSource;

  const expectedTarget: LanguageCode = sourceLanguage === 'en' ? 'tr' : 'en';
  const targetLanguage: LanguageCode =
    parsed.targetLanguage === 'en' || parsed.targetLanguage === 'tr'
      ? parsed.targetLanguage
      : expectedTarget;

  const query = asNonEmptyString(parsed.query) ?? fallbackQuery.trim();
  if (!query) {
    return { ok: false, error: 'Missing query term.' };
  }

  const rawEntries = Array.isArray(parsed.entries) ? parsed.entries : [];
  const entries: DictionaryEntry[] = [];
  for (const item of rawEntries) {
    const validEntry = parseEntry(item);
    if (validEntry) {
      entries.push(validEntry);
    }
  }

  if (entries.length === 0) {
    return {
      ok: false,
      error: 'No valid dictionary meanings were found in the response.',
    };
  }

  const normalizedWord = asNonEmptyString(parsed.normalizedWord);
  const relatedPhrases = parseRelatedPhrases(parsed.relatedPhrases);
  const notes = asStringArray(parsed.notes);

  let pronunciation: DictionaryResult['pronunciation'];
  if (isRecord(parsed.pronunciation)) {
    const rawIpa = asNonEmptyString(parsed.pronunciation.ipa);
    const ipa = rawIpa ? rawIpa.replace(/^\/+|\/+$/g, '').trim() : undefined;
    const note = asNonEmptyString(parsed.pronunciation.note);
    if (ipa || note) {
      pronunciation = {
        ...(ipa ? { ipa } : {}),
        ...(note ? { note } : {}),
      };
    }
  }

  const generatedByAI =
    options?.generatedByAI ??
    (typeof parsed.generatedByAI === 'boolean' ? parsed.generatedByAI : true);

  return {
    ok: true,
    data: {
      query,
      sourceLanguage,
      targetLanguage,
      ...(normalizedWord ? { normalizedWord } : {}),
      ...(pronunciation ? { pronunciation } : {}),
      entries,
      ...(relatedPhrases.length > 0 ? { relatedPhrases } : {}),
      ...(notes.length > 0 ? { notes } : {}),
      generatedByAI,
    },
  };
}