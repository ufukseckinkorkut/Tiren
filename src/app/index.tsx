import * as Clipboard from 'expo-clipboard';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  isProxyConfigured,
  liveDictionaryService,
  mockDictionaryService,
} from '@/services/dictionary-service';
import {
  addHistoryEntry,
  findCachedLookup,
  getDefaultDirection,
  getFavorites,
  getHistory,
  HistoryItem,
  makeEntryId,
  toggleFavorite,
  updateCachedExamples,
} from '@/services/local-storage';
import { SAMPLE_WORDS } from '@/services/mock-dictionary';
import { DictionaryExample, DictionaryResult, LanguageCode } from '@/types/dictionary';

function getPosBadgeColors(pos: string | undefined, isDark: boolean) {
  const normalized = (pos ?? '').toLowerCase();
  if (normalized.includes('noun')) {
    return isDark
      ? { bg: '#172554', text: '#93C5FD' }
      : { bg: '#DBEAFE', text: '#1D4ED8' };
  }
  if (normalized.includes('verb')) {
    return isDark
      ? { bg: '#064E3B', text: '#6EE7B7' }
      : { bg: '#D1FAE5', text: '#047857' };
  }
  if (normalized.includes('adj')) {
    return isDark
      ? { bg: '#451A03', text: '#FCD34D' }
      : { bg: '#FEF3C7', text: '#B45309' };
  }
  if (normalized.includes('adv')) {
    return isDark
      ? { bg: '#2E1065', text: '#C4B5FD' }
      : { bg: '#EDE9FE', text: '#6D28D9' };
  }
  return isDark
    ? { bg: '#27272A', text: '#D4D4D8' }
    : { bg: '#F4F4F5', text: '#3F3F46' };
}

