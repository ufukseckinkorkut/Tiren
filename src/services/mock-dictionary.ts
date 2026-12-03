import { parseDictionaryResponse } from '@/services/dictionary-parser';
import { DictionaryResult, LanguageCode, ParseOutcome } from '@/types/dictionary';

const RAW_MOCK_JSON: Record<string, string> = {
  'en:issue': JSON.stringify({
    query: 'issue',
    sourceLanguage: 'en',
    targetLanguage: 'tr',
    normalizedWord: 'issue',
    entries: [
      {
        partOfSpeech: 'noun',
        usageLabel: 'general',
        meaning: 'An important topic, problem, or matter for discussion',
        translations: ['sorun', 'mesele', 'konu', 'problem'],
        examples: [
          {
            source: 'Battery life is the main issue with this phone.',
            translation: 'Bu telefondaki en büyük sorun pil ömrü.',
          },
        ],
        synonyms: ['matter', 'problem', 'topic'],
      },
      {
        partOfSpeech: 'noun',
        usageLabel: 'publishing',
        meaning: 'A single edition of a magazine, newspaper, or journal',
        translations: ['sayı', 'baskı', 'nüsha'],
        examples: [
          {
            source: 'Did you read the latest issue of the magazine?',
            translation: 'Derginin son sayısını okudun mu?',
          },
        ],
      },
      {
        partOfSpeech: 'verb',
        usageLabel: 'formal',
        meaning: 'To officially supply, publish, or distribute something',
        translations: ['yayınlamak', 'vermek', 'düzenlemek', 'çıkarmak'],
        examples: [
          {
            source: 'The university will issue student ID cards next week.',
            translation: 'Üniversite gelecek hafta öğrenci kimlik kartlarını verecek.',
          },
        ],
      },
    ],
    relatedPhrases: [
      {
        phrase: 'take issue with',
        meaning: 'katılmamak, itiraz etmek',
      },
      {
        phrase: 'at issue',
        meaning: 'tartışma konusu olan, söz konusu',
      },
    ],
    generatedByAI: false,
  }),

  'en:run': JSON.stringify({
    query: 'run',
    sourceLanguage: 'en',
    targetLanguage: 'tr',
    normalizedWord: 'run',
    entries: [
      {
        partOfSpeech: 'verb',
        usageLabel: 'physical',
        meaning: 'To move quickly on foot',
        translations: ['koşmak'],
        examples: [
          {
            source: 'She runs in the park every morning.',
            translation: 'Her sabah parkta koşar.',
          },
        ],
      },
      {
        partOfSpeech: 'verb',
        usageLabel: 'business',
        meaning: 'To manage, operate, or be in charge of something',
        translations: ['yönetmek', 'işletmek', 'yürütmek'],
        examples: [
          {
            source: 'They run a small bakery in Ankara.',
            translation: 'Ankara’da küçük bir fırın işletiyorlar.',
          },
        ],
      },
      {
        partOfSpeech: 'verb',
        usageLabel: 'technology',
        meaning: 'To execute a program or keep a machine operating',
        translations: ['çalıştırmak', 'çalışmak'],
        examples: [
          {
            source: 'The app runs smoothly on iPhone.',
            translation: 'Uygulama iPhone’da sorunsuz çalışıyor.',
          },
        ],
      },
    ],
    relatedPhrases: [
      {
        phrase: 'run out of',
        meaning: 'tükenmek, bitmek',
      },
      {
        phrase: 'in the long run',
        meaning: 'uzun vadede',
      },
    ],
    generatedByAI: false,
  }),

  'tr:açık': JSON.stringify({
    query: 'açık',
    sourceLanguage: 'tr',
    targetLanguage: 'en',
    normalizedWord: 'açık',
    entries: [
      {
        partOfSpeech: 'adjective',
        usageLabel: 'general',
        meaning: 'Not closed, covered, or locked',
        translations: ['open', 'unlocked'],
        examples: [
          {
            source: 'Pencereyi açık bırakmışsın.',
            translation: 'You left the window open.',
          },
        ],
      },
      {
        partOfSpeech: 'adjective',
        usageLabel: 'communication',
        meaning: 'Easy to understand; direct and clear',
        translations: ['clear', 'obvious', 'explicit'],
        examples: [
          {
            source: 'Kurallar herkes için gayet açık.',
            translation: 'The rules are quite clear for everyone.',
          },
        ],
      },
      {
        partOfSpeech: 'adjective',
        usageLabel: 'color',
        meaning: 'Pale or light in shade',
        translations: ['light', 'pale'],
        examples: [
          {
            source: 'Açık mavi bir gömlek giydi.',
            translation: 'He wore a light blue shirt.',
          },
        ],
      },
    ],
    relatedPhrases: [
      {
        phrase: 'açık konuşmak',
        meaning: 'to speak openly / frankly',
      },
      {
        phrase: 'açık vermek',
        meaning: 'to run a deficit / show a vulnerability',
      },
    ],
    generatedByAI: false,
  }),
};

