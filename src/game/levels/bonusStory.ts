import { bonusStoryAsset, promoCodePattern } from './promoCode';
import { loadStory, type StoryConfig } from './story';
import type { StoryRuleFactory } from './storyRule';
import { prepareStoryTileImages } from '../render/storyIcons';

type CampaignPackage = { story: StoryConfig; source: string; levels?: string[] };
type CampaignLevel = StoryConfig['levels'][number] & { rule: string };

async function importSource<T>(source: string): Promise<T> {
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  try {
    return await import(/* @vite-ignore */ url) as T;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function sourceRevision(source: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function loadBonusStory(code: string): Promise<StoryConfig> {
  if (!promoCodePattern.test(code)) throw new DOMException('Invalid code', 'OperationError');
  const bytes = Uint8Array.from(code.match(/../g)!, pair => parseInt(pair, 16));
  const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['decrypt']);
  const response = await fetch(new URL(import.meta.env.BASE_URL + bonusStoryAsset, document.baseURI), {
    signal: AbortSignal.timeout?.(10000)
  });
  if (!response.ok || response.headers.get('content-type')?.includes('text/html')) throw Error('Campaign unavailable');
  const encrypted = await response.arrayBuffer();
  if (encrypted.byteLength < 28) throw Error('Invalid campaign package');
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: encrypted.slice(0, 12) }, key, encrypted.slice(12));
  const payload = JSON.parse(new TextDecoder().decode(plaintext)) as CampaignPackage | StoryConfig;
  let config: StoryConfig;
  if ('story' in payload) {
    const { default: baseRules, challenges, compatibleReplayRevision } = await importSource<{
      default?: StoryConfig['rules']; challenges?: StoryConfig['challenges']; compatibleReplayRevision?: string;
    }>(payload.source);
    const rules = { ...baseRules };
    const levels = [...payload.story.levels];
    const levelReplayRevisions: Record<number, string> = {};
    const compatibleLevelReplayRevisions: Record<number, string> = {};
    const branches: (() => void)[] = [];
    const addLevel = (level: CampaignLevel, rule: StoryRuleFactory, revision: string, compatible?: string) => {
      if (Object.prototype.hasOwnProperty.call(rules, level.rule) && rules[level.rule] !== rule) {
        throw Error('Duplicate campaign rule');
      }
      rules[level.rule] = rule;
      levelReplayRevisions[levels.length] = revision;
      if (compatible) compatibleLevelReplayRevisions[levels.length] = compatible;
      levels.push(level);
    };
    for (const source of payload.levels ?? []) {
      const { level: definition, default: rule, variants, compatibleReplayRevision: compatible } = await importSource<{
        level: CampaignLevel | CampaignLevel[] | ((levels: readonly StoryConfig['levels'][number][]) => CampaignLevel);
        default: StoryRuleFactory;
        compatibleReplayRevision?: string;
        variants?: (levels: readonly StoryConfig['levels'][number][]) => { level: CampaignLevel; rule: StoryRuleFactory }[];
      }>(source);
      const definitionLevels = typeof definition === 'function' ? [definition(levels)] : [definition].flat();
      const revision = await sourceRevision(source);
      for (const level of definitionLevels) addLevel(level, rule, revision, compatible);
      if (variants) branches.push(() => {
        for (const branch of variants(levels)) addLevel(branch.level, branch.rule, revision);
      });
    }
    branches.forEach(addBranches => addBranches());
    config = { ...payload.story, levels, rules, challenges, replayRevision: await sourceRevision(payload.source),
      levelReplayRevisions, compatibleLevelReplayRevisions, compatibleReplayRevision };
  } else {
    config = payload;
  }
  loadStory(config);
  await prepareStoryTileImages([
    ...config.levels.flatMap(({ tileImages, columnTargetImage }) =>
      columnTargetImage ? [...(tileImages ?? []), columnTargetImage] : tileImages ?? []),
    ...Object.values(config.levelIconImages ?? {}).flatMap(icons => Object.values(icons))
  ]);
  return config;
}