export default function HomeScreen() {
  const colors = useTheme();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const router = useRouter();
  const params = useLocalSearchParams<{
    q?: string;
    lang?: string;
    ts?: string;
  }>();

  const [sourceLang, setSourceLang] = useState<LanguageCode>('en');
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<DictionaryResult | null>(null);
  const [isCachedResult, setIsCachedResult] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingExamples, setIsLoadingExamples] = useState(false);
  const [examplesError, setExamplesError] = useState<string | null>(null);
  const [copiedWord, setCopiedWord] = useState<string | null>(null);
  const [useMockMode, setUseMockMode] = useState(!isProxyConfigured);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const [recentHistory, setRecentHistory] = useState<HistoryItem[]>([]);

  const handledParamTsRef = useRef<string | undefined>(undefined);
  const hasLoadedInitialDirRef = useRef(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const targetLang: LanguageCode = sourceLang === 'en' ? 'tr' : 'en';

  const placeholderText = useMemo(
    () =>
      sourceLang === 'en'
        ? 'Search an English word (e.g., issue, run)...'
        : 'Türkçe bir kelime arayın (örn. açık)...',
    [sourceLang]
  );

  const refreshLocalState = useCallback(async () => {
    const [favs, hist] = await Promise.all([getFavorites(), getHistory()]);
    setFavoriteIds(new Set(favs.map((f) => f.id)));
    setRecentHistory(hist);
  }, []);

  useEffect(() => {
    void (async () => {
      if (!hasLoadedInitialDirRef.current) {
        hasLoadedInitialDirRef.current = true;
        const savedDir = await getDefaultDirection();
        setSourceLang(savedDir);
      }
      await refreshLocalState();
    })();
  }, [refreshLocalState]);

  useFocusEffect(
    useCallback(() => {
      void refreshLocalState();
    }, [refreshLocalState])
  );

  const showCopiedToast = (word: string) => {
    setCopiedWord(word);
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = setTimeout(() => {
      setCopiedWord(null);
    }, 1600);
  };

  const handleCopyTranslation = async (word: string) => {
    try {
      await Clipboard.setStringAsync(word);
      showCopiedToast(word);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleSearch = useCallback(
    async (
      overrideText?: string,
      overrideLang?: LanguageCode,
      overrideMock?: boolean,
      forceRefresh = false
    ) => {
      const activeLang = overrideLang ?? sourceLang;
      const textToSearch = (overrideText ?? query).trim();
      const mockActive = overrideMock ?? useMockMode;

      if (!textToSearch || isLoading) {
        return;
      }

      Keyboard.dismiss();
      setQuery(textToSearch);
      setErrorMessage(null);
      setExamplesError(null);

      // Return cached entry instantly when available in Live AI mode
      if (!mockActive && !forceRefresh) {
        const cached = await findCachedLookup(textToSearch, activeLang);
        if (cached && cached.generatedByAI) {
          setResult(cached);
          setIsCachedResult(true);
          const updatedHistory = await addHistoryEntry(cached);
          setRecentHistory(updatedHistory);
          return;
        }
      }

      setIsLoading(true);
      const provider = mockActive ? mockDictionaryService : liveDictionaryService;
      const outcome = await provider.lookup(textToSearch, activeLang);

      setIsLoading(false);
      if (outcome.ok) {
        setResult(outcome.data);
        setIsCachedResult(false);
        setErrorMessage(null);
        const updatedHistory = await addHistoryEntry(outcome.data);
        setRecentHistory(updatedHistory);
      } else {
        setResult(null);
        setIsCachedResult(false);
        setErrorMessage(outcome.error);
      }
    },
    [isLoading, query, sourceLang, useMockMode]
  );

  const handleReverseLookup = (word: string) => {
    const nextLang: LanguageCode = sourceLang === 'en' ? 'tr' : 'en';
    setSourceLang(nextLang);
    void handleSearch(word, nextLang);
  };

  const handleLoadExamples = async () => {
    if (!result || isLoadingExamples) return;

    setIsLoadingExamples(true);
    setExamplesError(null);

    const provider = useMockMode ? mockDictionaryService : liveDictionaryService;
    const outcome = await provider.lookupExamples(
      result.normalizedWord ?? result.query,
      result.sourceLanguage
    );

    setIsLoadingExamples(false);
    if (outcome.ok) {
      const updated = await updateCachedExamples(result, outcome.data);
      setResult(updated);
    } else {
      setExamplesError(outcome.error);
    }
  };

  // Handle opening a word tapped from the Saved / History tab
  useEffect(() => {
    const incomingQuery = typeof params.q === 'string' ? params.q.trim() : '';
    const incomingLang: LanguageCode = params.lang === 'tr' ? 'tr' : 'en';
    const incomingTs = typeof params.ts === 'string' ? params.ts : '';

    if (!incomingQuery || !incomingTs || handledParamTsRef.current === incomingTs) {
      return;
    }

    handledParamTsRef.current = incomingTs;
    setSourceLang(incomingLang);
    setQuery(incomingQuery);

    void (async () => {
      const cached = await findCachedLookup(incomingQuery, incomingLang);

      if (cached) {
        setResult(cached);
        setIsCachedResult(true);
        setErrorMessage(null);
        const updatedHistory = await addHistoryEntry(cached);
        setRecentHistory(updatedHistory);
      } else {
        await handleSearch(incomingQuery, incomingLang);
      }

      router.setParams({ q: undefined, lang: undefined, ts: undefined });
    })();
  }, [handleSearch, params.lang, params.q, params.ts, router]);

  const handleSelectDirection = (nextSource: LanguageCode) => {
    if (nextSource === sourceLang) {
      return;
    }
    setSourceLang(nextSource);
    if (query.trim()) {
      void handleSearch(query, nextSource);
    }
  };

  const handleSwapDirection = () => {
    const nextSource: LanguageCode = sourceLang === 'en' ? 'tr' : 'en';
    handleSelectDirection(nextSource);
  };

  const handleToggleMode = () => {
    const nextMock = !useMockMode;
    setUseMockMode(nextMock);
    if (query.trim()) {
      void handleSearch(query, sourceLang, nextMock, true);
    }
  };

  const handleClear = () => {
    setQuery('');
    setResult(null);
    setIsCachedResult(false);
    setErrorMessage(null);
    setExamplesError(null);
  };

  const currentResultId = result
    ? makeEntryId(result.normalizedWord ?? result.query, result.sourceLanguage)
    : null;
  const isCurrentFavorite = currentResultId ? favoriteIds.has(currentResultId) : false;

  const handleToggleFavorite = async () => {
    if (!result) return;
    const nowSaved = await toggleFavorite(result);
    setFavoriteIds((prev) => {
      const next = new Set(prev);
      const id = makeEntryId(result.normalizedWord ?? result.query, result.sourceLanguage);
      if (nowSaved) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  };

  const handleOpenRecent = (item: HistoryItem) => {
    setSourceLang(item.sourceLanguage);
    setQuery(item.query);
    if (item.cachedResult) {
      setResult(item.cachedResult);
      setIsCachedResult(true);
      setErrorMessage(null);
      void addHistoryEntry(item.cachedResult).then(setRecentHistory);
    } else {
      void handleSearch(item.query, item.sourceLanguage);
    }
  };

  const cleanIpa = result?.pronunciation?.ipa
    ? result.pronunciation.ipa.replace(/^\/+|\/+$/g, '').trim()
    : undefined;

  const allExamples: DictionaryExample[] = useMemo(() => {
    if (!result) return [];
    return result.entries.flatMap((entry) => entry.examples ?? []);
  }, [result]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          {/* Header */}
          <View style={styles.headerRow}>
            <View style={styles.headerText}>
              <View style={styles.titleWithBadge}>
                <Text style={[styles.appTitle, { color: colors.text }]}>Tiren</Text>
                {isProxyConfigured && (
                  <Pressable
                    onPress={handleToggleMode}
                    style={[styles.modePill, { backgroundColor: colors.backgroundElement }]}
                    accessibilityRole="button">
                    <Text style={[styles.modePillText, { color: colors.textSecondary }]}>
                      {useMockMode ? 'Mock' : 'Live AI'}
                    </Text>
                  </Pressable>
                )}
              </View>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                English ↔ Turkish Dictionary
              </Text>
            </View>

            {copiedWord && (
              <View
                style={[
                  styles.copiedToast,
                  { backgroundColor: colors.text },
                ]}>
                <Text style={[styles.copiedToastText, { color: colors.background }]}>
                  ✓ Copied “{copiedWord}”
                </Text>
              </View>
            )}
          </View>

          {/* Direction Selector */}
          <View style={[styles.directionBar, { backgroundColor: colors.backgroundElement }]}>
            <Pressable
              onPress={() => handleSelectDirection('en')}
              style={[
                styles.directionOption,
                sourceLang === 'en' && { backgroundColor: colors.backgroundSelected },
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: sourceLang === 'en' }}>
              <Text
                style={[
                  styles.directionText,
                  { color: sourceLang === 'en' ? colors.text : colors.textSecondary },
                ]}>
                EN → TR
              </Text>
            </Pressable>

            <Pressable
              onPress={handleSwapDirection}
              style={styles.swapButton}
              accessibilityRole="button"
              accessibilityLabel="Swap translation direction">
              <Text style={[styles.swapText, { color: colors.text }]}>⇄</Text>
            </Pressable>

            <Pressable
              onPress={() => handleSelectDirection('tr')}
              style={[
                styles.directionOption,
                sourceLang === 'tr' && { backgroundColor: colors.backgroundSelected },
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: sourceLang === 'tr' }}>
              <Text
                style={[
                  styles.directionText,
                  { color: sourceLang === 'tr' ? colors.text : colors.textSecondary },
                ]}>
                TR → EN
              </Text>
            </Pressable>
          </View>

          {/* Search Bar */}
          <View style={[styles.searchBox, { backgroundColor: colors.backgroundElement }]}>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={placeholderText}
              placeholderTextColor={colors.textSecondary}
              style={[styles.input, { color: colors.text }]}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              onSubmitEditing={() => void handleSearch()}
            />

            {query.length > 0 && !isLoading && (
              <Pressable
                onPress={handleClear}
                style={styles.clearButton}
                accessibilityRole="button"
                accessibilityLabel="Clear search">
                <Text style={[styles.clearText, { color: colors.textSecondary }]}>✕</Text>
              </Pressable>
            )}

            <Pressable
              onPress={() => void handleSearch()}
              disabled={!query.trim() || isLoading}
              style={[
                styles.searchButton,
                {
                  backgroundColor:
                    query.trim() && !isLoading
                      ? colors.text
                      : colors.backgroundSelected,
                },
              ]}
              accessibilityRole="button">
              <Text
                style={[
                  styles.searchButtonText,
                  {
                    color:
                      query.trim() && !isLoading
                        ? colors.background
                        : colors.textSecondary,
                  },
                ]}>
                Search
              </Text>
            </Pressable>
          </View>

          {/* Loading State */}
          {isLoading && (
            <View style={[styles.statusCard, { backgroundColor: colors.backgroundElement }]}>
              <ActivityIndicator size="small" color={colors.text} />
              <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
                Looking up “{query.trim()}”...
              </Text>
            </View>
          )}

          {/* Error State */}
          {!isLoading && errorMessage && (
            <View style={[styles.emptyCard, { backgroundColor: colors.backgroundElement }]}>
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                Lookup unavailable
              </Text>
              <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
                {errorMessage}
              </Text>
              <View style={styles.chipRow}>
                <Pressable
                  onPress={() => void handleSearch(query, sourceLang, useMockMode, true)}
                  style={[styles.chip, { backgroundColor: colors.backgroundSelected }]}>
                  <Text style={[styles.chipText, { color: colors.text }]}>Retry</Text>
                </Pressable>
                {!useMockMode && (
                  <Pressable
                    onPress={handleToggleMode}
                    style={[styles.chip, { backgroundColor: colors.backgroundSelected }]}>
                    <Text style={[styles.chipText, { color: colors.text }]}>
                      Switch to Mock Mode
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>
          )}

          {/* Empty State + Sample & Recent Chips */}
          {!isLoading && !result && !errorMessage && (
            <>
              <View style={[styles.emptyCard, { backgroundColor: colors.backgroundElement }]}>
                <Text style={[styles.emptyTitle, { color: colors.text }]}>
                  Look up a word
                </Text>
                <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
                  Enter any {sourceLang === 'en' ? 'English' : 'Turkish'} word above or tap a
                  sample word.
                </Text>

                <View style={styles.chipRow}>
                  {SAMPLE_WORDS[sourceLang].map((sample) => (
                    <Pressable
                      key={sample}
                      onPress={() => void handleSearch(sample, sourceLang)}
                      style={[styles.chip, { backgroundColor: colors.backgroundSelected }]}>
                      <Text style={[styles.chipText, { color: colors.text }]}>{sample}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              {recentHistory.length > 0 && (
                <View style={[styles.emptyCard, { backgroundColor: colors.backgroundElement }]}>
                  <Text style={[styles.sectionHeading, { color: colors.text }]}>
                    Recent Searches
                  </Text>
                  <View style={styles.chipRow}>
                    {recentHistory.slice(0, 8).map((item) => (
                      <Pressable
                        key={item.id}
                        onPress={() => handleOpenRecent(item)}
                        style={[styles.chip, { backgroundColor: colors.backgroundSelected }]}>
                        <Text style={[styles.chipText, { color: colors.text }]}>
                          {item.query}{' '}
                          <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                            ({item.sourceLanguage.toUpperCase()})
                          </Text>
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}
            </>
          )}

          {/* Structured Dictionary Results */}
          {!isLoading && result && (
            <View style={styles.resultsContainer}>
              <View style={styles.resultHeader}>
                <View style={styles.resultTitleRow}>
                  <Text style={[styles.resultWord, { color: colors.text }]}>
                    {result.normalizedWord ?? result.query}
                  </Text>

                  <View style={styles.resultActionsRow}>
                    <View
                      style={[
                        styles.langBadge,
                        { backgroundColor: colors.backgroundElement },
                      ]}>
                      <Text style={[styles.langBadgeText, { color: colors.textSecondary }]}>
                        {result.sourceLanguage.toUpperCase()} → {targetLang.toUpperCase()}
                      </Text>
                    </View>

                    <Pressable
                      onPress={() => void handleToggleFavorite()}
                      style={[
                        styles.saveButton,
                        {
                          backgroundColor: isCurrentFavorite
                            ? colors.text
                            : colors.backgroundElement,
                        },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={
                        isCurrentFavorite ? 'Remove from favorites' : 'Save to favorites'
                      }>
                      <Text
                        style={[
                          styles.saveButtonText,
                          {
                            color: isCurrentFavorite ? colors.background : colors.text,
                          },
                        ]}>
                        {isCurrentFavorite ? '★ Saved' : '☆ Save'}
                      </Text>
                    </Pressable>
                  </View>
                </View>

                {cleanIpa && (
                  <Text style={[styles.pronunciationText, { color: colors.textSecondary }]}>
                    /{cleanIpa}/
                    {result.pronunciation?.note ? ` • ${result.pronunciation.note}` : ''}
                  </Text>
                )}

                <View style={styles.noticeRow}>
                  <Text style={[styles.previewNotice, { color: colors.textSecondary }]}>
                    {result.generatedByAI
                      ? isCachedResult
                        ? 'Saved on device • Tap to copy, hold to look up'
                        : 'Tap a translation to copy • Hold to look up'
                      : 'Local mock data • Tap to copy, hold to look up'}
                  </Text>

                  {result.generatedByAI && isCachedResult && !useMockMode && (
                    <Pressable
                      onPress={() =>
                        void handleSearch(result.query, result.sourceLanguage, false, true)
                      }>
                      <Text style={[styles.refreshLink, { color: colors.text }]}>Refresh</Text>
                    </Pressable>
                  )}
                </View>
              </View>

              {result.entries.map((entry, idx) => {
                const posColors = getPosBadgeColors(entry.partOfSpeech, isDark);
                const isPrimarySense = idx === 0;

                return (
                  <View
                    key={`${entry.partOfSpeech ?? 'entry'}-${idx}`}
                    style={[
                      styles.entryCard,
                      { backgroundColor: colors.backgroundElement },
                      isPrimarySense && {
                        borderLeftWidth: 3,
                        borderLeftColor: colors.text,
                      },
                    ]}>
                    <View style={styles.entryMetaRow}>
                      <Text style={[styles.entryIndex, { color: colors.textSecondary }]}>
                        {idx + 1}.
                      </Text>
                      {entry.partOfSpeech && (
                        <View style={[styles.posBadge, { backgroundColor: posColors.bg }]}>
                          <Text style={[styles.posText, { color: posColors.text }]}>
                            {entry.partOfSpeech}
                          </Text>
                        </View>
                      )}
                      {(entry.usageLabel || entry.meaning) && (
                        <View
                          style={[
                            styles.usageBadge,
                            { backgroundColor: colors.backgroundSelected },
                          ]}>
                          <Text style={[styles.usageText, { color: colors.textSecondary }]}>
                            {entry.usageLabel ?? entry.meaning}
                          </Text>
                        </View>
                      )}
                    </View>

                    {entry.usageLabel && entry.meaning && (
                      <Text style={[styles.meaningText, { color: colors.textSecondary }]}>
                        {entry.meaning}
                      </Text>
                    )}

                    <View style={styles.translationsWrap}>
                      {entry.translations.map((item) => (
                        <Pressable
                          key={item}
                          onPress={() => void handleCopyTranslation(item)}
                          onLongPress={() => handleReverseLookup(item)}
                          delayLongPress={320}
                          style={({ pressed }) => [
                            styles.translationPill,
                            {
                              backgroundColor: pressed
                                ? colors.backgroundSelected
                                : colors.background,
                            },
                          ]}>
                          <Text style={[styles.translationText, { color: colors.text }]}>
                            {item}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                );
              })}

              {/* Related Phrases */}
              {result.relatedPhrases && result.relatedPhrases.length > 0 && (
                <View
                  style={[
                    styles.entryCard,
                    { backgroundColor: colors.backgroundElement },
                  ]}>
                  <Text style={[styles.sectionHeading, { color: colors.text }]}>
                    Common Phrases
                  </Text>
                  {result.relatedPhrases.map((item) => (
                    <Pressable
                      key={item.phrase}
                      onPress={() => void handleCopyTranslation(item.phrase)}
                      style={styles.phraseRow}>
                      <Text style={[styles.phraseTerm, { color: colors.text }]}>
                        {item.phrase}
                      </Text>
                      <Text
                        style={[styles.phraseMeaning, { color: colors.textSecondary }]}>
                        {item.meaning}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )}

              {/* Optional Example Sentences */}
              {allExamples.length > 0 ? (
                <View
                  style={[
                    styles.entryCard,
                    { backgroundColor: colors.backgroundElement },
                  ]}>
                  <Text style={[styles.sectionHeading, { color: colors.text }]}>
                    Example Sentences
                  </Text>
                  {allExamples.map((ex, exIdx) => (
                    <View
                      key={exIdx}
                      style={[
                        styles.exampleItem,
                        exIdx > 0 && {
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: colors.backgroundSelected,
                          paddingTop: Spacing.two,
                        },
                      ]}>
                      <Text style={[styles.exampleSource, { color: colors.text }]}>
                        “{ex.source}”
                      </Text>
                      <Text
                        style={[
                          styles.exampleTranslation,
                          { color: colors.textSecondary },
                        ]}>
                        {ex.translation}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : (
                <View style={styles.examplesActionWrap}>
                  <Pressable
                    onPress={() => void handleLoadExamples()}
                    disabled={isLoadingExamples}
                    style={[
                      styles.examplesButton,
                      { backgroundColor: colors.backgroundElement },
                    ]}>
                    {isLoadingExamples ? (
                      <ActivityIndicator size="small" color={colors.text} />
                    ) : (
                      <Text style={[styles.examplesButtonText, { color: colors.text }]}>
                        ＋ Show example sentences
                      </Text>
                    )}
                  </Pressable>
                  {examplesError && (
                    <Text style={[styles.examplesErrorText, { color: colors.textSecondary }]}>
                      {examplesError}
                    </Text>
                  )}
                </View>
              )}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
  },
  safeArea: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  scrollContent: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.five,
    gap: Spacing.three,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  headerText: {
    gap: Spacing.one,
  },
  titleWithBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  appTitle: {
    fontSize: 30,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 15,
  },
  modePill: {
    paddingHorizontal: Spacing.two,
    paddingVertical: 4,
    borderRadius: 999,
  },
  modePillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  copiedToast: {
    paddingHorizontal: Spacing.three,
    paddingVertical: 6,
    borderRadius: 999,
    maxWidth: 180,
  },
  copiedToastText: {
    fontSize: 12,
    fontWeight: '600',
  },
  directionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.one,
    borderRadius: 12,
    gap: Spacing.one,
  },
  directionOption: {
    flex: 1,
    paddingVertical: Spacing.two,
    borderRadius: 9,
    alignItems: 'center',
  },
  directionText: {
    fontSize: 14,
    fontWeight: '600',
  },
  swapButton: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swapText: {
    fontSize: 16,
    fontWeight: '600',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    paddingLeft: Spacing.three,
    paddingRight: Spacing.one,
    paddingVertical: Spacing.one,
    gap: Spacing.one,
  },
  input: {
    flex: 1,
    fontSize: 16,
    paddingVertical: Platform.OS === 'ios' ? 10 : 8,
  },
  clearButton: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two,
  },
  clearText: {
    fontSize: 15,
    fontWeight: '600',
  },
  searchButton: {
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
    borderRadius: 10,
  },
  searchButtonText: {
    fontSize: 15,
    fontWeight: '600',
  },
  statusCard: {
    padding: Spacing.four,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  emptyCard: {
    padding: Spacing.four,
    borderRadius: 16,
    gap: Spacing.two,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '600',
  },
  emptyBody: {
    fontSize: 14,
    lineHeight: 20,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  chip: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 999,
  },
  chipText: {
    fontSize: 14,
    fontWeight: '500',
  },
  resultsContainer: {
    gap: Spacing.three,
  },
  resultHeader: {
    gap: Spacing.one,
    paddingTop: Spacing.one,
  },
  resultTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    flexWrap: 'wrap',
  },
  resultWord: {
    fontSize: 26,
    fontWeight: '700',
    flexShrink: 1,
  },
  resultActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  langBadge: {
    paddingHorizontal: Spacing.two,
    paddingVertical: 6,
    borderRadius: 8,
  },
  langBadgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  saveButton: {
    paddingHorizontal: Spacing.three,
    paddingVertical: 6,
    borderRadius: 8,
  },
  saveButtonText: {
    fontSize: 13,
    fontWeight: '600',
  },
  pronunciationText: {
    fontSize: 14,
  },
  noticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  previewNotice: {
    fontSize: 12,
    flexShrink: 1,
  },
  refreshLink: {
    fontSize: 12,
    fontWeight: '600',
  },
  entryCard: {
    padding: Spacing.three,
    borderRadius: 16,
    gap: Spacing.two,
  },
  entryMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  entryIndex: {
    fontSize: 14,
    fontWeight: '700',
  },
  posBadge: {
    paddingHorizontal: Spacing.two,
    paddingVertical: 2,
    borderRadius: 6,
  },
  posText: {
    fontSize: 12,
    fontWeight: '700',
  },
  usageBadge: {
    paddingHorizontal: Spacing.two,
    paddingVertical: 2,
    borderRadius: 6,
  },
  usageText: {
    fontSize: 12,
    fontWeight: '500',
  },
  meaningText: {
    fontSize: 14,
    lineHeight: 20,
  },
  translationsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  translationPill: {
    paddingHorizontal: Spacing.three,
    paddingVertical: 7,
    borderRadius: 10,
  },
  translationText: {
    fontSize: 15,
    fontWeight: '600',
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: '700',
  },
  phraseRow: {
    gap: 2,
    paddingTop: Spacing.one,
  },
  phraseTerm: {
    fontSize: 14,
    fontWeight: '600',
  },
  phraseMeaning: {
    fontSize: 13,
  },
  exampleItem: {
    gap: 3,
  },
  exampleSource: {
    fontSize: 14,
    fontStyle: 'italic',
  },
  exampleTranslation: {
    fontSize: 13,
  },
  examplesActionWrap: {
    alignItems: 'center',
    gap: Spacing.one,
  },
  examplesButton: {
    width: '100%',
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  examplesButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  examplesErrorText: {
    fontSize: 12,
  },
});