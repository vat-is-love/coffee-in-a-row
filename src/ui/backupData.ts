import { validStoryRuns } from './storyRun';
import { promoCodePattern } from '../game/levels/promoCode';

/** Only durable game data is backed up; cached assets and diagnostic logs are excluded. */
export const BACKUP_KEYS = ['coffee-preferences', 'coffee-falling-records', 'coffee-classic-records'] as const;
type RecordEntry = { score: number; rows: number; playedAt: number; durationMs?: number; zen?: true; speed?: string };
export interface Backup {
  format: 'coffee-match-backup'; version: 1; savedAt: number;
  data: Record<string, string>;
}
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const uint = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const speeds = ['normal', 'thoughtful', 'meditative'];
const validAwards = (value: unknown) => object(value) && Object.entries(value).every(([campaign, levels]) =>
  ['story-large', 'shady-souls', 'bonus-story'].includes(campaign) && object(levels) &&
  Object.entries(levels).every(([level, awards]) => /^(0|[1-9]\d*)$/.test(level) && object(awards) &&
    Object.entries(awards).every(([speed, mask]) => speed === 'first'
      ? Array.isArray(mask) && mask.length === 4 && mask.every((mark, star) =>
        mark === null || (speeds.includes(mark) && uint(awards[mark]) && (Number(awards[mark]) & (1 << star)) !== 0))
      : speed === 'endings' ? levelIndices(mask)
      : speed === 'milestones' ? uint(mask) && mask <= 0x7fff_ffff
      : speeds.includes(speed) && uint(mask) && mask <= 31)));
