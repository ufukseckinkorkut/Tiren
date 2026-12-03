import { parseDictionaryResponse } from '@/services/dictionary-parser';
import { lookupMockDictionary } from '@/services/mock-dictionary';
import { LanguageCode, ParseOutcome } from '@/types/dictionary';

export interface DictionaryProvider {
  readonly name: string;
  lookup(query: string, sourceLanguage: LanguageCode): Promise<ParseOutcome>;
}

const DEFAULT_TIMEOUT_MS = 16000;

export class HttpDictionaryProvider implements DictionaryProvider {
  readonly name = 'gemini-proxy';
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async lookup(query: string, sourceLanguage: LanguageCode): Promise<ParseOutcome> {
    const cleaned = query.trim();
    if (!cleaned) {
      return { ok: false, error: 'Please enter a word to search.' };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

    try {
      const response = await fetch(`${this.baseUrl}/lookup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          query: cleaned,
          sourceLanguage,
        }),
      });

      clearTimeout(timeoutId);

      const payload = (await response.json().catch(() => null)) as {
        rawText?: string;
        error?: string;
      } | null;

      if (!response.ok) {
        return {
          ok: false,
          error:
            payload?.error ||
            `Lookup failed (HTTP ${response.status}). Please try again later.`,
        };
      }

      if (!payload?.rawText) {
        return {
          ok: false,
          error: 'Invalid response format from local proxy.',
        };
      }

      return parseDictionaryResponse(payload.rawText, cleaned, sourceLanguage, {
        generatedByAI: true,
      });
    } catch (err) {
      clearTimeout(timeoutId);

      if (err instanceof Error && err.name === 'AbortError') {
        return {
          ok: false,
          error: 'Request timed out. Check that your PC proxy is running and try again.',
        };
      }

      return {
        ok: false,
        error: `Could not connect to local proxy (${this.baseUrl}). Make sure "node server/proxy.mjs" is running on your PC and both devices share the same Wi-Fi.`,
      };
    }
  }
}

export class MockDictionaryProvider implements DictionaryProvider {
  readonly name = 'local-mock';

  async lookup(query: string, sourceLanguage: LanguageCode): Promise<ParseOutcome> {
    return lookupMockDictionary(query, sourceLanguage);
  }
}

const configuredProxyUrl = (process.env.EXPO_PUBLIC_PROXY_URL || '').trim();

export const liveDictionaryService: DictionaryProvider = configuredProxyUrl
  ? new HttpDictionaryProvider(configuredProxyUrl)
  : new MockDictionaryProvider();

export const mockDictionaryService: DictionaryProvider = new MockDictionaryProvider();
export const isProxyConfigured = Boolean(configuredProxyUrl);