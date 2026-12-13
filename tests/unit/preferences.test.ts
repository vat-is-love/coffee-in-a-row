import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

test('preferences survive reload, localize text and suppress disabled or hidden vibration', async () => {
  const values = new Map<string, string>([
    ['coffee-preferences', JSON.stringify({ tileStyle: 'food', roundCampaignTiles: true })]
  ]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value)
  });
  const document = { hidden: false, documentElement: { lang: '' } };
  vi.stubGlobal('document', document);
  const vibrate = vi.fn();
  vi.stubGlobal('navigator', { vibrate });
  let prefs = await import('../../src/ui/preferences');
  expect(prefs.getPreferences().tileStyle).toBe('beans');
  prefs.vibrate('match');
  prefs.vibrate('loss');
  expect(vibrate.mock.calls).toEqual([[25], [[80, 50, 120]]]);
  prefs.savePreferences({ language: 'ru', vibration: false, storyWithoutLives: true, gameSpeed: 'meditative' });
  vibrate.mockClear();
  prefs.vibrate('match');
  prefs.vibrate('loss');
  expect(vibrate).not.toHaveBeenCalled();
  vi.resetModules();
  prefs = await import('../../src/ui/preferences');
  expect(prefs.getPreferences()).toEqual({
    language: 'ru', vibration: false, storyWithoutLives: true, tileStyle: 'beans', gameSpeed: 'meditative'
  });
  expect(prefs.t('Settings')).toBe('Настройки');
  expect(document.documentElement.lang).toBe('ru');
  prefs.savePreferences({ language: 'en', vibration: true });
  expect(prefs.t('Settings')).toBe('Settings');
  document.hidden = true;
  prefs.vibrate('loss');
  expect(vibrate).not.toHaveBeenCalled();
});

test('unavailable storage and vibration cannot interrupt gameplay', async () => {
  vi.stubGlobal('localStorage', { getItem: () => { throw Error(); }, setItem: () => { throw Error(); } });
  vi.stubGlobal('document', { hidden: false, documentElement: { lang: '' } });
  vi.stubGlobal('navigator', {});
  const prefs = await import('../../src/ui/preferences');
  expect(() => prefs.vibrate('match')).not.toThrow();
  expect(() => prefs.savePreferences({ language: 'ru', vibration: false })).not.toThrow();
  expect(prefs.t('Start again')).toBe('Начать заново');
});

test('native haptics take priority and browser rejection cannot interrupt gameplay', async () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  vi.stubGlobal('document', { hidden: false, documentElement: { lang: '' } });
  const browser = vi.fn(() => false);
  const prompt = vi.fn(() => 'requested');
  vi.stubGlobal('navigator', { userAgent: 'CoffeeHaptics/1 CoffeeAPK/1.0.4', vibrate: browser });
  vi.stubGlobal('window', { prompt });
  const prefs = await import('../../src/ui/preferences');
  prefs.vibrate('match');
  expect(prompt).toHaveBeenCalledWith('coffee-haptics', 'match');
  expect(browser).not.toHaveBeenCalled();
  prefs.vibrate('loss');
  expect(prompt).toHaveBeenCalledWith('coffee-haptics', 'loss');
  vi.stubGlobal('navigator', { userAgent: 'browser', vibrate: browser });
  expect(() => prefs.vibrate('match')).not.toThrow();
  expect(browser).toHaveBeenCalledWith(25);
});


test('startup distinguishes defaults from saved choices and preserves mode on preference changes', async () => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value)
  });
  vi.stubGlobal('document', { hidden: false, documentElement: { lang: '' } });
  let prefs = await import('../../src/ui/preferences');
  expect(prefs.getStartupPreferences()).toEqual({ mode: undefined, languageChosen: false });
  prefs.savePreferences({ language: 'ru', vibration: true, mode: 'falling' });
  vi.resetModules();
  prefs = await import('../../src/ui/preferences');
  expect(prefs.getStartupPreferences()).toEqual({ mode: 'falling', languageChosen: true });
  prefs.savePreferences({ language: 'en', vibration: true });
  expect(JSON.parse(values.get(prefs.PREFERENCES_KEY)!)).toMatchObject({ mode: 'falling', language: 'en' });
});

