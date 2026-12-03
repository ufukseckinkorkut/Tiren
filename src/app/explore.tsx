import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  clearFavorites,
  clearHistory,
  FavoriteItem,
  getDefaultDirection,
  getFavorites,
  getHistory,
  HistoryItem,
  removeFavoriteById,
  setDefaultDirection,
} from '@/services/local-storage';
import { LanguageCode } from '@/types/dictionary';

export default function SavedScreen() {
  const colors = useTheme();
  const router = useRouter();
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [defaultDir, setDefaultDir] = useState<LanguageCode>('en');

  const loadAll = useCallback(async () => {
    const [favs, hist, dir] = await Promise.all([
      getFavorites(),
      getHistory(),
      getDefaultDirection(),
    ]);
    setFavorites(favs);
    setHistory(hist);
    setDefaultDir(dir);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadAll();
    }, [loadAll])
  );

  const handleOpenWord = (word: string, sourceLanguage: LanguageCode) => {
    router.navigate({
      pathname: '/',
      params: {
        q: word,
        lang: sourceLanguage,
        ts: String(Date.now()),
      },
    });
  };

  const handleRemoveFavorite = async (id: string) => {
    const updated = await removeFavoriteById(id);
    setFavorites(updated);
  };

  const handleChangeDefaultDirection = async (nextDir: LanguageCode) => {
    setDefaultDir(nextDir);
    await setDefaultDirection(nextDir);
  };

  const handleClearHistory = () => {
    Alert.alert(
      'Clear Search History',
      'Remove all recent searches stored on this device?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: () => {
            void clearHistory().then(() => setHistory([]));
          },
        },
      ]
    );
  };

  const handleClearFavorites = () => {
    Alert.alert(
      'Clear All Favorites',
      'Remove all saved words stored on this device?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear All',
          style: 'destructive',
          onPress: () => {
            void clearFavorites().then(() => setFavorites([]));
          },
        },
      ]
    );
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}>
          {/* Header */}
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text }]}>Saved & History</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              Stored locally on your iPhone • No account required
            </Text>
          </View>

          {/* Favorites Section */}
          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                Favorites ({favorites.length})
              </Text>
              {favorites.length > 0 && (
                <Pressable onPress={handleClearFavorites}>
                  <Text style={[styles.clearLink, { color: colors.textSecondary }]}>
                    Clear all
                  </Text>
                </Pressable>
              )}
            </View>

            {favorites.length === 0 ? (
              <View style={[styles.card, { backgroundColor: colors.backgroundElement }]}>
                <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                  No saved words yet. Tap “☆ Save” on any lookup result to keep it here for quick
                  review.
                </Text>
              </View>
            ) : (
              favorites.map((item) => {
                const word = item.result.normalizedWord ?? item.result.query;
                const previewTranslations = item.result.entries[0]?.translations
                  .slice(0, 3)
                  .join(', ');

                return (
                  <View
                    key={item.id}
                    style={[styles.itemCard, { backgroundColor: colors.backgroundElement }]}>
                    <Pressable
                      onPress={() => handleOpenWord(word, item.result.sourceLanguage)}
                      style={styles.itemMain}>
                      <View style={styles.itemTitleRow}>
                        <Text style={[styles.itemWord, { color: colors.text }]}>{word}</Text>
                        <Text style={[styles.itemDir, { color: colors.textSecondary }]}>
                          {item.result.sourceLanguage.toUpperCase()} →{' '}
                          {item.result.targetLanguage.toUpperCase()}
                        </Text>
                      </View>
                      {previewTranslations && (
                        <Text
                          numberOfLines={1}
                          style={[styles.itemPreview, { color: colors.textSecondary }]}>
                          {previewTranslations}
                        </Text>
                      )}
                    </Pressable>

                    <Pressable
                      onPress={() => void handleRemoveFavorite(item.id)}
                      style={[
                        styles.removeButton,
                        { backgroundColor: colors.backgroundSelected },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${word} from favorites`}>
                      <Text style={[styles.removeText, { color: colors.text }]}>Remove</Text>
                    </Pressable>
                  </View>
                );
              })
            )}
          </View>

          {/* Recent History Section */}
          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                Recent Searches ({history.length})
              </Text>
              {history.length > 0 && (
                <Pressable onPress={handleClearHistory}>
                  <Text style={[styles.clearLink, { color: colors.textSecondary }]}>
                    Clear history
                  </Text>
                </Pressable>
              )}
            </View>

            {history.length === 0 ? (
              <View style={[styles.card, { backgroundColor: colors.backgroundElement }]}>
                <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                  Your recent lookups will appear here automatically.
                </Text>
              </View>
            ) : (
              <View style={[styles.card, { backgroundColor: colors.backgroundElement }]}>
                {history.map((item, idx) => (
                  <Pressable
                    key={item.id}
                    onPress={() => handleOpenWord(item.query, item.sourceLanguage)}
                    style={[
                      styles.historyRow,
                      idx > 0 && {
                        borderTopWidth: StyleSheet.hairlineWidth,
                        borderTopColor: colors.backgroundSelected,
                      },
                    ]}>
                    <Text style={[styles.historyWord, { color: colors.text }]}>
                      {item.query}
                    </Text>
                    <Text style={[styles.itemDir, { color: colors.textSecondary }]}>
                      {item.sourceLanguage.toUpperCase()} →{' '}
                      {item.sourceLanguage === 'en' ? 'TR' : 'EN'}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>

          {/* Settings Section */}
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Settings</Text>
            <View style={[styles.card, { backgroundColor: colors.backgroundElement }]}>
              <Text style={[styles.settingLabel, { color: colors.text }]}>
                Default Startup Direction
              </Text>
              <Text style={[styles.settingHint, { color: colors.textSecondary }]}>
                Applied automatically the next time you open Tiren.
              </Text>

              <View style={styles.settingRow}>
                <Pressable
                  onPress={() => void handleChangeDefaultDirection('en')}
                  style={[
                    styles.settingOption,
                    {
                      backgroundColor:
                        defaultDir === 'en' ? colors.text : colors.backgroundSelected,
                    },
                  ]}>
                  <Text
                    style={[
                      styles.settingOptionText,
                      {
                        color: defaultDir === 'en' ? colors.background : colors.text,
                      },
                    ]}>
                    EN → TR
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => void handleChangeDefaultDirection('tr')}
                  style={[
                    styles.settingOption,
                    {
                      backgroundColor:
                        defaultDir === 'tr' ? colors.text : colors.backgroundSelected,
                    },
                  ]}>
                  <Text
                    style={[
                      styles.settingOptionText,
                      {
                        color: defaultDir === 'tr' ? colors.background : colors.text,
                      },
                    ]}>
                    TR → EN
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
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
    gap: Spacing.four,
  },
  header: {
    gap: Spacing.one,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 14,
  },
  section: {
    gap: Spacing.two,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  clearLink: {
    fontSize: 13,
    fontWeight: '600',
  },
  card: {
    padding: Spacing.three,
    borderRadius: 16,
    gap: Spacing.two,
  },
  emptyText: {
    fontSize: 14,
    lineHeight: 20,
  },
  itemCard: {
    padding: Spacing.three,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  itemMain: {
    flex: 1,
    gap: 2,
  },
  itemTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  itemWord: {
    fontSize: 16,
    fontWeight: '700',
  },
  itemDir: {
    fontSize: 12,
    fontWeight: '600',
  },
  itemPreview: {
    fontSize: 13,
  },
  removeButton: {
    paddingHorizontal: Spacing.three,
    paddingVertical: 6,
    borderRadius: 8,
  },
  removeText: {
    fontSize: 13,
    fontWeight: '600',
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.two,
  },
  historyWord: {
    fontSize: 15,
    fontWeight: '600',
  },
  settingLabel: {
    fontSize: 15,
    fontWeight: '600',
  },
  settingHint: {
    fontSize: 13,
  },
  settingRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  settingOption: {
    flex: 1,
    paddingVertical: Spacing.two,
    borderRadius: 10,
    alignItems: 'center',
  },
  settingOptionText: {
    fontSize: 14,
    fontWeight: '600',
  },
});