export const SAMPLE_WORDS: Record<LanguageCode, string[]> = {
  en: ['issue', 'run'],
  tr: ['açık'],
};

export function lookupMockDictionary(
  rawQuery: string,
  sourceLang: LanguageCode
): ParseOutcome {
  const cleaned = rawQuery.trim();
  if (!cleaned) {
    return { ok: false, error: 'Please enter a word to search.' };
  }

  const normalized = cleaned.toLocaleLowerCase(sourceLang === 'tr' ? 'tr-TR' : 'en-US');
  const key = `${sourceLang}:${normalized}`;
  const targetLang: LanguageCode = sourceLang === 'en' ? 'tr' : 'en';

  const rawJson =
    RAW_MOCK_JSON[key] ??
    JSON.stringify({
      query: cleaned,
      sourceLanguage: sourceLang,
      targetLanguage: targetLang,
      normalizedWord: normalized,
      entries: [
        {
          partOfSpeech: 'noun / verb',
          usageLabel: 'local mock',
          meaning:
            sourceLang === 'en'
              ? `Sample placeholder entry for "${cleaned}". Live AI meanings will appear here in Milestone 3.`
              : `"${cleaned}" için örnek yer tutucu kayıt. Canlı yapay zekâ anlamları 3. aşamada eklenecek.`,
          translations:
            sourceLang === 'en'
              ? [`${normalized} (örnek çeviri 1)`, `${normalized} (örnek çeviri 2)`]
              : [`${normalized} (sample translation 1)`, `${normalized} (sample translation 2)`],
          examples: [
            {
              source:
                sourceLang === 'en'
                  ? `This is a sample sentence using "${cleaned}".`
                  : `Bu, "${cleaned}" kelimesini kullanan örnek bir cümledir.`,
              translation:
                sourceLang === 'en'
                  ? `Bu, "${cleaned}" kelimesini kullanan örnek bir cümledir.`
                  : `This is a sample sentence using "${cleaned}".`,
            },
          ],
        },
      ],
      notes: [
        'Milestone 2 contract preview: validated via parseDictionaryResponse(). Try "issue", "run", or "açık".',
      ],
      generatedByAI: false,
    });

  return parseDictionaryResponse(rawJson, cleaned, sourceLang, {
    generatedByAI: false,
  });
}

export function runParserSelfCheck(): boolean {
  const validCase = lookupMockDictionary('issue', 'en');
  const malformedCase = parseDictionaryResponse('{ invalid json', 'test', 'en');
  const emptyEntriesCase = parseDictionaryResponse(
    JSON.stringify({ query: 'test', sourceLanguage: 'en', targetLanguage: 'tr', entries: [] }),
    'test',
    'en'
  );

  return validCase.ok && !malformedCase.ok && !emptyEntriesCase.ok;
}

export type { DictionaryResult };