test('story stars keep their speed and blue-third marks through a restart and reset', async () => {
  const values = new Map<string, string>([
    ['coffee-preferences', JSON.stringify({ largeStoryCheckpoint: 1, largeStoryThirdStars: [0], largeStoryBlueThirdStars: [0] })]
  ]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value)
  });
  vi.stubGlobal('document', { documentElement: { lang: '' } });
  let prefs = await import('../../src/ui/preferences');
  prefs.saveStoryCheckpoint('story-large', 1, { second: false, third: false, fourth: true, speed: 'thoughtful', ending: 1 });
  prefs.saveStoryCheckpoint('story-large', 1, { second: true, third: true, speed: 'meditative', ending: 0 });
  prefs.saveStoryCheckpoint('story-large', 1, { second: true, third: true, ending: 1 });
  vi.resetModules();
  prefs = await import('../../src/ui/preferences');
  expect(prefs.getStoryAwards('story-large', 0)).toEqual({
    normal: 23, thoughtful: 9, meditative: 23, first: ['normal', 'normal', 'normal', 'thoughtful'], endings: [1, 0]
  });
  prefs.resetStoryProgress('story-large');
  expect(prefs.getStoryAwards('story-large', 0)).toEqual({ normal: 0 });
});

test('three stars can remain gold until a blue-third award and later wins keep the upgrade', async () => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value)
  });
  vi.stubGlobal('document', { documentElement: { lang: '' } });
  let prefs = await import('../../src/ui/preferences');
  prefs.saveStoryCheckpoint('story-large', 1, { second: true, third: true, blue: false });
  expect(prefs.getStoryAwards('story-large', 0).normal).toBe(7);
  prefs.saveStoryCheckpoint('story-large', 1, { second: true, third: true, blue: true });
  prefs.saveStoryCheckpoint('story-large', 1, { second: false, third: false, blue: false });
  vi.resetModules();
  prefs = await import('../../src/ui/preferences');
  expect(prefs.getStoryAwards('story-large', 0).normal).toBe(23);
});

test('level milestones unlock a fourth star without completing the level and persist until reset', async () => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value)
  });
  vi.stubGlobal('document', { documentElement: { lang: '' } });
  let prefs = await import('../../src/ui/preferences');
  prefs.saveStoryMilestones('bonus-story', 0, 1, 15, 'normal');
  prefs.saveStoryMilestones('bonus-story', 0, 4, 15, 'normal');
  vi.resetModules();
  prefs = await import('../../src/ui/preferences');
  expect(prefs.getStoryAwards('bonus-story', 0).milestones).toBe(5);
  expect(prefs.awardSpeed(prefs.getStoryAwards('bonus-story', 0), 3)).toBeUndefined();
  prefs.saveStoryMilestones('bonus-story', 0, 10, 15, 'thoughtful');
  expect(prefs.getStoryCheckpoint('bonus-story')).toBe(0);
  expect(prefs.awardSpeed(prefs.getStoryAwards('bonus-story', 0), 3)).toBe('thoughtful');
  prefs.saveStoryCheckpoint('bonus-story', 1, { second: true, third: false });
  expect(prefs.getStoryAwards('bonus-story', 0)).toMatchObject({ normal: 3, thoughtful: 8, milestones: 15 });
  prefs.saveStoryMilestones('bonus-story', 1, 1, 3, 'normal');
  prefs.saveStoryMilestones('bonus-story', 1, 4, 12, 'normal');
  expect(prefs.getStoryAwards('bonus-story', 1).milestones).toBe(4);
  expect(prefs.awardSpeed(prefs.getStoryAwards('bonus-story', 1), 3)).toBeUndefined();
  prefs.saveStoryMilestones('bonus-story', 1, 8, 12, 'normal');
  expect(prefs.awardSpeed(prefs.getStoryAwards('bonus-story', 1), 3)).toBe('normal');
  prefs.resetStoryProgress('bonus-story');
  expect(prefs.getStoryAwards('bonus-story', 0)).toEqual({ normal: 0 });
});


test('new puzzle numbers carry only the progress of the moved layouts', async () => {
  let saved = JSON.stringify({
    largeStoryCheckpoint: 14,
    largeStoryThirdStars: [8, 9, 12],
    storyAwards: { 'story-large': { 9: { normal: 31 }, 12: { thoughtful: 7 }, 13: { normal: 1 } } }
  });
  vi.stubGlobal('localStorage', { getItem: () => saved, setItem: (_: string, value: string) => { saved = value; } });
  vi.stubGlobal('document', { hidden: false, documentElement: { lang: '' } });
  let prefs = await import('../../src/ui/preferences');
  expect(prefs.getStoryCheckpoint('story-large')).toBe(11);
  expect(prefs.getStoryAwards('story-large', 9)).toEqual({ thoughtful: 7 });
  expect(prefs.getStoryAwards('story-large', 10)).toEqual({ normal: 1 });
  prefs.saveStoryCheckpoint('story-large', 12, { second: false, third: false });
  vi.resetModules();
  prefs = await import('../../src/ui/preferences');
  expect(prefs.getStoryCheckpoint('story-large')).toBe(12);
  expect(prefs.getStoryAwards('story-large', 9)).toEqual({ thoughtful: 7 });
});