const levelIndices = (v: unknown) => Array.isArray(v) && v.every(uint);
function validateData(key: string, raw: string): void {
  const v: unknown = JSON.parse(raw);
  if (key === BACKUP_KEYS[0]) {
    if (!object(v) || (v.version !== undefined && v.version !== 1) ||
      !['ru', 'en'].includes(v.language as string) || typeof v.vibration !== 'boolean' ||
      (v.gameSpeed !== undefined && !speeds.includes(v.gameSpeed as string)) ||
      (v.storyRuns !== undefined && !validStoryRuns(v.storyRuns)) ||
      (v.storyAchievements !== undefined && (!object(v.storyAchievements) ||
        !Object.entries(v.storyAchievements).every(([id, unread]) => /^[a-z0-9-]+$/.test(id) && typeof unread === 'boolean'))) ||
      (v.storyAwards !== undefined && !validAwards(v.storyAwards)) ||
      (v.storyWithoutLives !== undefined && typeof v.storyWithoutLives !== 'boolean') ||
      (v.roundCampaignTiles !== undefined && typeof v.roundCampaignTiles !== 'boolean') ||
      (v.mode !== undefined && v.mode !== 'classic' && v.mode !== 'falling') ||
      (v.campaignPromoCode !== undefined && (typeof v.campaignPromoCode !== 'string' || !promoCodePattern.test(v.campaignPromoCode))) ||
      (v.wittershamLayoutVersion !== undefined && v.wittershamLayoutVersion !== 1) ||
      (v.restrictedStoryCheckpoint !== undefined && !uint(v.restrictedStoryCheckpoint)) ||
      (v.restrictedStoryMissingSecondStars !== undefined && !levelIndices(v.restrictedStoryMissingSecondStars)) ||
      (v.restrictedStoryThirdStars !== undefined && !levelIndices(v.restrictedStoryThirdStars)) ||
      (v.restrictedStoryBlueThirdStars !== undefined && !levelIndices(v.restrictedStoryBlueThirdStars)) ||
      (v.storyCheckpoint !== undefined && !uint(v.storyCheckpoint)) ||
      (v.largeStoryCheckpoint !== undefined && !uint(v.largeStoryCheckpoint)) ||
      (v.largeStoryLayoutVersion !== undefined && v.largeStoryLayoutVersion !== 1) ||
      (v.shadySoulsCheckpoint !== undefined && !uint(v.shadySoulsCheckpoint)) ||
      (v.largeStoryMissingSecondStars !== undefined && !levelIndices(v.largeStoryMissingSecondStars)) ||
      (v.shadySoulsMissingSecondStars !== undefined && !levelIndices(v.shadySoulsMissingSecondStars)) ||
      (v.largeStoryThirdStars !== undefined && !levelIndices(v.largeStoryThirdStars)) ||
      (v.shadySoulsThirdStars !== undefined && !levelIndices(v.shadySoulsThirdStars)) ||
      (v.largeStoryBlueThirdStars !== undefined && !levelIndices(v.largeStoryBlueThirdStars)) ||
      (v.shadySoulsBlueThirdStars !== undefined && !levelIndices(v.shadySoulsBlueThirdStars)) ||
      (v.largeStoryMode !== undefined && (v.largeStoryMode !== true || v.storyMode !== true)) ||
      (v.storyMode !== undefined && (v.storyMode !== true || v.mode !== 'falling'))) throw Error('Invalid preferences');
  } else if (!Array.isArray(v) || !v.every(r => object(r) && uint(r.score) && uint(r.rows) &&
    uint(r.playedAt) && r.playedAt <= 8640000000000000 &&
    (r.speed === undefined || speeds.includes(r.speed as string)) &&
    (r.zen === undefined || (key === 'coffee-falling-records' && r.zen === true)) &&
    (r.durationMs === undefined || uint(r.durationMs)) && (key !== BACKUP_KEYS[2] || uint(r.durationMs)))) {
    throw Error('Invalid records');
  }
}
export function parseBackup(raw: string): Backup {
  if (new TextEncoder().encode(raw).length > 4 * 1024 * 1024) throw Error('Backup too large');
  const b: unknown = JSON.parse(raw);
  if (!object(b) || b.format !== 'coffee-match-backup' || b.version !== 1 || !uint(b.savedAt) ||
    !object(b.data) || Object.keys(b.data).some(k => !BACKUP_KEYS.includes(k as typeof BACKUP_KEYS[number]))) throw Error('Invalid backup');
  for (const [key, rawValue] of Object.entries(b.data)) {
    if (typeof rawValue !== 'string') throw Error('Invalid value');
    validateData(key, rawValue);
  }
  return b as unknown as Backup;
}
export function createBackup(storage: Storage): Backup {
  const data: Record<string, string> = {};
  for (const key of BACKUP_KEYS) {
    const raw = storage.getItem(key);
    if (raw !== null) { validateData(key, raw); data[key] = raw; }
  }
  return parseBackup(JSON.stringify({ format: 'coffee-match-backup', version: 1, savedAt: Date.now(), data }));
}
/** Merge records without losing results earned since the backup. Roll back on storage failure. */
export function restoreBackup(storage: Storage, backup: Backup): void {
  const checked = parseBackup(JSON.stringify(backup));
  const before = new Map<string, string | null>();
  const next = new Map<string, string>();
  for (const [key, raw] of Object.entries(checked.data)) {
    const old = storage.getItem(key);
    before.set(key, old);
    if (key === BACKUP_KEYS[0] || old === null) { next.set(key, raw); continue; }
    validateData(key, old);
    const merged = [...JSON.parse(old), ...JSON.parse(raw)] as RecordEntry[];
    const seen = new Set<string>();
    next.set(key, JSON.stringify(merged.filter(r => {
      const id = JSON.stringify([r.score, r.rows, r.playedAt, r.durationMs, r.zen, r.speed]);
      if (seen.has(id)) return false;
      seen.add(id); return true;
    })));
  }
  try {
    for (const [key, raw] of next) {
      storage.setItem(key, raw);
      if (storage.getItem(key) !== raw) throw Error('Storage unavailable');
    }
  } catch (error) {
    for (const [key, raw] of before) {
      try { if (raw === null) storage.removeItem(key); else storage.setItem(key, raw); } catch { /* Preserve what storage permits. */ }
    }
    throw error;
  }
}
