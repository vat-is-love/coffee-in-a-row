import { bonusStoryAsset, promoCodePattern } from './promoCode';
import { loadStory, type StoryConfig } from './story';
import { prepareStoryTileImages } from '../render/storyIcons';

type CampaignPackage = { story: StoryConfig; source: string };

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
    const url = URL.createObjectURL(new Blob([payload.source], { type: 'text/javascript' }));
    try {
      const { default: rules, challenges, compatibleReplayRevision } = await import(/* @vite-ignore */ url) as {
        default: StoryConfig['rules']; challenges?: StoryConfig['challenges']; compatibleReplayRevision?: string;
      };
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload.source));
      const replayRevision = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      config = { ...payload.story, rules, challenges, replayRevision, compatibleReplayRevision };
    } finally {
      URL.revokeObjectURL(url);
    }
  } else {
    config = payload;
  }
  loadStory(config);
  await prepareStoryTileImages(config.levels.flatMap(level => level.tileImages ?? []));
  return config;
}
