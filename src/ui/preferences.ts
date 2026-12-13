import { validStoryRuns, type StoryRun, type StoryRunProgress } from './storyRun';
import { notifyDataChanged } from './storage';
import { promoCodePattern } from '../game/levels/promoCode';
import { getStoryConfig, type StoryMode } from '../game/levels/story';
export type Language = 'en' | 'ru';
export const tileStyles = ['beans', 'round-beans'] as const;
export type TileStyle = typeof tileStyles[number];

export const gameSpeeds = { normal: 1, thoughtful: 1.75, meditative: 2.5 } as const;
export type GameSpeed = keyof typeof gameSpeeds;
export function isGameSpeed(value: unknown): value is GameSpeed {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(gameSpeeds, value);
}
export const speedMarks = { normal: '', thoughtful: 'T', meditative: 'M' } as const;
export type Awards = Partial<Record<GameSpeed, number>> & { first?: (GameSpeed | null)[]; endings?: number[]; milestones?: number };
const awardSpeeds = Object.keys(gameSpeeds) as GameSpeed[];
export function awardSpeed(awards: Awards, star: number): GameSpeed | undefined {
  return awards.first?.[star] ?? awardSpeeds.find(speed => ((awards[speed] ?? 0) & (1 << star)) !== 0);
}
const pendingAwards: Partial<Record<StoryMode, Record<number, Awards>>> = {};

