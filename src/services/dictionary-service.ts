import { parseDictionaryResponse } from '@/services/dictionary-parser';
import { lookupMockDictionary } from '@/services/mock-dictionary';
import {
  DictionaryExample,
  DictionaryResult,
  LanguageCode,
  ParseOutcome,
} from '@/types/dictionary';

export type ExamplesOutcome =
  | { ok: true; data: DictionaryExample[] }
  | { ok: false; error: string };

export interface DictionaryProvider {
  lookup(query: string, sourceLanguage: LanguageCode): Promise<ParseOutcome>;
  lookupExamples(query: string, sourceLanguage: LanguageCode): Promise<ExamplesOutcome>;
}

const RAW_PROXY_URL = (process.env.EXPO_PUBLIC_PROXY_URL ?? '').trim().replace(/\/+$/, '');

export const isProxyConfigured = RAW_PROXY_URL.length > 0;

function parseExamplesPayload(rawText: string): ExamplesOutcome {
  try {
    const cleaned = rawText
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
    const parsed = JSON.parse(cleaned) as { examples?: unknown };
    if (!Array.isArray(parsed?.examples)) {
      return { ok: false, error: 'No examples returned.' };
    }

    const valid: DictionaryExample[] = [];
    for (const item of parsed.examples) {
      if (
        typeof item === 'object' &&
        item !== null &&
        typeof (item as { source?: unknown }).source === 'string' &&
        typeof (item as { translation?: unknown }).translation === 'string'
      ) {
        const source = (item as { source: string }).source.trim();
        const translation = (item as { translation: string }).translation.trim();
        if (source && translation) {
          valid.push({ source, translation });
        }
      }
    }

    if (valid.length === 0) {
      return { ok: false, error: 'Could not parse example sentences.' };
    }

    return { ok: true, data: valid };
  } catch {
    return { ok: false, error: 'Invalid examples response.' };
  }
}

export const mockDictionaryService: DictionaryProvider = {
  async lookup(query: string, sourceLanguage: LanguageCode): Promise<ParseOutcome> {
    await new Promise((resolve) => setTimeout(resolve, 180));
    return lookupMockDictionary(query, sourceLanguage);
  },

  async lookupExamples(query: string, sourceLanguage: LanguageCode): Promise<ExamplesOutcome> {
    await new Promise((resolve) => setTimeout(resolve, 180));
    const mockOutcome = lookupMockDictionary(query, sourceLanguage);
    if (mockOutcome.ok) {
      const existing = mockOutcome.data.entries.flatMap((e) => e.examples ?? []);
      if (existing.length > 0) {
        return { ok: true, data: existing.slice(0, 3) };
      }
    }
    return {
      ok: true,
      data: [
        {
          source:
            sourceLanguage === 'en'
              ? `We discussed "${query.trim()}" during the meeting.`
              : `Toplantıda "${query.trim()}" kelimesini konuştuk.`,
          translation:
            sourceLanguage === 'en'
              ? `Toplantıda "${query.trim()}" hakkında konuştuk.`
              : `We talked about "${query.trim()}" in the meeting.`,
        },
      ],
    };
  },
};

export const liveDictionaryService: DictionaryProvider = {
  async lookup(query: string, sourceLanguage: LanguageCode): Promise<ParseOutcome> {
    const trimmed = query.trim();
    if (!trimmed) {
      return { ok: false, error: 'Please enter a word or phrase to look up.' };
    }

    if (!isProxyConfigured) {
      return {
        ok: false,
        error:
          'Local proxy URL is not configured. Set EXPO_PUBLIC_PROXY_URL in .env or switch to Mock Mode.',
      };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 16000);

    try {
      const response = await fetch(`${RAW_PROXY_URL}/lookup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
        body: JSON.stringify({
          query: trimmed,
          sourceLanguage,
          mode: 'lookup',
        }),
      });

      clearTimeout(timeoutId);

      const payload = (await response.json().catch(() => null)) as {
        rawText?: string;
        result?: DictionaryResult;
        error?: string;
      } | null;

      if (!response.ok) {
        return {
          ok: false,
          error:
            payload?.error ??
            `Dictionary proxy returned HTTP ${response.status}. Check that the local proxy is running.`,
        };
      }

      const rawText =
        typeof payload?.rawText === 'string'
          ? payload.rawText
          : payload?.result
            ? JSON.stringify(payload.result)
            : '';

      if (!rawText) {
        return {
          ok: false,
          error: 'The proxy returned an empty lookup response.',
        };
      }

      return parseDictionaryResponse(rawText, trimmed, sourceLanguage, {
        generatedByAI: true,
      });
    } catch (err) {
      clearTimeout(timeoutId);
      if (err instanceof Error && err.name === 'AbortError') {
        return {
          ok: false,
          error: 'Lookup timed out. Check your local proxy connection and try again.',
        };
      }
      return {
        ok: false,
        error: `Cannot reach local proxy at ${RAW_PROXY_URL}. Make sure "node server/proxy.mjs" is running on your PC on the same Wi-Fi.`,
      };
    }
  },

  async lookupExamples(query: string, sourceLanguage: LanguageCode): Promise<ExamplesOutcome> {
    const trimmed = query.trim();
    if (!trimmed || !isProxyConfigured) {
      return { ok: false, error: 'Proxy unavailable.' };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 14000);

    try {
      const response = await fetch(`${RAW_PROXY_URL}/lookup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          query: trimmed,
          sourceLanguage,
          mode: 'examples',
        }),
      });

      clearTimeout(timeoutId);

      const payload = (await response.json().catch(() => null)) as {
        rawText?: string;
        error?: string;
      } | null;

      if (!response.ok || !payload?.rawText) {
        return {
          ok: false,
          error: payload?.error ?? 'Could not load example sentences.',
        };
      }

      return parseExamplesPayload(payload.rawText);
    } catch {
      clearTimeout(timeoutId);
      return { ok: false, error: 'Could not reach proxy for examples.' };
    }
  },
};