test('removing the original camp preserves the armoured camp and finale progress across saves', async () => {
  let stored = JSON.stringify({
    restrictedStoryCheckpoint: 13,
    restrictedStoryThirdStars: [8, 10, 11, 12],
    storyAwards: { 'bonus-story': { 10: { normal: 31 }, 11: { thoughtful: 7 }, 12: { meditative: 15, milestones: 1008 } } }
  });
  vi.stubGlobal('localStorage', {
    getItem: () => stored,
    setItem: (_key: string, value: string) => { stored = value; }
  });
  vi.stubGlobal('document', { documentElement: { lang: '' } });
  const prefs = await import('../../src/ui/preferences');
  for (let pass = 0; pass < 2; pass++) {
    expect(prefs.getStoryCheckpoint('bonus-story')).toBe(12);
    expect(prefs.getStoryAwards('bonus-story', 10)).toEqual({ thoughtful: 7 });
    expect(prefs.getStoryAwards('bonus-story', 11)).toEqual({ meditative: 15, milestones: 1008 });
    prefs.savePreferences({ language: 'en', vibration: true });
  }
  expect(JSON.parse(stored).restrictedStoryThirdStars).toEqual([8, 10, 11]);
});

test('old meadow results merge the main stage and 9.2 without using 9.1', async () => {
  let raw = JSON.stringify({
    wittershamLayoutVersion: 1, restrictedStoryCheckpoint: 9,
    restrictedStoryMissingSecondStars: [8],
    storyAwards: { 'bonus-story': {
      8: { normal: 1, endings: [0] },
      12: { meditative: 31, endings: [3] },
      13: { thoughtful: 7, endings: [1, 2] },
    } },
  });
  vi.stubGlobal('localStorage', {
    getItem: () => raw,
    setItem: (_key: string, value: string) => { raw = value; },
  });
  vi.stubGlobal('document', { documentElement: { lang: '' } });
  const preferences = await import('../../src/ui/preferences');
  const awards = preferences.getStoryAwards('bonus-story', 8);
  expect(awards).toMatchObject({ normal: 1, thoughtful: 7, meditative: 0, endings: [0, 1, 2] });
  expect(preferences.getStoryCheckpoint('bonus-story')).toBe(9);
  expect(preferences.getStoryStars('bonus-story', 8)).toEqual([true, true, true]);
  preferences.savePreferences({ language: 'en', vibration: false });
  expect(Object.keys(JSON.parse(raw).storyAwards['bonus-story'])).toEqual(['8']);
  expect(preferences.getStoryAwards('bonus-story', 8)).toEqual(awards);
});

test('story achievements require a qualifying victory and every available star', async () => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value)
  });
  vi.stubGlobal('document', { documentElement: { lang: '' } });
  const { registerBonusStory, stories } = await import('../../src/game/levels/story');
  const prefs = await import('../../src/ui/preferences');
  const { unlockEligibleStoryAchievements } = await import('../../src/ui/achievements');
  const text = { en: 'Test', ru: 'Тест' };
  const base = stories['story-large'];
  const mode = 'bonus-story';
  registerBonusStory({
    ...base,
    levels: [
      { ...base.levels[0], rule: 'test-rule', thirdStar: 'test-third', milestoneStar: { mask: 3, hint: text } },
      { ...base.levels[0], singleStar: true }
    ],
    achievements: [
      { id: 'test-no-abilities', title: text, description: text, condition: 'noAbilities', rule: 'test-rule' },
      { id: 'test-all-stars', title: text, description: text, condition: 'allStars' }
    ]
  });

  unlockEligibleStoryAchievements(mode);
  unlockEligibleStoryAchievements(mode, 1);
  expect(prefs.getStoryAchievements()).toEqual({});
  unlockEligibleStoryAchievements(mode, 0);
  expect(prefs.getStoryAchievements()).toEqual({ 'test-no-abilities': true });

  prefs.saveStoryCheckpoint(mode, 1, { second: true, third: true, blue: false });
  prefs.saveStoryCheckpoint(mode, 2, { second: false, third: false });
  prefs.saveStoryRun(mode, undefined, 7);
  unlockEligibleStoryAchievements(mode);
  expect(prefs.getStoryAchievements()['test-all-stars']).toBeUndefined();

  prefs.saveStoryCheckpoint(mode, 1, { second: true, third: true, blue: true });
  unlockEligibleStoryAchievements(mode);
  expect(prefs.getStoryAchievements()['test-all-stars']).toBeUndefined();

  prefs.saveStoryMilestones(mode, 0, 3, 3, 'thoughtful');
  unlockEligibleStoryAchievements(mode);
  prefs.markStoryAchievementsSeen(['test-no-abilities', 'test-all-stars']);
  prefs.resetStoryProgress(mode);
  prefs.savePreferences({ language: 'ru', vibration: false });
  expect(prefs.getStoryAchievements()).toEqual({ 'test-no-abilities': false, 'test-all-stars': false });
});