export type Mode = 'classic' | 'falling' | 'zen' | StoryMode;
const storyCheckpointKeys = { 'story-large': 'largeStoryCheckpoint', 'shady-souls': 'shadySoulsCheckpoint', 'bonus-story': 'restrictedStoryCheckpoint' } as const;
const thirdStarKeys = { 'story-large': 'largeStoryThirdStars', 'shady-souls': 'shadySoulsThirdStars', 'bonus-story': 'restrictedStoryThirdStars' } as const;
const blueThirdStarKeys = { 'story-large': 'largeStoryBlueThirdStars', 'shady-souls': 'shadySoulsBlueThirdStars', 'bonus-story': 'restrictedStoryBlueThirdStars' } as const;
// Older saves already displayed the second star for every completed level.
const missingSecondStarKeys = { 'story-large': 'largeStoryMissingSecondStars', 'shady-souls': 'shadySoulsMissingSecondStars', 'bonus-story': 'restrictedStoryMissingSecondStars' } as const;
const starKeys = [...Object.values(thirdStarKeys), ...Object.values(blueThirdStarKeys), ...Object.values(missingSecondStarKeys)];
type StarKey = typeof starKeys[number];
const pendingStoryStars: Partial<Record<StarKey, number[]>> = {};
let mode: Mode | undefined;
let languageChosen = false;
export const PREFERENCES_KEY = 'coffee-preferences';
let language: Language = 'en';
let vibration = true;
let tileStyle: TileStyle = 'beans';
let storyWithoutLives = false;
let gameSpeed: GameSpeed = 'normal';
const pendingStoryCheckpoints: Partial<Record<StoryMode, number>> = {};
function readStoredPreferences() {
  const saved = JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? '{}');
  if (!saved || typeof saved !== 'object' || Array.isArray(saved) ||
      (saved.version !== undefined && saved.version !== 1)) return {};
  if (saved.largeStoryLayoutVersion === undefined) {
    const progress = saved.largeStoryCheckpoint;
    if (Number.isSafeInteger(progress) && progress > 9) {
      saved.largeStoryCheckpoint = Math.max(9, Math.min(12, progress - 3));
    }
    for (const key of [thirdStarKeys['story-large'], blueThirdStarKeys['story-large'], missingSecondStarKeys['story-large']]) {
      if (Array.isArray(saved[key])) saved[key] = saved[key].flatMap((index: number) =>
        index < 9 ? [index] : index >= 12 && index < 15 ? [index - 3] : []);
    }
    const awards = saved.storyAwards?.['story-large'];
    if (awards && typeof awards === 'object') {
      saved.storyAwards['story-large'] = Object.fromEntries(Object.entries(awards).flatMap(([key, award]) => {
        const index = Number(key);
        return index < 9 ? [[index, award]] : index >= 12 && index < 15 ? [[index - 3, award]] : [];
      }));
    }
  }
  if (saved.wittershamLayoutVersion === undefined) {
    // Remove the old level 11 slot. The armoured camp and the finale each move back one slot.
    if (Number.isSafeInteger(saved.restrictedStoryCheckpoint) && saved.restrictedStoryCheckpoint > 10) {
      saved.restrictedStoryCheckpoint--;
    }
    const moveIndex = (index: number) => index < 10 ? [index] : index > 10 ? [index - 1] : [];
    for (const key of [thirdStarKeys['bonus-story'], blueThirdStarKeys['bonus-story'], missingSecondStarKeys['bonus-story']]) {
      if (Array.isArray(saved[key])) saved[key] = saved[key].flatMap(moveIndex);
    }
    const awards = saved.storyAwards?.['bonus-story'];
    if (awards && typeof awards === 'object') {
      saved.storyAwards['bonus-story'] = Object.fromEntries(Object.entries(awards).flatMap(([key, award]) =>
        moveIndex(Number(key)).map(index => [index, award])));
    }
  }
  if (saved.wittershamLayoutVersion === 1 && saved.wittershamMeadowVersion === undefined) {
    const awards = saved.storyAwards?.['bonus-story'];
    if (awards && typeof awards === 'object') {
      const level = 8;
      const base: Awards | undefined = awards[level];
      const branch: Awards | undefined = awards[13];
      if (branch) {
        const thirdKey = thirdStarKeys['bonus-story'];
        const blueKey = blueThirdStarKeys['bonus-story'];
        const missingKey = missingSecondStarKeys['bonus-story'];
        const completed = saved.restrictedStoryCheckpoint > level;
        const hasStar = (key: StarKey) => Array.isArray(saved[key]) && saved[key].includes(level);
        const legacy = Number(completed) | (Number(completed && !hasStar(missingKey)) << 1) |
          (Number(hasStar(thirdKey)) << 2) | (Number(hasStar(blueKey)) << 4);
        const original = { ...base, normal: (base?.normal ?? 0) | legacy };
        const merged: Awards = {
          ...original,
          endings: [...new Set([...(original.endings ?? []), ...(branch.endings ?? [])])],
          first: [0, 1, 2, 3].map(star => awardSpeed(original, star) ?? awardSpeed(branch, star) ?? null),
        };
        for (const speed of awardSpeeds) merged[speed] = (original[speed] ?? 0) | (branch[speed] ?? 0);
        awards[level] = merged;
        const earned = awardSpeeds.reduce((mask, speed) => mask | (merged[speed] ?? 0), 0);
        if (earned & 1) saved.restrictedStoryCheckpoint = Math.max(saved.restrictedStoryCheckpoint ?? 0, level + 1);
        for (const [key, present] of [[thirdKey, earned & 4], [blueKey, earned & 16], [missingKey, !(earned & 2)]] as const) {
          const previous = Array.isArray(saved[key]) ? saved[key] : [];
          saved[key] = [...previous.filter((index: number) => index !== level), ...(present ? [level] : [])];
        }
      }
      delete awards[12];
      delete awards[13];
    }
  }
  return saved;
}
try {
  const saved = readStoredPreferences();
  if (saved.language === 'ru' || saved.language === 'en') {
    language = saved.language;
    languageChosen = true;
  }
  if (saved.mode === 'classic' || saved.mode === 'falling') mode = saved.mode;
  if (typeof saved.vibration === 'boolean') vibration = saved.vibration;
  storyWithoutLives = saved.storyWithoutLives === true;
  if (isGameSpeed(saved.gameSpeed)) gameSpeed = saved.gameSpeed;
  tileStyle = tileStyles.find(style => style === saved.tileStyle) ?? tileStyle;
} catch { /* Preferences are optional when storage is unavailable. */ }
export function getPreferences() { return { language, vibration, storyWithoutLives, tileStyle, gameSpeed }; }
export function getStartupPreferences() {
  return { mode: mode === 'classic' || mode === undefined ? mode : 'falling', languageChosen };
}
export function getStoryCheckpoint(storyMode: StoryMode): number {
  const pending = pendingStoryCheckpoints[storyMode];
  if (pending !== undefined) return pending;
  try {
    const saved = readStoredPreferences()[storyCheckpointKeys[storyMode]];
    return Number.isSafeInteger(saved) && saved > 0 ? saved : 0;
  } catch { return 0; }
}
function getStoryStarIndices(key: StarKey): number[] {
  const pending = pendingStoryStars[key];
  if (pending) return pending;
  try {
    const saved = readStoredPreferences()[key];
    return Array.isArray(saved) ? saved.filter(index => Number.isSafeInteger(index) && index >= 0) : [];
  } catch { return []; }
}
export function getStoryStars(mode: StoryMode, levelIndex: number): [boolean, boolean, boolean] {
  if (getStoryConfig(mode)?.levels[levelIndex]?.opensWith !== undefined || levelIndex >= getStoryCheckpoint(mode)) return [false, false, false];
  return [
    true,
    !getStoryStarIndices(missingSecondStarKeys[mode]).includes(levelIndex),
    getStoryStarIndices(thirdStarKeys[mode]).includes(levelIndex)
  ];
}
export function hasBlueThirdStar(mode: StoryMode, levelIndex: number): boolean {
  return getStoryStarIndices(blueThirdStarKeys[mode]).includes(levelIndex);
}
function campaignAwards(mode: StoryMode): Record<number, Awards> {
  if (pendingAwards[mode]) return pendingAwards[mode];
  try { return readStoredPreferences().storyAwards?.[mode] ?? {}; } catch { return {}; }
}

export function getStoryAwards(mode: StoryMode, index: number): Awards {
  return campaignAwards(mode)[index] ?? {
    normal: getStoryStars(mode, index).reduce((mask, earned, star) => mask | (Number(earned) << star), Number(hasBlueThirdStar(mode, index)) << 4)
  };
}

