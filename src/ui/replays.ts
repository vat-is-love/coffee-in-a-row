import type { StoryConfig, StoryMode } from '../game/levels/story';
import { isGameSpeed, t, type GameSpeed } from './preferences';

// Bump the format when engine changes make recorded turns incompatible.
const replayVersion = 1;
const maxFileBytes = 4 * 1024 * 1024;
const maxLinkLength = 16000;
const replayKey = 'coffee-story-replays';
export const replayHash = '#replay=';

// A negative row records a timed or manually triggered drop.
export type ReplayTurn = [time: number, row: number, col: number, flags: number];
export type StoryReplay = {
  version: number;
  campaign: StoryMode;
  level: number;
  revision: string;
  seed: number;
  speed: GameSpeed;
  withoutLives: boolean;
  turns: ReplayTurn[];
  outcome: 'won' | 'lost';
  end: string;
};

export function replayFingerprint(value: unknown): string {
  let hash = 2166136261;
  const serialized = JSON.stringify(value);
  for (let index = 0; index < serialized.length; index++) {
    hash = Math.imul(hash ^ serialized.charCodeAt(index), 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function replayRevision(config: StoryConfig, level: number): string {
  return replayFingerprint([config.levels[level], config.thirdStar, config.withoutLives, config.replayRevision]);
}

export function startReplay(campaign: StoryMode, config: StoryConfig, level: number, seed: number, speed: GameSpeed, withoutLives: boolean): StoryReplay {
  return { version: replayVersion, campaign, level, revision: replayRevision(config, level),
    seed, speed, withoutLives, turns: [], outcome: 'lost', end: '' };
}

export function parseReplay(raw: string): StoryReplay {
  if (raw.length > maxFileBytes) throw new Error('Replay too large');
  const replay = JSON.parse(raw) as StoryReplay;
  const uint = (n: number, max: number) => Number.isSafeInteger(n) && n >= 0 && n <= max;
  if (!replay || replay.version !== replayVersion || !['story-large', 'shady-souls', 'bonus-story'].includes(replay.campaign) ||
      !uint(replay.level, 10000) || typeof replay.revision !== 'string' || !/^[a-f0-9]{8}$/.test(replay.revision) || !uint(replay.seed, 0xffffffff) ||
      !isGameSpeed(replay.speed) || typeof replay.withoutLives !== 'boolean' || !Array.isArray(replay.turns) ||
      !['won', 'lost'].includes(replay.outcome) || typeof replay.end !== 'string' || !/^[a-f0-9]{8}$/.test(replay.end) || !replay.turns.length) {
    throw new Error('Invalid replay');
  }
  let previous = 0;
  for (const turn of replay.turns) {
    if (!Array.isArray(turn) || turn.length !== 4 || !uint(turn[0], 0xffffffff) || turn[0] < previous ||
        !uint(turn[2], 255) || !uint(turn[3], 3) ||
        (turn[1] === -1 ? turn[2] !== 0 || turn[3] !== 0 : !uint(turn[1], 255))) throw new Error('Invalid turn');
    previous = turn[0];
  }
  const { version, campaign, level, revision, seed, speed, withoutLives, turns, outcome, end } = replay;
  return { version, campaign, level, revision, seed, speed, withoutLives, turns, outcome, end };
}

export async function replayFromHash(hash: string): Promise<StoryReplay> {
  if (!hash.startsWith(replayHash) || hash.length > maxLinkLength) throw new Error('Invalid replay link');
  const payload = hash.slice(replayHash.length);
  const zipped = payload.startsWith('.');
  const binary = atob((zipped ? payload.slice(1) : payload).replaceAll('-', '+').replaceAll('_', '/'));
  if (!zipped) return parseReplay(binary);
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return parseReplay(await new Response(stream).text());
}

function replayLink(binary: string, zipped = false): URL {
  const url = new URL(location.href);
  url.hash = replayHash + (zipped ? '.' : '') + btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  return url;
}

async function fittingReplayLink(raw: string): Promise<string | undefined> {
  // Compress before the user clicks so the share sheet can open in their click handler.
  if (raw.length > maxFileBytes) return;
  if (raw.length < 2000 || typeof CompressionStream === 'undefined') {
    const url = replayLink(raw);
    return url.hash.length <= maxLinkLength ? url.href : undefined;
  }
  const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  if (bytes.length * 4 / 3 > maxLinkLength) return;
  const url = replayLink(String.fromCharCode(...bytes), true);
  return url.hash.length <= maxLinkLength ? url.href : undefined;
}

export function savedReplays(): StoryReplay[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(replayKey) ?? '[]');
    return Array.isArray(stored) ? stored.flatMap(entry => {
      try { return [parseReplay(JSON.stringify(entry))]; } catch { return []; }
    }) : [];
  } catch { return []; }
}

export function removeSavedReplay(replay: StoryReplay): void {
  const raw = JSON.stringify(replay);
  localStorage.setItem(replayKey, JSON.stringify(savedReplays().filter(other => JSON.stringify(other) !== raw)));
}

function button(label: string, action: () => void, parent: HTMLElement): HTMLButtonElement {
  const control = document.createElement('button');
  control.type = 'button';
  control.textContent = t(label);
  control.addEventListener('click', action);
  parent.append(control);
  return control;
}

export function replayActions(replay: StoryReplay, allowSave = true): HTMLElement {
  const actions = document.createElement('div');
  actions.className = 'settings-actions replay-actions';
  const raw = JSON.stringify(replay);
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  if (allowSave) button('Save replay', () => {
    try {
      parseReplay(raw);
      const saved = savedReplays();
      if (!saved.some(other => JSON.stringify(other) === raw)) localStorage.setItem(replayKey, JSON.stringify([replay, ...saved]));
      status.textContent = t('Replay saved.');
    } catch { status.textContent = t('Could not save this replay.'); }
  }, actions);
  let link: string | undefined;
  const share = button('Share replay link', async () => {
    if (!link) return;
    if (navigator.share) {
      try { await navigator.share({ url: link }); return; }
      catch (error) { if (error instanceof DOMException && error.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(link);
      status.textContent = t('Replay link copied.');
    } catch {
      const field = document.createElement('input');
      field.readOnly = true;
      field.value = link;
      field.setAttribute('aria-label', t('Share replay link'));
      status.replaceChildren(field);
      field.select();
    }
  }, actions);
  share.disabled = true;
  const useFile = () => { share.hidden = true; status.textContent = t('Share this long replay as a file.'); };
  void fittingReplayLink(raw).then(url => {
    link = url;
    if (url) share.disabled = false;
    else useFile();
  }).catch(useFile);
  button('Download replay', () => {
    const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
    const download = document.createElement('a');
    download.href = url;
    download.download = `coffee-replay-${replay.level + 1}.coffee-replay`;
    download.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, actions);
  actions.append(status);
  return actions;
}

export function replayControls(actions: { toggle: () => void; first: () => void; previous: () => void;
  next: () => void; speed: (rate: number) => void; close: () => void }) {
  const bar = document.createElement('nav');
  bar.className = 'replay-controls';
  bar.setAttribute('aria-label', t('Replay controls'));
  const toggle = button('Pause replay', actions.toggle, bar);
  button('Restart replay', actions.first, bar);
  const previous = button('Previous turn', actions.previous, bar);
  const next = button('Next turn', actions.next, bar);
  const speed = document.createElement('select');
  speed.setAttribute('aria-label', t('Playback speed'));
  for (const rate of [1, 2, 4]) speed.add(new Option(`×${rate}`, String(rate)));
  speed.addEventListener('change', () => actions.speed(Number(speed.value)));
  bar.append(speed);
  button('Close replay', actions.close, bar);
  const status = document.createElement('output');
  bar.append(status);
  document.body.append(bar);
  return {
    remove: () => bar.remove(),
    update(index: number, count: number, paused: boolean, rate: number, message = '') {
      toggle.textContent = t(paused ? 'Play replay' : 'Pause replay');
      toggle.disabled = index === count || !!message;
      previous.disabled = index === 0;
      next.disabled = index === count || !!message;
      speed.value = String(rate);
      status.textContent = message || `${t('Turn')} ${index} / ${count}`;
    }
  };
}
