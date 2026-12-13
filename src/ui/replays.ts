import { getStoryConfig, storyLevelNumber, type StoryConfig } from '../game/levels/story';
import { match3Level } from '../game/levels/match3';
import { fallingLevel } from '../game/logic/falling';
import { isGameSpeed, t, type GameSpeed, type Mode } from './preferences';

// Bump the format when engine changes make recorded turns incompatible.
const replayVersion = 1;
const maxFileBytes = 4 * 1024 * 1024;
const maxLinkLength = 16000;
const replayKey = 'coffee-story-replays';
export const replayHash = '#replay=';

// Falling rows use -1 for a drop -2 for a puzzle shuffle, and -3 for a story ability. Classic swaps use flags for direction.
export type ReplayTurn = [time: number, row: number, col: number, flags: number];
export const swapDirections = [[-1, 0], [0, 1], [1, 0], [0, -1]] as const;
export type GameReplay = {
  version: number;
  campaign: Mode;
  level: number;
  revision: string;
  seed: number;
  speed: GameSpeed;
  withoutLives: boolean;
  runLives?: number;
  turns: ReplayTurn[];
  outcome: 'won' | 'lost';
  end: string;
  durationMs?: number;
  ending?: number;
  endingStar?: true;
  milestoneStar?: true;
};
export type ReplayOptions = { replay: GameReplay };
type SavedReplay = { replay: GameReplay; received: boolean };