export function saveStoryMilestones(mode: StoryMode, index: number, mask: number, required: number, speed: GameSpeed): void {
  const awards = getStoryAwards(mode, index);
  const previous = (awards.milestones ?? 0) & required;
  const milestones = previous | (mask & required);
  if (milestones !== previous) {
    const earned = milestones === required ? 1 << 3 : 0;
    const first = [0, 1, 2, 3].map(star => awardSpeed(awards, star) ?? (earned & (1 << star) ? speed : null));
    pendingAwards[mode] = { ...campaignAwards(mode),
      [index]: { ...awards, milestones, [speed]: (awards[speed] ?? 0) | earned, first } };
    persistPreferences(true);
  }
}

export function isStoryLevelCompleted(mode: StoryMode, index: number): boolean {
  return getStoryConfig(mode)?.levels[index]?.opensWith === undefined
    ? index < getStoryCheckpoint(mode) : awardSpeed(getStoryAwards(mode, index), 0) !== undefined;
}

export function saveStoryCheckpoint(
  storyMode: StoryMode, levelIndex: number, { second, third, fourth = false, blue = second && third, speed = 'normal', ending }: {
    second: boolean; third: boolean; fourth?: boolean; blue?: boolean; speed?: GameSpeed; ending?: number;
  }
): void {
  const checkpoint = getStoryCheckpoint(storyMode);
  const completed = levelIndex - 1;
  const branch = getStoryConfig(storyMode)?.levels[completed]?.opensWith !== undefined;
  const awards = getStoryAwards(storyMode, completed);
  const earned = 1 | (Number(second) << 1) | (Number(third) << 2) | (Number(fourth) << 3) | (Number(blue) << 4);
  if (branch || speed !== 'normal' || fourth || ending !== undefined || campaignAwards(storyMode)[completed]) {
    const endings = ending === undefined ? awards.endings : [...new Set([...(awards.endings ?? []), ending])];
    const first = [0, 1, 2, 3].map(star => awardSpeed(awards, star) ?? (earned & (1 << star) ? speed : null));
    pendingAwards[storyMode] = { ...campaignAwards(storyMode),
      [completed]: { ...awards, [speed]: (awards[speed] ?? 0) | earned, first, endings } };
  }
  if (branch) {
    persistPreferences(true);
    return;
  }
  const missingKey = missingSecondStarKeys[storyMode];
  if (second) {
    pendingStoryStars[missingKey] = getStoryStarIndices(missingKey).filter(index => index !== completed);
  } else if (levelIndex > checkpoint) {
    pendingStoryStars[missingKey] = [...getStoryStarIndices(missingKey), completed];
  }
  if (third) {
    const key = thirdStarKeys[storyMode];
    pendingStoryStars[key] = [...new Set([...getStoryStarIndices(key), completed])];
    if (blue) {
      const blueKey = blueThirdStarKeys[storyMode];
      pendingStoryStars[blueKey] = [...new Set([...getStoryStarIndices(blueKey), completed])];
    }
  }
  pendingStoryCheckpoints[storyMode] = Math.max(checkpoint, levelIndex);
  persistPreferences(true);
}
const pendingStoryRuns: Partial<Record<StoryMode, StoryRunProgress>> = {};

export function getStoryRunProgress(mode: StoryMode): StoryRunProgress {
  if (pendingStoryRuns[mode]) return pendingStoryRuns[mode];
  try {
    const saved = readStoredPreferences().storyRuns;
    if (validStoryRuns(saved)) return saved[mode] ?? { stars: 0 };
  } catch { /* Preferences are optional when storage is unavailable. */ }
  return { stars: 0 };
}

export function saveStoryRun(mode: StoryMode, run?: StoryRun, stars = 0): void {
  pendingStoryRuns[mode] = { stars: getStoryRunProgress(mode).stars | stars, run };
  persistPreferences(true);
}

export function startStoryRun(mode: StoryMode): StoryRun {
  const withoutLives = getPreferences().storyWithoutLives;
  const run = { level: 0, lives: withoutLives ? 0 : 1, withoutLives, lifeLost: false, allThirdStars: true };
  saveStoryRun(mode, run);
  return run;
}

export function resetStoryProgress(storyMode: StoryMode): void {
  pendingStoryRuns[storyMode] = { stars: 0 };
  pendingStoryCheckpoints[storyMode] = 0;
  pendingAwards[storyMode] = {};
  pendingStoryStars[thirdStarKeys[storyMode]] = [];
  pendingStoryStars[blueThirdStarKeys[storyMode]] = [];
  pendingStoryStars[missingSecondStarKeys[storyMode]] = [];
  persistPreferences(true);
}
export function savePreferences(next: { language: Language; vibration: boolean; storyWithoutLives?: boolean; tileStyle?: TileStyle; gameSpeed?: GameSpeed; mode?: Mode }): void {
  if (next.mode) mode = next.mode;
  languageChosen = true;
  language = next.language;
  const cancelVibration = vibration && !next.vibration;
  vibration = next.vibration;
  storyWithoutLives = next.storyWithoutLives ?? storyWithoutLives;
  tileStyle = next.tileStyle ?? tileStyle;
  gameSpeed = next.gameSpeed ?? gameSpeed;
  document.documentElement.lang = language;
  persistPreferences();
  if (cancelVibration) requestVibration('cancel');
}
export function getCampaignPromoCode(): string | undefined {
  try {
    const code = readStoredPreferences().campaignPromoCode;
    if (typeof code === 'string' && promoCodePattern.test(code)) return code;
  } catch { /* Preferences are optional when storage is unavailable. */ }
}
export function saveCampaignPromoCode(code: string): boolean {
  return persistPreferences(true, code);
}
const pendingAchievements: Record<string, boolean> = {};

