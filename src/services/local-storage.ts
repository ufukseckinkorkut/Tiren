import AsyncStorage from '@react-native-async-storage/async-storage';

import { DictionaryExample, DictionaryResult, LanguageCode } from '@/types/dictionary';

const KEYS = {
  FAVORITES: 'tiren:favorites:v1',
  HISTORY: 'tiren:history:v1',
  DEFAULT_DIRECTION: 'tiren:default_direction:v1',
} as const;

const MAX_HISTORY_ITEMS = 30;

export type FavoriteItem = {
  id: string;
  savedAt: number;
  result: DictionaryResult;
};

export type HistoryItem = {
  id: string;
  query: string;
  sourceLanguage: LanguageCode;
  searchedAt: number;
  cachedResult?: DictionaryResult;
};

export function makeEntryId(query: string, sourceLanguage: LanguageCode): string {
  const normalized = query
    .trim()
    .toLocaleLowerCase(sourceLanguage === 'tr' ? 'tr-TR' : 'en-US');
  return `${sourceLanguage}:${normalized}`;
}

export async function getDefaultDirection(): Promise<LanguageCode> {
  try {
    const raw = await AsyncStorage.getItem(KEYS.DEFAULT_DIRECTION);
    return raw === 'tr' ? 'tr' : 'en';
  } catch {
    return 'en';
  }
}

export async function setDefaultDirection(lang: LanguageCode): Promise<void> {
  try {
    await AsyncStorage.setItem(KEYS.DEFAULT_DIRECTION, lang);
  } catch {
    // Ignore storage write errors
  }
}

export async function getFavorites(): Promise<FavoriteItem[]> {
  try {
    const raw = await AsyncStorage.getItem(KEYS.FAVORITES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FavoriteItem[]) : [];
  } catch {
    return [];
  }
}

export async function toggleFavorite(result: DictionaryResult): Promise<boolean> {
  const id = makeEntryId(result.normalizedWord ?? result.query, result.sourceLanguage);
  const current = await getFavorites();
  const exists = current.some((item) => item.id === id);

  const next = exists
    ? current.filter((item) => item.id !== id)
    : [{ id, savedAt: Date.now(), result }, ...current];

  await AsyncStorage.setItem(KEYS.FAVORITES, JSON.stringify(next));
  return !exists;
}

export async function removeFavoriteById(id: string): Promise<FavoriteItem[]> {
  const current = await getFavorites();
  const next = current.filter((item) => item.id !== id);
  await AsyncStorage.setItem(KEYS.FAVORITES, JSON.stringify(next));
  return next;
}

export async function clearFavorites(): Promise<void> {
  await AsyncStorage.removeItem(KEYS.FAVORITES);
}

export async function getHistory(): Promise<HistoryItem[]> {
  try {
    const raw = await AsyncStorage.getItem(KEYS.HISTORY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HistoryItem[]) : [];
  } catch {
    return [];
  }
}

export async function findCachedLookup(
  query: string,
  sourceLanguage: LanguageCode
): Promise<DictionaryResult | null> {
  const id = makeEntryId(query, sourceLanguage);
  const [favs, hist] = await Promise.all([getFavorites(), getHistory()]);

  const favMatch = favs.find((item) => item.id === id)?.result;
  if (favMatch) {
    return favMatch;
  }

  const histMatch = hist.find((item) => item.id === id)?.cachedResult;
  if (histMatch) {
    return histMatch;
  }

  return null;
}

export async function addHistoryEntry(result: DictionaryResult): Promise<HistoryItem[]> {
  const query = (result.normalizedWord ?? result.query).trim();
  const id = makeEntryId(query, result.sourceLanguage);
  const current = await getHistory();

  const filtered = current.filter((item) => item.id !== id);
  const next: HistoryItem[] = [
    {
      id,
      query,
      sourceLanguage: result.sourceLanguage,
      searchedAt: Date.now(),
      cachedResult: result,
    },
    ...filtered,
  ].slice(0, MAX_HISTORY_ITEMS);

  await AsyncStorage.setItem(KEYS.HISTORY, JSON.stringify(next));
  return next;
}

export async function updateCachedExamples(
  result: DictionaryResult,
  examples: DictionaryExample[]
): Promise<DictionaryResult> {
  const updatedEntries = result.entries.map((entry, idx) =>
    idx === 0 ? { ...entry, examples } : entry
  );
  const updatedResult: DictionaryResult = {
    ...result,
    entries: updatedEntries,
  };

  const id = makeEntryId(updatedResult.normalizedWord ?? updatedResult.query, updatedResult.sourceLanguage);

  const [favs, hist] = await Promise.all([getFavorites(), getHistory()]);

  if (favs.some((f) => f.id === id)) {
    const nextFavs = favs.map((f) => (f.id === id ? { ...f, result: updatedResult } : f));
    await AsyncStorage.setItem(KEYS.FAVORITES, JSON.stringify(nextFavs));
  }

  if (hist.some((h) => h.id === id)) {
    const nextHist = hist.map((h) =>
      h.id === id ? { ...h, cachedResult: updatedResult } : h
    );
    await AsyncStorage.setItem(KEYS.HISTORY, JSON.stringify(nextHist));
  }

  return updatedResult;
}

export async function clearHistory(): Promise<void> {
  await AsyncStorage.removeItem(KEYS.HISTORY);
}