export function replayFingerprint(value: unknown): string {
  let hash = 2166136261;
  const serialized = JSON.stringify(value);
  for (let index = 0; index < serialized.length; index++) {
    hash = Math.imul(hash ^ serialized.charCodeAt(index), 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function replayRevision(config: StoryConfig, level: number): string {
  const stage = config.levels[level];
  const revisionStage = stage?.tileImages || stage?.columnTargetImage || stage?.goalPopupSize || stage?.goalPopupDurationMs ? { ...stage } : stage;
  if (revisionStage !== stage && revisionStage) {
    delete revisionStage.tileImages;
    delete revisionStage.columnTargetImage;
    delete revisionStage.goalPopupSize;
    delete revisionStage.goalPopupDurationMs;
  }
  return replayFingerprint([revisionStage, config.thirdStar, config.withoutLives, config.levelReplayRevisions?.[level] ?? config.replayRevision]);
}

export function storyReplayLevel(config: StoryConfig, replay: GameReplay): number | undefined {
  const matches = (level: number) => {
    if (!config.levels[level]) return false;
    if (replayRevision(config, level) === replay.revision) return true;
    const compatible = config.compatibleLevelReplayRevisions?.[level];
    return compatible
      ? replayRevision({ ...config, levelReplayRevisions: { [level]: compatible } }, level) === replay.revision
      : !!config.compatibleReplayRevision &&
        replayRevision({ ...config, replayRevision: config.compatibleReplayRevision }, level) === replay.revision;
  };
  if (matches(replay.level)) return replay.level;
  // The Wittersham finale moved back one slot when the extra camp was removed.
  if (replay.campaign === 'bonus-story' && replay.level === 12 && matches(11)) return 11;
}

export function competitiveReplayRevision(mode: Mode): string | undefined {
  if (mode === 'classic' || mode === 'falling' || mode === 'zen') {
    return replayFingerprint([mode, mode === 'classic' ? match3Level : fallingLevel]);
  }
}

export function startReplay(campaign: Mode, level: number, revision: string, seed: number, speed: GameSpeed, withoutLives = false): GameReplay {
  return { version: replayVersion, campaign, level, revision,
    seed, speed, withoutLives, turns: [], outcome: 'lost', end: '' };
}

export function parseReplay(raw: string): GameReplay {
  if (raw.length > maxFileBytes) throw new Error('Replay too large');
  const replay = JSON.parse(raw) as GameReplay;
  const uint = (n: number, max: number) => Number.isSafeInteger(n) && n >= 0 && n <= max;
  if (!replay || replay.version !== replayVersion || !['story-large', 'shady-souls', 'bonus-story', 'classic', 'falling', 'zen'].includes(replay.campaign) ||
      !uint(replay.level, 10000) || typeof replay.revision !== 'string' || !/^[a-f0-9]{8}$/.test(replay.revision) || !uint(replay.seed, 0xffffffff) ||
      !isGameSpeed(replay.speed) || typeof replay.withoutLives !== 'boolean' || !Array.isArray(replay.turns) ||
      !['won', 'lost'].includes(replay.outcome) || typeof replay.end !== 'string' || !/^[a-f0-9]{8}$/.test(replay.end) || !replay.turns.length) {
    throw new Error('Invalid replay');
  }
  const classic = replay.campaign === 'classic';
  const story = ['story-large', 'shady-souls', 'bonus-story'].includes(replay.campaign);
  if ((replay.runLives !== undefined && (!story || !uint(replay.runLives, replay.level + 1) ||
        (replay.withoutLives && replay.runLives !== 0))) ||
      (replay.ending !== undefined && (!story || replay.outcome !== 'won' || !uint(replay.ending, 255))) ||
      (replay.endingStar !== undefined && (replay.endingStar !== true || replay.ending === undefined)) ||
      (replay.milestoneStar !== undefined && (!story || replay.outcome !== 'won' || replay.milestoneStar !== true))) {
    throw new Error('Invalid replay ending');
  }
  if (classic && (replay.outcome !== 'won' || !uint(replay.durationMs!, 0xffffffff))) throw new Error('Invalid classic result');
  let previous = 0;
  for (const turn of replay.turns) {
    if (!Array.isArray(turn) || turn.length !== 4 || !uint(turn[0], 0xffffffff) || turn[0] < previous ||
        !uint(turn[2], 255) || !uint(turn[3], 3) ||
        (turn[1] === -1 && !classic ? turn[2] !== 0 || turn[3] !== 0 :
          turn[1] === -2 && story ? turn[2] > 1 || turn[3] !== 0 :
          turn[1] === -3 && story ? turn[2] > 3 || turn[3] !== 0 : !uint(turn[1], 255))) throw new Error('Invalid turn');
    previous = turn[0];
  }
  if (classic && replay.durationMs! < previous) throw new Error('Invalid classic duration');
  const { version, campaign, level, revision, seed, speed, withoutLives, turns, outcome, end, durationMs, ending, endingStar, milestoneStar, runLives } = replay;
  return { version, campaign, level, revision, seed, speed, withoutLives, turns, outcome, end, ...(classic ? { durationMs } : {}),
    ...(runLives === undefined ? {} : { runLives }), ...(ending === undefined ? {} : { ending, endingStar }), ...(milestoneStar ? { milestoneStar } : {}) };
}

export async function replayFromHash(hash: string): Promise<GameReplay> {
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

export function savedReplays(): SavedReplay[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(replayKey) ?? '[]');
    return Array.isArray(stored) ? stored.flatMap(entry => {
      try { return [{ replay: parseReplay(JSON.stringify(entry)), received: entry.received === true }]; } catch { return []; }
    }) : [];
  } catch { return []; }
}

function writeReplays(entries: SavedReplay[]): void {
  localStorage.setItem(replayKey, JSON.stringify(entries.map(({ replay, received }) =>
    received ? { ...replay, received: true } : replay)));
}

export function saveReplay(replay: GameReplay, received = false): void {
  const raw = JSON.stringify(replay);
  const normalized = parseReplay(raw);
  const key = JSON.stringify(normalized);
  const saved = savedReplays();
  const existing = saved.find(entry => JSON.stringify(entry.replay) === key);
  if (existing) {
    if (existing.received && !received) {
      existing.received = false;
      writeReplays(saved);
    }
  } else {
    writeReplays([{ replay: normalized, received }, ...saved]);
  }
}

export function removeSavedReplay(replay: GameReplay): void {
  const raw = JSON.stringify(replay);
  writeReplays(savedReplays().filter(entry => JSON.stringify(entry.replay) !== raw));
}

function button(label: string, action: () => void, parent: HTMLElement, iconPath?: string): HTMLButtonElement {
  const control = document.createElement('button');
  control.type = 'button';
  const text = t(label);
  if (iconPath) {
    control.setAttribute('aria-label', text);
    control.title = text;
    control.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none"
      stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${iconPath}"/></svg>`;
  } else {
    control.textContent = text;
  }
  control.addEventListener('click', action);
  parent.append(control);
  return control;
}

export function replayActions(replay: GameReplay, allowSave = true): HTMLElement {
  const actions = document.createElement('div');
  actions.className = 'settings-actions replay-actions';
  const raw = JSON.stringify(replay);
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  if (allowSave) button('Save replay', () => {
    try {
      saveReplay(replay);
      status.textContent = t('Replay saved.');
    } catch { status.textContent = t('Could not save this replay.'); }
  }, actions, 'M4 3h13l4 4v13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z M7 3v6h9V3 M7 21v-8h10v8');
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
  }, actions, allowSave ? 'M12 16V3m-4 4 4-4 4 4 M7 11H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-2' : undefined);
  share.disabled = true;
  const download = button('Download replay', () => {
    const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
    const download = document.createElement('a');
    download.href = url;
    const mode = replay.campaign;
    const config = mode === 'classic' || mode === 'falling' || mode === 'zen' ? undefined : getStoryConfig(mode);
    const index = (config && storyReplayLevel(config, replay)) ?? replay.level;
    download.download = `coffee-replay-${storyLevelNumber(config?.levels[index], index)}.coffee-replay`;
    download.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, actions);
  download.hidden = true;
  actions.append(status);
  const useFile = () => {
    share.hidden = true;
    download.hidden = false;
    status.textContent = t('Share this long replay as a file.');
  };
  void fittingReplayLink(raw).then(url => {
    link = url;
    if (url) share.disabled = false;
    else useFile();
  }).catch(useFile);
  return actions;
}

export function replayControls(actions: { toggle: () => void; first: () => void; previous: () => void;
  next: () => void; speed: (rate: number) => void; close: () => void }) {
  const bar = document.createElement('nav');
  bar.className = 'replay-controls';
  bar.setAttribute('aria-label', t('Replay controls'));
  const toggle = button('Pause replay', actions.toggle, bar);
  const first = button('Restart replay', actions.first, bar);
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
    get height() { return bar.offsetHeight; },
    remove: () => bar.remove(),
    update(index: number, count: number, paused: boolean, rate: number, busy: boolean, message = '') {
      toggle.textContent = t(paused ? 'Play replay' : 'Pause replay');
      toggle.disabled = index === count || !!message;
      first.disabled = busy;
      previous.disabled = busy || index === 0;
      next.disabled = busy || index === count || !!message;
      speed.value = String(rate);
      status.textContent = message || `${t('Turn')} ${index} / ${count}`;
    }
  };
}