export function getStoryAchievements(): Record<string, boolean> {
  let saved: unknown;
  try { saved = readStoredPreferences().storyAchievements; } catch { /* Storage may be unavailable. */ }
  const entries = saved && typeof saved === 'object' && !Array.isArray(saved) ? Object.entries(saved) : [];
  return { ...Object.fromEntries(entries.filter(([, unread]) => typeof unread === 'boolean')), ...pendingAchievements };
}

export function unlockStoryAchievement(id: string): void {
  if (Object.prototype.hasOwnProperty.call(getStoryAchievements(), id)) return;
  pendingAchievements[id] = true;
  persistPreferences(true);
}

export function markStoryAchievementsSeen(ids: string[]): void {
  const achievements = getStoryAchievements();
  const unread = ids.filter(id => achievements[id] === true);
  if (!unread.length) return;
  for (const id of unread) pendingAchievements[id] = false;
  persistPreferences(true);
}

function persistPreferences(preserveStoredPreferences = false, campaignPromoCode = getCampaignPromoCode()): boolean {
  // Installed Android wrappers only accept the original mode names in backups.
  const storedMode = mode === 'story-large'
    ? { mode: 'falling', storyMode: true, largeStoryMode: true }
    : { mode: getStartupPreferences().mode };
  const checkpoints = Object.fromEntries(
    (Object.entries(storyCheckpointKeys) as [StoryMode, string][]).map(([mode, key]) => [key, getStoryCheckpoint(mode) || undefined])
  );
  try {
    let saved;
    try { saved = readStoredPreferences(); } catch { saved = {}; }
    const storyCheckpoint = Number.isSafeInteger(saved.storyCheckpoint) && saved.storyCheckpoint > 0
      ? saved.storyCheckpoint : undefined;
    const stars = Object.fromEntries(starKeys.map(key => {
      const indices = getStoryStarIndices(key);
      return [key, indices.length ? indices : undefined];
    }));
    const storyRuns = validStoryRuns(saved.storyRuns) ? saved.storyRuns : undefined;
    const storyAchievements = getStoryAchievements();
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify({
      language, vibration, ...storedMode, version: 1, ...(preserveStoredPreferences ? saved : {}),
      storyWithoutLives: storyWithoutLives || undefined,
      tileStyle, gameSpeed: gameSpeed === 'normal' ? undefined : gameSpeed,
      storyAchievements: Object.keys(storyAchievements).length ? storyAchievements : undefined,
      storyAwards: saved.storyAwards || Object.keys(pendingAwards).length ? { ...saved.storyAwards, ...pendingAwards } : undefined,
      storyRuns: storyRuns || Object.keys(pendingStoryRuns).length
        ? { ...storyRuns, ...pendingStoryRuns } : undefined,
      roundCampaignTiles: undefined,
      largeStoryLayoutVersion: 1,
      wittershamLayoutVersion: 1,
      wittershamMeadowVersion: 1,
      storyCheckpoint, campaignPromoCode,
      ...checkpoints,
      ...stars
    }));
    for (const id of Object.keys(pendingAchievements)) delete pendingAchievements[id];
    for (const mode of Object.keys(pendingAwards) as StoryMode[]) delete pendingAwards[mode];
    for (const mode of Object.keys(pendingStoryRuns) as StoryMode[]) delete pendingStoryRuns[mode];
    delete pendingStoryCheckpoints['story-large'];
    delete pendingStoryCheckpoints['shady-souls'];
    delete pendingStoryCheckpoints['bonus-story'];
    for (const key of starKeys) delete pendingStoryStars[key];
  } catch {
    // Pending checkpoints remain available when storage is unavailable.
    notifyDataChanged();
    return false;
  }
  notifyDataChanged();
  return true;
}
document.documentElement.lang = language;
export function t(english: string): string {
  return language === 'ru' ? (russian[english] ?? english) : english;
}
type HapticEvent = 'match' | 'loss' | 'cancel';
function requestVibration(event: HapticEvent): void {
  try {
    // Only the APK advertises this protocol; ordinary browsers must never show a prompt.
    if (typeof window !== 'undefined' && /CoffeeHaptics\/1/.test(navigator.userAgent)) {
      window.prompt('coffee-haptics', event);
      return;
    }
    const pattern = event === 'cancel' ? 0 : event === 'match' ? 25 : [80, 50, 120];
    navigator.vibrate?.(pattern);
  } catch { /* Haptics are optional. */ }
}
export function vibrate(event: 'match' | 'loss'): void {
  if (!vibration || document.hidden) return;
  requestVibration(event);
}
const russian: Record<string, string> = {
  'Competitive mode': 'Соревновательный режим',
  'Story mode': 'Режим истории',
  'Play the whole story': 'Пройти историю целиком',
  'Each level adds one life to the shared supply.': 'Каждый уровень добавляет одну жизнь к общему запасу.',
  'Restart story': 'Начать историю заново',
  'Continue story': 'Продолжить историю',
  'You can continue from the start of the current level.': 'Вы сможете продолжить с начала текущего уровня.',
  'Promo code': 'Промокод',
  'Redeem': 'Активировать',
  'Campaign unlocked.': 'Кампания открыта.',
  'Save replay': 'Сохранить реплей',
  'Share replay link': 'Поделиться ссылкой',
  'Share this long replay as a file.': 'Этой длинной записью можно поделиться файлом.',
  'Download replay': 'Скачать реплей',
  'Replay saved.': 'Реплей сохранён.',
  'Could not save this replay.': 'Не удалось сохранить реплей.',
  'Replay link copied.': 'Ссылка на реплей скопирована.',
  'Replay controls': 'Управление реплеем',
  'Pause replay': 'Пауза',
  'Play replay': 'Продолжить',
  'Restart replay': 'С начала',
  'Previous turn': 'Предыдущий ход',
  'Next turn': 'Следующий ход',
  'Close replay': 'Закрыть реплей',
  'Playback speed': 'Скорость просмотра',
  'Turn': 'Ход',
  'Replays': 'Реплеи',
  'Received replay': 'Чужой реплей',
  'Open replay link': 'Открыть ссылку на реплей',
  'Open replay file': 'Открыть файл реплея',
  'Invalid or incompatible replay.': 'Реплей повреждён или несовместим с этой версией игры.',
  'Unlock this campaign in Settings to watch the replay.': 'Откройте эту кампанию в настройках, чтобы посмотреть реплей.',
  'Replay complete.': 'Реплей завершён.',
  'Delete replay': 'Удалить реплей',
  'Could not delete this replay.': 'Не удалось удалить реплей.',
  'Game speed': 'Скорость игры',
  'Normal': 'Обычная',
  'Thoughtful': 'Вдумчивый',
  'Meditative': 'Медитативный',
  'Applies from the next attempt.': 'Действует со следующей попытки.',
  'Invalid promo code.': 'Неверный промокод.',
  'Could not save campaign access. Try again.': 'Не удалось сохранить доступ к кампании. Попробуйте снова.',
  'Load unlocked campaign': 'Загрузить открытую кампанию',
  'Loading campaign…': 'Загрузка кампании…',
  'Could not load the campaign. Try again.': 'Не удалось загрузить кампанию. Попробуйте снова.',
  'Achievements': 'Достижения',
  'Achievements · New': 'Достижения · Есть новые',
  'No achievements available yet.': 'Пока нет доступных достижений.',
  'Unlocked achievement': 'Получено',
  'Locked achievement': 'Не получено',
  'About the authors': 'Об авторах',
  'Exit': 'Выход',
  'Back': 'Назад',
  'Completed': 'Пройден',
  'Locked': 'Закрыт',
  'Close results': 'Закрыть результаты',
  'Reset progress': 'Сбросить прогресс',
  'Reset all progress for this campaign?': 'Сбросить весь прогресс этой кампании?',
  'Stars': 'Звёзды',
  'Difficulty': 'Сложность',
  'Easy': 'Простой',
  'Normal difficulty': 'Нормальный',
  'Hard': 'Сложный',
  'Very hard': 'Очень сложный',
  'Preparing the board…': 'Готовим поле…',
  'Blue third star': 'Голубая третья звезда',
  'Blue fourth star': 'Голубая четвёртая звезда',
  'Undo move': 'Отменить ход',
  'Shuffle tiles': 'Перемешать',
  'No solvable shuffle found': 'Не удалось найти решаемую раскладку',
  'Show next move': 'Показать следующий ход',
  'Story without lives': 'История без жизней',
  'From the next attempt, you lose if the next row has no room to land.': 'Со следующей попытки вы проигрываете, если очередному ряду не хватает места на поле.',
  'Next': 'Дальше',
  'Start level': 'Начать уровень',
  'Description': 'Описание',
  'Victory conditions': 'Условия победы',
  'Items to deliver': 'Спустите чашки',
  'Tiles to clear': 'Уберите фишки',
  'Use a power-up': 'Примените усилитель',
  'First star': 'Первая звезда',
  'Second star': 'Вторая звезда',
  'Third star': 'Третья звезда',
  'Fourth star': 'Четвёртая звезда',
  'Turns': 'Ходы',
  'Player moves': 'Ходы игрока',
  'Rows fallen': 'Выпало рядов',
  'Taps left': 'Осталось нажатий',
  'Groups': 'Группы',
  'Regenerate': 'Перегенерировать',
  'Enter a group count in this range': 'Введите число групп из этого диапазона',
  'Tiles left': 'Осталось фишек',
  'No groups left': 'Доступных групп больше нет',
  'Clear the entire board.': 'Полностью очистите поле.',
  'Tiles fall down after a clear. No new tiles enter the board.': 'После снятия группы фишки падают вниз. Новые фишки не появляются.',
  'How to earn stars': 'Как получить звёзды',
  'Win the level.': 'Пройдите уровень.',
  'Win without losing a life.': 'Пройдите уровень без потери жизней.',
  'In a level without lives, every win earns the second star.': 'На уровне без жизней вторая звезда даётся за победу.',
  'Win and complete this challenge in the same attempt.': 'Выиграйте и выполните это условие за одну попытку.',
  'Earn the third star without losing a life in that attempt.': 'Получите третью звезду и не потеряйте ни одной жизни в той же попытке.',
  'Earn the second and third stars in the same attempt.': 'Выполните условия второй и третьей звёзд в одной попытке.',
  'In a level without lives, the third star is always blue.': 'На уровне без жизней третья звезда всегда голубая.',
  'Clear this level to reveal the hint.': 'Подсказка откроется после прохождения.',
  'This level has no third-star challenge.': 'На этом уровне нет условия для третьей звезды.',
  'Unavailable on this level.': 'На этом уровне недоступна.',
  'Play again': 'Переиграть',
  'Back to map': 'К карте',
  'View board': 'Посмотреть поле',
  'Without lives, winning earns two stars. The third star requires a separate challenge.': 'В режиме без жизней победа приносит две звезды. Для третьей нужно выполнить отдельное условие.',
  'Close settings': 'Закрыть настройки',
  'Game menu': 'Меню игры',
  'Choose level': 'Выбрать уровень',
  'Resume game': 'Продолжить игру',
  'How to play': 'Как играть',
  'Level rules': 'Правила уровня',
  'Close': 'Закрыть',
  'Controls': 'Управление и правила',
  'Win the level for the first star. Win without losing a life for the second star.': 'Пройдите уровень, чтобы получить первую звезду. Пройдите его без потери жизней, чтобы получить вторую.',
  'Swap neighboring tiles with a swipe or by selecting two tiles. Match three or more in a line to clear their cells. Clear every shaded cell to win.': 'Меняйте соседние фишки местами свайпом или выбором двух фишек. Собирайте линии из трёх и более одинаковых фишек. Для победы очистите все клетки с покрытием.',
  'Use the arrow keys or WASD to move and Enter or Space to select a tile.': 'Перемещайтесь стрелками или WASD. Нажмите Enter или пробел, чтобы выбрать фишку.',
  'Tap a group of two or more matching tiles that touch along an edge. After a clear, the remaining columns move toward the center.': 'Нажмите на группу из двух или более одинаковых фишек, соприкасающихся сторонами. После удаления группы оставшиеся столбцы сдвигаются к центру.',
  'Tap a group of two or more matching tiles that touch along an edge. After a clear, tiles fall and new ones fill the board from above.': 'Нажмите на группу из двух или более одинаковых фишек, соприкасающихся сторонами. После удаления группы фишки падают, а новые заполняют поле сверху.',
  'When the timer runs out, the next refill brings an item from above.': 'Когда заканчивается отсчёт, при ближайшем пополнении поля сверху падает предмет.',
  'Use the arrow keys or WASD to move and Enter or Space to clear a group.': 'Перемещайтесь стрелками или WASD. Нажмите Enter или пробел, чтобы убрать группу.',
  'New rows arrive from above when the timer runs out.': 'Новые ряды падают сверху, когда заканчивается отсчёт.',
  'Drop the next row early with the button below the board or the E key.': 'Чтобы сбросить ряд досрочно, нажмите кнопку под полем или клавишу E (У).',
  'When a new row cannot fit, you spend a life to make room at the top. If you are out of lives, the round ends.': 'Если новый ряд не помещается, тратится жизнь и освобождается место вверху поля. Если жизней нет, партия заканчивается.',
  'The round ends when a new row cannot fit.': 'Партия заканчивается, когда новый ряд не помещается на поле.',
  'Every {rows} new rows restore one life.': 'Каждые {rows} новых рядов восстанавливают одну жизнь.',
  'Clear tiles below an item so it reaches the bottom and is delivered.': 'Убирайте фишки под предметом, чтобы он опустился до нижнего края и засчитался.',
  'Tap horizontal lightning to clear its row.': 'Нажмите на горизонтальную молнию, чтобы очистить её ряд.',
  'Tap vertical lightning to clear its column.': 'Нажмите на вертикальную молнию, чтобы очистить её столбец.',
  'Tap a bomb to clear the surrounding 3 × 3 area.': 'Нажмите на бомбу, чтобы очистить квадрат 3 × 3 вокруг неё.',
  'A bomb hit by another power-up clears a 5 × 5 area. All blasts in the chain happen together.': 'При попадании другого усилителя бомба очищает квадрат 5 × 5. Все взрывы в цепочке происходят одновременно.',
  'Restart level': 'Начать уровень заново',
  'Leaving the game ends the current round.': 'При выходе текущая партия завершится.',
  'Main menu': 'Главное меню',
  "Data restored, but backup setup failed. Choose the folder again in settings.": "Данные восстановлены, но настроить копирование не удалось. Выберите папку заново в настройках.",
  "Save progress after uninstall": "Сохранять прогресс после удаления",
  "Allow storage access when Android asks. Records and settings are saved automatically. After reinstalling, enable this option to restore. The current board is not saved.": "Разрешите доступ к файлам, когда Android попросит. Рекорды и настройки сохраняются автоматически. После переустановки включите эту галочку для восстановления. Текущее игровое поле не сохраняется.",
  "Backup could not be saved. Check free space and turn saving off and on to grant access again.": "Не удалось сохранить копию. Проверьте свободное место; выключите и включите сохранение, чтобы снова разрешить доступ.",
  "Saving was not enabled. Storage access is required.": "Сохранение не включено. Нужно разрешить доступ к файлам.",
  "A saved game was found. Restore records and settings? Current records will be kept. The game will restart.": "Найдена сохранённая игра. Восстановить рекорды и настройки? Текущие рекорды сохранятся. Игра перезапустится.",
  "Data restored, but backup setup failed. Turn saving off and on in settings to try again.": "Данные восстановлены, но копирование настроить не удалось. Выключите и включите сохранение в настройках, чтобы повторить попытку.",
  "Could not enable saving. Check storage access and free space, then try again.": "Не удалось включить сохранение. Проверьте доступ к файлам и свободное место, затем повторите попытку.",
  "Could not turn saving off. Try again.": "Не удалось выключить сохранение. Попробуйте снова.",
  "Save progress to a file": "Сохранять прогресс в файл",
  "Choose a file for this tab. The game updates it as you play. After reopening the game, enable autosave again.": "Выберите файл для этой вкладки. Игра обновляет его по мере прохождения. После повторного открытия игры включите автосохранение снова.",
  "This browser supports manual backups. Download a copy before closing a private window.": "В этом браузере копию можно скачать вручную. Сделайте это перед закрытием приватного окна.",
  "Download a copy": "Скачать копию",
  "Overwrite the selected file with your current progress?": "Перезаписать выбранный файл текущим прогрессом?",
  "Restore from file": "Восстановить из файла",
  "Could not update the backup file. Enable autosave again or download a copy.": "Не удалось обновить файл. Включите автосохранение снова или скачайте копию.",
  "Could not download a backup.": "Не удалось скачать резервную копию.",
  "Replace story progress and settings with this copy? Records will be merged and the game will restart.": "Заменить прогресс сюжета и настройки данными из копии? Рекорды будут объединены, а игра перезапустится.",
  "Could not restore progress from this file.": "Не удалось восстановить прогресс из этого файла.",
  'Set up a backup?': 'Настроить резервное сохранение?',
  'Use a backup from another device or save a new copy of your progress.': 'Восстановите прогресс из файла или создайте новую резервную копию.',
  'Continue without a file': 'Продолжить без файла',
  'Create a backup file': 'Создать файл сохранения',
  'Set up automatic backups': 'Настроить автосохранение',
  'Open and connect a save file': 'Открыть и подключить файл сохранения',
  'Reconnect save file': 'Подключить файл заново',
  'The game updates the selected file as you play. Reconnect it if the browser asks for access again.': 'Игра обновляет выбранный файл. Если браузер отозвал доступ, подключите файл заново.',
  'The backup file could not be remembered. Reconnect it after reopening the game.': 'Не удалось запомнить файл. После перезапуска выберите его заново.',
  "Local backup": "Локальная резервная копия",
  "Backup folder": "Папка резервной копии",
  "Last backup": "Последнее сохранение",
  "No backup saved yet.": "Копия ещё не сохранена.",
  "Backup is not configured.": "Резервное копирование не настроено.",
  "Choose backup folder / restore": "Выбрать папку / восстановить",
  "Choose or create Documents/CoffeeMatch on your phone. Records and settings are saved automatically. After reinstalling, choose the same folder to restore. The current board is not saved.": "Выберите или создайте папку Documents/CoffeeMatch на телефоне. Рекорды и настройки сохраняются автоматически. После переустановки выберите эту же папку для восстановления. Текущее игровое поле не сохраняется.",
  "Restore records and settings from this folder? Current records will be kept. The game will restart.": "Восстановить рекорды и настройки из этой папки? Текущие рекорды сохранятся. Игра перезапустится.",
  "Backup failed. Check folder access and free space; choose the folder again if needed.": "Не удалось сохранить копию. Проверьте доступ к папке и свободное место; при необходимости выберите папку заново.",
  "Could not configure backup. Check the folder and try again.": "Не удалось настроить копирование. Проверьте папку и попробуйте снова.",
  'Version': 'Версия',
  'local build': 'локальная сборка',
  'Update game': 'Обновить игру',
  'Check for updates': 'Проверить обновления',
  'Check for game and Android app updates. A game update restarts the current round.': 'Проверить обновления игры и Android-приложения. Обновление игры перезапустит текущую партию.',
  'Could not check for an Android app update.': 'Не удалось проверить обновление Android-приложения.',
  'The game is up to date.': 'У игры актуальная версия.',
  'Could not update the game. Check your connection and try again.': 'Не удалось обновить игру. Проверьте подключение и попробуйте снова.',
  'Download the latest version from GitHub Pages. The game will restart; scores and settings are kept.': 'Загрузить свежую версию с GitHub Pages. Игра перезапустится; рекорды и настройки сохранятся.',
  'Checking and downloading update…': 'Проверяем и загружаем обновление…',
  'The latest version is already installed.': 'Уже установлена актуальная версия.',
  'Restarting…': 'Перезапуск…',
  'Update failed. Check your connection and try again.': 'Не удалось обновить игру. Проверьте интернет и попробуйте снова.',

  "Board cleared · Top 10": "Поле очищено · Топ-10",
  "Time": "Время",
  "Cleared": "Очищено",
  "Match lines of 3 to clear every cell's pale background.": "Собирайте линии от 3, чтобы очистить светлый фон каждой клетки.",
  "Continue": "Продолжить",
  "New game": "Новая игра",
  "FREE PLAY": "СВОБОДНАЯ ИГРА",
  "Choose game mode": "Выберите режим игры",
  "Falling pieces": "Падающие ряды",
  "Level": "Уровень",
  "Tiles cleared": "Фишек убрано",
  "Items delivered": "Предметов собрано",
  "Buffs used": "Бафы",
  "Tap the lightning tile to clear its row": "Нажмите на молнию, чтобы очистить её ряд",
  "Tap lightning to clear its row or column": "Нажмите на молнию, чтобы очистить её ряд или столбец",
  "Lightning clears lines · Bombs clear nearby tiles": "Молнии очищают ряды и столбцы · Бомбы убирают соседние фишки",
  "Clear tiles beneath items to deliver them": "Убирайте фишки под предметами",
  "Tap connected groups of 2+ before the next row arrives.": "Убирайте группы от 2 фишек до появления нового ряда.",
  "Match three": "Три в ряд",
  "Swap tiles to make lines of 3.": "Меняйте фишки местами, собирая линии от 3.",
  "You can change the mode in settings.": "Режим можно изменить в настройках.",
  "Settings": "Настройки",
  "Game mode": "Режим игры",
  "Swap tiles to make lines of 3. New tiles refill the board.": "Собирайте линии от 3 фишек. Поле заполняется новыми фишками.",
  "Tap connected groups of 2+. Columns gather in the center. Clear space before the next row arrives.": "Убирайте группы от 2 фишек. Столбцы сдвигаются к центру. Освобождайте место для нового ряда.",
  "Changing mode ends the current round.": "Смена режима завершает текущую партию.",
  "Language": "Язык",
  "Coffee bean style": "Стиль кофейных зёрен",
  "Coffee beans": "Кофейные зёрна",
  "Coffee beans in circles": "Кофейные зёрна в кружочках",
  "Vibration": "Вибрация",
  "Light feedback for matches, stronger feedback on game over.": "Лёгкий отклик при удалении фишек, более заметный при проигрыше.",
  "Game over · Top 10": "Игра окончена · Топ-10",
  "Best results on this device. Your result is highlighted.": "Лучшие результаты на этом устройстве. Ваш результат выделен.",
  "Rows": "Ряды",
  "Score": "Очки",
  "Date / time": "Дата / время",
  "Start again": "Начать заново",
  "This result could not be saved on this device.": "Не удалось сохранить результат на этом устройстве.",
  "Drop next row ↓": "Сбросить ряд ↓",
  "FALLING ROWS": "ПАДАЮЩИЕ РЯДЫ",
  "Restart": "Заново",
  "Resume": "Продолжить",
  "Pause": "Пауза",
  "Board full": "Поле заполнено",
  "Board full · Restart to try again": "Поле заполнено · Начните заново",
  "Settling…": "Фишки перемещаются…",
  "Choose which way to send the rider": "Выберите направление для всадника",
  "Nearly full! Clear space for the next row": "Поле почти заполнено! Освободите место",
  "Tap groups of 2+ · Empty columns move to center": "Группы от 2 фишек · Столбцы сдвигаются к центру",
  "Tap groups of 2+": "Нажимайте на группы от двух фишек",
  "FREE PLAY · Settings": "ИГРА · Настройки",
  "Swipe or tap two tiles · Arrows + Space": "Свайп или две фишки · Стрелки + Пробел",
  "Try a swap that makes a line of 3": "Соберите линию от 3 фишек",
  "Match!": "Совпадение!",
  "No moves · Shuffling…": "Нет ходов · Перемешиваем…",
  "Board shuffled · Keep playing": "Поле перемешано · Продолжайте",
  "Swipe or tap two tiles · Shift + Arrow swaps": "Свайп или две фишки · Shift + Стрелка — обмен",
  "Resolving…": "Обработка…",
  "Board error. Reload to try again.": "Ошибка поля. Перезагрузите игру.",
  "Match-3 Demo": "Три в ряд",
  "Loading...": "Загрузка…",
  "Loading failed. Tap to reload.": "Ошибка загрузки. Нажмите для повтора.",
  "Ready!": "Готово!",
  "Moves": "Ходы",
  "Next row": "Следующий ряд",
  "Next item": "Следующий предмет",
  "Item ready for the next refill": "Предмет появится при пополнении поля",
  "Cascade": "Каскад",
  "Paused · Escape to resume": "Пауза · Escape — продолжить",
};
