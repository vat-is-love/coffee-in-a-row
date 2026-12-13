import { unlockEligibleStoryAchievements } from './achievements';
import type { StoryRun } from './storyRun';
import { installMenuKeyboard, keyActivates, keyDirection } from './keyboard';
import { backupControls, installBackupControls, offerBackupSetup, refreshBackupStatus } from './backup';
import { keepBackupSetupOpen } from './backupSetup';
import { version as appVersion } from '../../package.json';
import { checkApkUpdate, isAndroidApp, supportsApkUpdates, updateGame } from '../pwa';
import { getStoryConfig, isStoryMode, loadStory, registerBonusStory, storyLevelNumber, storyTitle, victoryEndingStars, type StoryMode } from '../game/levels/story';
import { loadBonusStory } from '../game/levels/bonusStory';
import { t, getCampaignPromoCode, getPreferences, getStoryAwards, getStoryAchievements, markStoryAchievementsSeen, getStoryCheckpoint, getStoryRunProgress, startStoryRun, isStoryLevelCompleted, isGameSpeed, speedMarks, resetStoryProgress, saveCampaignPromoCode, savePreferences, tileStyles, type Language, type Mode } from './preferences';
import type { FallingScene } from '../game/scenes/FallingScene';
import type { GameScene } from '../game/scenes/GameScene';
import { showGameHelp } from './gameHelp';
import { showStoryIntro } from './storyIntro';
import { storyDebugEnabled } from './storyDebug';
import type { Game } from 'phaser';
import { competitiveReplayRevision, storyReplayLevel, parseReplay, removeSavedReplay, replayActions, replayFromHash, replayHash,
  saveReplay, savedReplays, type GameReplay } from './replays';
import { showStoryResult } from './storyResult';
import { storyStars } from './storyStars';

const competitiveTitles = { classic: 'Match three', falling: 'Falling pieces', zen: 'Zen Mode' } as const;

export function installSettings(game: Game): void {
  const host = document.getElementById('game-container')!;
  host.tabIndex = -1;
  const screen = document.createElement('main');
  screen.className = 'menu-screen settings-actions';
  screen.hidden = true;
  const panel = document.createElement('div');
  panel.className = 'menu-panel mode-picker';
  screen.append(panel);

  const dialog = document.createElement('dialog');
  dialog.className = 'settings-dialog';
  dialog.setAttribute('aria-labelledby', 'settings-title');
  const settings = document.createElement('div');
  installBackupControls(settings);
  const gameMenu = document.createElement('dialog');
  gameMenu.className = 'settings-dialog';
  gameMenu.setAttribute('aria-labelledby', 'game-menu-title');
  document.body.append(screen, dialog, gameMenu);

  let backFromScreen: (() => void) | undefined;
  installMenuKeyboard(screen, () => backFromScreen?.());
  installMenuKeyboard(dialog);
  installMenuKeyboard(gameMenu);

  const usePointer = () => game.registry.set('keyboardInput', false);
  const useKeyboard = (event: KeyboardEvent) => {
    if (keyDirection(event) || keyActivates(event) || event.key === 'Tab') game.registry.set('keyboardInput', true);
  };
  window.addEventListener('pointerdown', usePointer, true);
  window.addEventListener('keydown', useKeyboard, true);

  function showGame(mode: Mode, levelIndex: number, replay?: GameReplay, puzzleSeed?: number, storyRun?: StoryRun): void {
    screen.inert = screen.hidden = true;
    host.inert = false;
    host.focus({ preventScroll: true });
    game.registry.set('gameMode', mode);
    game.scene.stop('GameScene');
    game.scene.stop('FallingScene');
    game.scene.start(mode === 'classic' ? 'GameScene' : 'FallingScene', {
      levelIndex, skipBriefing: !storyRun, playback: replay ? { replay } : undefined, puzzleSeed, storyRun
    });
  }

  function startMode(mode: Mode, levelIndex = 0, puzzleSeed?: number): void {
    savePreferences({ ...getPreferences(), mode });
    showGame(mode, levelIndex, undefined, puzzleSeed);
  }

  function showScreen(title: string, back?: () => void, backgroundColor?: string): void {
    backFromScreen = back;
    screen.style.background = backgroundColor ?? '';
    screen.inert = screen.hidden = false;
    host.inert = true;
    screen.scrollTop = 0;
    panel.replaceChildren();
    if (back) addButton(t('Back'), back, panel, 'menu-back');
    const heading = document.createElement('h1');
    heading.textContent = title;
    if (backgroundColor) heading.style.color = 'var(--color-bg-secondary)';
    heading.tabIndex = -1;
    panel.append(heading);
    heading.focus();
  }

  function addButton(label: string, action?: () => void, parent: HTMLElement = panel, className = 'mode-option'): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    button.disabled = !action;
    if (action) button.addEventListener('click', action);
    parent.append(button);
    return button;
  }

  function languageControl(label: string): string {
    return `<label class="preference-option">${label}
      <select name="language">
        <option value="en" lang="en"${getPreferences().language === 'en' ? ' selected' : ''}>English</option>
        <option value="ru" lang="ru"${getPreferences().language === 'ru' ? ' selected' : ''}>Русский</option>
      </select>
    </label>`;
  }

  function changeLanguage(language: Language): void {
    keepBackupSetupOpen();
    savePreferences({ ...getPreferences(), language });
    game.events.emit('language-changed');
  }

  panel.addEventListener('change', event => {
    const field = event.target;
    if (!(field instanceof HTMLSelectElement) || !field.matches('.backup-setup [name="language"]')) return;
    changeLanguage(field.value as Language);
    mainMenu(true);
  });

  function mainMenu(focusLanguage?: boolean): void {
    showScreen('Coffee Match');
    const heading = panel.querySelector('h1')!;
    void offerBackupSetup(heading, languageControl('Language / Язык'), focusLanguage === true);
    addButton(t('Competitive mode'), competitiveMenu);
    addButton(t('Story mode'), storyMenu);
    addButton(t('Replays'), () => replayMenu());
    addButton(t('Settings'), () => {
      showScreen(t('Settings'), mainMenu);
      panel.append(settings);
      renderSettings(false);
    });
    const achievementsButton = addButton(t('Achievements'), () => void achievementsMenu());
    if (Object.values(getStoryAchievements()).includes(true)) {
      achievementsButton.append(' •');
      achievementsButton.setAttribute('aria-label', t('Achievements · New'));
    }
    addButton(t('About the authors'));
    if (/\bCoffeeExit\/1\b/.test(navigator.userAgent)) {
      addButton(t('Exit'), () => window.prompt('coffee-exit'));
    }
  }

  async function achievementsMenu(): Promise<void> {
    showScreen(t('Achievements'), mainMenu);
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    panel.append(status);

    const code = getCampaignPromoCode();
    if (code && !isStoryMode('bonus-story')) {
      status.textContent = t('Loading campaign…');
      try {
        const config = await loadBonusStory(code);
        if (code === getCampaignPromoCode()) registerBonusStory(config);
      } catch {
        status.textContent = t('Could not load the campaign. Try again.');
        return;
      }
    }
    if (!status.isConnected) return;

    const modes = ['shady-souls', 'story-large', 'bonus-story'] as const;
    for (const mode of modes) unlockEligibleStoryAchievements(mode);
    const entries = modes.flatMap(mode => getStoryConfig(mode)?.achievements ?? []);
    if (!entries.length) {
      status.textContent = t('No achievements available yet.');
      return;
    }
    status.remove();
    const earned = getStoryAchievements();
    const { language } = getPreferences();
    for (const achievement of entries) {
      const unlocked = Object.prototype.hasOwnProperty.call(earned, achievement.id);
      const card = document.createElement('article');
      card.className = 'achievement';
      const title = document.createElement('h2');
      title.textContent = achievement.title[language];
      const condition = document.createElement('p');
      condition.textContent = achievement.description[language];
      const state = document.createElement('small');
      state.textContent = t(unlocked ? 'Unlocked achievement' : 'Locked achievement');
      card.append(title, condition, state);
      panel.append(card);
    }
    markStoryAchievementsSeen(entries.map(achievement => achievement.id));
  }

  function replayMenu(message = ''): HTMLElement {
    showScreen(t('Replays'), mainMenu);
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    status.textContent = message;
    panel.append(status);
    if (location.hash.startsWith(replayHash)) {
      addButton(t('Open replay link'), () => void openReplayLink(status));
    }
    if (message === t('Unlock this campaign in Settings to watch the replay.')) {
      addButton(t('Settings'), () => { showScreen(t('Settings'), () => replayMenu()); panel.append(settings); renderSettings(false); });
    }
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = '.coffee-replay,application/json';
    file.setAttribute('aria-label', t('Open replay file'));
    file.addEventListener('change', async () => {
      const selected = file.files?.[0];
      if (!selected) return;
      try {
        if (selected.size > 4 * 1024 * 1024) throw new Error('Replay too large');
        await openReplay(parseReplay(await selected.text()), status);
      } catch {
        status.textContent = t('Invalid or incompatible replay.');
      } finally { file.value = ''; }
    });
    panel.append(file);
    for (const { replay, received } of savedReplays()) {
      const entry = document.createElement('section');
      const mode = replay.campaign;
      const config = isStoryMode(mode) ? getStoryConfig(mode) : undefined;
      const index = (config && storyReplayLevel(config, replay)) ?? replay.level;
      const title = mode === 'classic' || mode === 'falling' || mode === 'zen'
        ? t(competitiveTitles[mode])
        : [storyTitle(mode, getPreferences().language), `${t('Level')} ${storyLevelNumber(config?.levels[index], index)}`].filter(Boolean).join(' · ');
      const label = `${title} ${speedMarks[replay.speed]}`.trim();
      addButton(received ? `${label} · ${t('Received replay')}` : label,
        () => void openReplay(replay, status), entry);
      entry.append(replayActions(replay, false));
      addButton(t('Delete replay'), () => {
        try { removeSavedReplay(replay); entry.remove(); } catch { status.textContent = t('Could not delete this replay.'); }
      }, entry);
      panel.append(entry);
    }
    return status;
  }

  async function openReplayLink(status: HTMLElement): Promise<void> {
    const hash = location.hash;
    try {
      const replay = await replayFromHash(hash);
      if (panel.contains(status) && location.hash === hash) await openReplay(replay, status, hash);
    } catch { status.textContent = t('Invalid or incompatible replay.'); }
  }

  let replayOpening = false;
  let replaySaveMessage = '';
  function saveReceivedReplay(replay: GameReplay): boolean {
    try { saveReplay(replay, true); return true; }
    catch { return false; }
  }

  async function openReplay(replay: GameReplay, status: HTMLElement, linkHash?: string): Promise<void> {
    if (replayOpening) return;
    replayOpening = true;
    const screenHeading = panel.querySelector('h1');
    try {
      if (replay.campaign === 'bonus-story' && !getStoryConfig('bonus-story')) {
        const code = getCampaignPromoCode();
        if (!code) {
          if (linkHash) saveReceivedReplay(replay);
          replayMenu(t('Unlock this campaign in Settings to watch the replay.'));
          return;
        }
        status.textContent = t('Loading campaign…');
        try { registerBonusStory(await loadBonusStory(code)); }
        catch { status.textContent = t('Could not load the campaign. Try again.'); return; }
      }
      if (panel.querySelector('h1') !== screenHeading || (linkHash && location.hash !== linkHash)) return;
      const mode = replay.campaign;
      const config = isStoryMode(mode) ? getStoryConfig(mode) : undefined;
      const storyLevel = config && storyReplayLevel(config, replay);
      const compatible = config
        ? storyLevel !== undefined
        : replay.level === 0 && !replay.withoutLives && competitiveReplayRevision(mode) === replay.revision;
      if (!compatible) {
        status.textContent = t('Invalid or incompatible replay.');
        return;
      }
      const saved = !linkHash || saveReceivedReplay(replay);
      replaySaveMessage = saved ? '' : t('Could not save this replay.');
      if (linkHash && saved && location.hash === linkHash) {
        const url = new URL(location.href);
        url.hash = '';
        history.replaceState(history.state, '', url);
      }
      showGame(replay.campaign, storyLevel ?? replay.level, replay);
    } finally { replayOpening = false; }
  }

  function competitiveMenu(): void {
    showScreen(t('Competitive mode'), mainMenu);
    for (const mode of ['classic', 'falling', 'zen'] as const) {
      addButton(`${t(competitiveTitles[mode])} · 8 × 8`, () => startMode(mode));
    }
  }

  function storyMenu(): void {
    showScreen(t('Story mode'), mainMenu);
    addCampaign('shady-souls');
    addCampaign('story-large');
    const code = getCampaignPromoCode();
    if (!code) return;
    if (isStoryMode('bonus-story')) {
      addCampaign('bonus-story');
      return;
    }
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    const button = addButton(t('Load unlocked campaign'), async () => {
      if (isStoryMode('bonus-story')) {
        storyMap('bonus-story');
        return;
      }
      button.disabled = true;
      status.textContent = t('Loading campaign…');
      try {
        registerBonusStory(await loadBonusStory(code));
        labelCampaign(button, 'bonus-story');
        status.textContent = '';
      } catch {
        status.textContent = t('Could not load the campaign. Try again.');
      } finally {
        button.disabled = false;
      }
    });
    panel.append(status);
    button.click();
  }

  function labelCampaign(button: HTMLButtonElement, mode: StoryMode): void {
    const { language } = getPreferences();
    button.textContent = storyTitle(mode, language);
    const description = document.createElement('small');
    description.textContent = getStoryConfig(mode)?.messages[language].description ?? '';
    button.append(description);
    const { stars } = getStoryRunProgress(mode);
    if (stars) {
      const rating = document.createElement('span');
      rating.className = 'level-stars';
      rating.textContent = '★'.repeat(Number(!!(stars & 1)) + Number(!!(stars & 2)) + Number(!!(stars & 4)));
      button.append(rating);
    }
  }

  function addCampaign(mode: StoryMode): void {
    labelCampaign(addButton('', () => storyMap(mode)), mode);
  }

  function storyMap(mode: StoryMode): void {
    const config = getStoryConfig(mode);
    if (!config) return;
    showScreen(storyTitle(mode, getPreferences().language), storyMenu, config.backgroundColor);
    const count = config.levels.length;
    const completed = getStoryCheckpoint(mode);
    if (config.levels.every((_, index) => isStoryLevelCompleted(mode, index))) {
      addButton(t('Play the whole story'), () => {
        const { run } = getStoryRunProgress(mode);
        const play = (attempt: StoryRun) => showGame(mode, attempt.level, undefined, undefined, attempt);
        if (!run || run.level >= count) {
          play(startStoryRun(mode));
          return;
        }
        showStoryResult(t('Play the whole story'), t('Continue story'), () => play(run), {
          secondary: { label: t('Restart story'), action: () => play(startStoryRun(mode)) },
          closeLabel: t('Back')
        });
      });
    }
    const map = document.createElement('div');
    map.className = 'story-map';
    panel.append(map);
    const debug = storyDebugEnabled();
    const indices = config.levels.map((_, index) => index).reverse().sort((a, b) =>
      (config.levels[b].opensWith ?? b) - (config.levels[a].opensWith ?? a));
    for (const index of indices) {
      const canPreview = (config.levels[index].opensWith ?? index) <= completed || (debug && config.levels[index].clearBoardGroups !== undefined);
      const state = isStoryLevelCompleted(mode, index) ? t('Completed') : !canPreview ? t('Locked') : '';
      const label = `${t('Level')} ${storyLevelNumber(config.levels[index], index)}`;
      const button = addButton(state ? `${label} · ${state}${canPreview ? '' : ' 🔒'}` : label,
        canPreview ? () => previewStoryLevel(mode, index) : undefined, map);
      const { victory, singleStar } = config.levels[index];
      const awards = getStoryAwards(mode, index);
      const blueFourth = victory && victoryEndingStars(victory, awards.endings ?? []).blue;
      const stars = storyStars(awards, 'level-stars', singleStar, blueFourth);
      button.setAttribute('aria-description', stars.getAttribute('aria-label')!);
      stars.setAttribute('aria-hidden', 'true');
      button.append(stars);
    }
    if (mode === 'story-large' || mode === 'bonus-story') addButton(t('Reset progress'), completed ? () => {
      if (!window.confirm(t('Reset all progress for this campaign?'))) return;
      resetStoryProgress(mode);
      storyMap(mode);
    } : undefined);
    const debugLevel = debug ? config.levels.findIndex(level => level.clearBoardGroups !== undefined) : -1;
    const focusLevel = debugLevel >= 0 ? debugLevel : completed;
    map.children[Math.max(0, indices.indexOf(Math.min(focusLevel, count - 1)))].scrollIntoView({ block: 'center' });
  }

  function previewStoryLevel(mode: StoryMode, index: number): void {
    const config = getStoryConfig(mode);
    if (!config) return;
    let story: ReturnType<typeof loadStory>;
    try {
      story = loadStory(config);
    } catch (error) {
      console.error('Unable to load Story levels', error);
      window.CoffeeRecovery?.fail('invalid-falling-level');
      return;
    }
    showStoryIntro(mode, index, story.stages[index], game.textures, puzzleSeed => startMode(mode, index, puzzleSeed), { mapScreen: screen });
  }

  function renderSettings(inGame: boolean): void {
    settings.innerHTML = `
      ${inGame ? `<button class="settings-close" type="button" data-close-settings aria-label="${t('Close settings')}">×</button>
      <h1 id="settings-title">${t('Settings')}</h1>` : ''}
      <p data-app-version>${t('Version')}: ${appVersion.endsWith('.0-local') ? `${appVersion.slice(0, -8)} (${t('local build')})` : appVersion}</p>
      ${languageControl(t('Language'))}
      <label class="preference-option">${t('Coffee bean style')}
        <select name="tileStyle">
          <option value="beans">${t('Coffee beans')}</option>
          <option value="round-beans">${t('Coffee beans in circles')}</option>
        </select>
      </label>
      <label class="preference-option">${t('Game speed')}
        <select name="gameSpeed">
          <option value="normal">${t('Normal')}</option>
          <option value="thoughtful">${t('Thoughtful')} · T · ×1.75</option>
          <option value="meditative">${t('Meditative')} · M · ×2.5</option>
        </select>
        <small>${t('Applies from the next attempt.')}</small>
      </label>
      <label class="mode-option"><input type="checkbox" name="vibration"><span><strong>${t('Vibration')}</strong><small>${t('Light feedback for matches, stronger feedback on game over.')}</small></span></label>
      <label class="mode-option"><input type="checkbox" name="storyWithoutLives"><span><strong>${t('Story without lives')}</strong><small>${t('From the next attempt, you lose if the next row has no room to land.')}</small></span></label>
      <form data-promo-form>
        <label class="preference-option">${t('Promo code')}
          <input name="promo" type="password" required maxlength="64" autocomplete="off" spellcheck="false">
        </label>
        <button type="submit">${t('Redeem')}</button>
        <p data-promo-status role="status">${getCampaignPromoCode() ? t('Campaign unlocked.') : ''}</p>
      </form>
      ${isAndroidApp() ? `<button type="button" data-update-game>${t(supportsApkUpdates() ? 'Check for updates' : 'Update game')}</button>
      <small>${t(supportsApkUpdates() ? 'Check for game and Android app updates. A game update restarts the current round.' : 'Download the latest version from GitHub Pages. The game will restart; scores and settings are kept.')}</small>
      <p data-update-status role="status"></p>` : ''}
      ${backupControls()}`;
    const preferences = getPreferences();
    settings.querySelector<HTMLSelectElement>('[name="tileStyle"]')!.value = preferences.tileStyle;
    settings.querySelector<HTMLSelectElement>('[name="gameSpeed"]')!.value = preferences.gameSpeed;
    settings.querySelector<HTMLInputElement>('[name="vibration"]')!.checked = preferences.vibration;
    settings.querySelector<HTMLInputElement>('[name="storyWithoutLives"]')!.checked = preferences.storyWithoutLives;
    void refreshBackupStatus();
  }

  settings.addEventListener('submit', async event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !form.matches('[data-promo-form]')) return;
    event.preventDefault();
    const button = form.querySelector('button')!;
    if (button.disabled) return;
    const input = form.querySelector('input')!;
    const status = form.querySelector('[data-promo-status]')!;
    input.readOnly = button.disabled = true;
    status.textContent = t('Loading campaign…');
    try {
      const code = input.value.trim().toLowerCase();
      const config = await loadBonusStory(code);
      if (saveCampaignPromoCode(code)) {
        registerBonusStory(config);
        input.value = '';
        status.textContent = t('Campaign unlocked.');
      } else {
        status.textContent = t('Could not save campaign access. Try again.');
      }
    } catch (error) {
      status.textContent = t(error instanceof DOMException && error.name === 'OperationError'
        ? 'Invalid promo code.' : 'Could not load the campaign. Try again.');
    } finally {
      input.readOnly = button.disabled = false;
    }
  });

  let updating = false;
  settings.addEventListener('click', async event => {
    if (!(event.target instanceof Element) || updating) return;
    if (event.target.closest('[data-close-settings]')) {
      dialog.close();
      return;
    }
    if (!event.target.closest('[data-update-game]')) return;
    updating = true;
    const container = dialog.open ? dialog : panel;
    const controls = [...container.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement>('button, input, select')];
    controls.forEach(control => { control.disabled = true; });
    const status = settings.querySelector('[data-update-status]')!;
    status.textContent = t('Checking and downloading update…');
    const apkUpdates = supportsApkUpdates();
    const apkStatus = apkUpdates && !checkApkUpdate(getPreferences().language)
      ? t('Could not check for an Android app update.') : '';
    let webStatus: string;
    try {
      const result = await updateGame();
      const currentMessage = apkUpdates ? 'The game is up to date.' : 'The latest version is already installed.';
      webStatus = t(result === 'current' ? currentMessage : 'Restarting…');
    } catch {
      webStatus = t(apkUpdates ? 'Could not update the game. Check your connection and try again.'
        : 'Update failed. Check your connection and try again.');
    } finally {
      updating = false;
      controls.forEach(control => { control.disabled = false; });
    }
    status.textContent = [webStatus, apkStatus].filter(Boolean).join(' ');
  });
  settings.addEventListener('change', event => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement)) return;
    const preferences = getPreferences();
    if (field instanceof HTMLSelectElement && field.name === 'language') {
      changeLanguage(field.value as Language);
      renderSettings(dialog.open);
      if (!dialog.open) {
        panel.querySelector('h1')!.textContent = t('Settings');
        panel.querySelector('.menu-back')!.textContent = t('Back');
      }
      settings.querySelector<HTMLSelectElement>('[name="language"]')!.focus({ preventScroll: true });
    } else if (field instanceof HTMLSelectElement && field.name === 'gameSpeed' && isGameSpeed(field.value)) {
      savePreferences({ ...preferences, gameSpeed: field.value });
    } else if (field instanceof HTMLSelectElement && field.name === 'tileStyle') {
      const tileStyle = tileStyles.find(style => style === field.value);
      if (!tileStyle) return;
      savePreferences({ ...preferences, tileStyle });
      game.events.emit('tile-style-changed');
    } else if (field instanceof HTMLInputElement && (field.name === 'vibration' || field.name === 'storyWithoutLives')) {
      savePreferences({ ...preferences, [field.name]: field.checked });
    }
  });

  let suspended: string | undefined;

  function openSettings(): void {
    dialog.append(settings);
    renderSettings(true);
    dialog.showModal();
  }

  function leaveGame(destination: () => void): void {
    if (suspended) game.scene.stop(suspended);
    suspended = undefined;
    gameMenu.close();
    destination();
  }

  function renderGameMenu(): HTMLButtonElement {
    gameMenu.innerHTML = `
      <h1 id="game-menu-title">${t('Game menu')}</h1>
      <p>${t((game.scene.getScene('FallingScene') as FallingScene).playingWholeStory && suspended === 'FallingScene'
        ? 'You can continue from the start of the current level.' : 'Leaving the game ends the current round.')}</p>
      <div class="settings-actions game-menu-actions"></div>`;
    const actions = gameMenu.querySelector<HTMLDivElement>('.game-menu-actions')!;
    const mode: unknown = game.registry.get('gameMode');
    addButton(t('Main menu'), () => leaveGame(mainMenu), actions, '');
    if (isStoryMode(mode)) addButton(t('Choose level'), () => leaveGame(() => storyMap(mode)), actions, '');
    const settingsButton = addButton(t('Settings'), openSettings, actions, '');
    addButton(t(isStoryMode(mode) ? 'Level rules' : 'How to play'), () => {
      const rules = suspended === 'FallingScene' ? (game.scene.getScene(suspended) as FallingScene).roundRules : undefined;
      showGameHelp(mode, rules);
    }, actions, '');
    addButton(t(suspended === 'FallingScene' && (game.scene.getScene(suspended) as FallingScene).playingWholeStory
      ? 'Restart story' : 'Restart level'), () => {
      if (!suspended) return;
      const scene = game.scene.getScene(suspended);
      suspended = undefined;
      gameMenu.close();
      if (scene.sys.settings.key === 'FallingScene') {
        (scene as FallingScene).restartRound();
        return;
      }
      const { levelIndex } = scene.sys.settings.data as { levelIndex?: number };
      scene.scene.restart({ levelIndex, skipBriefing: true });
    }, actions, '');
    const resumeButton = addButton(t('Resume game'), () => gameMenu.close(), actions, 'primary');
    resumeButton.autofocus = true;
    return settingsButton;
  }

  function openGameMenu(): void {
    if (suspended) return;
    suspended = ['GameScene', 'FallingScene'].find(scene => game.scene.isActive(scene));
    if (!suspended) return;
    if ((game.scene.getScene(suspended) as FallingScene | GameScene).watchingReplay) {
      suspended = undefined;
      return;
    }
    game.scene.pause(suspended);
    renderGameMenu();
    gameMenu.showModal();
  }

  dialog.addEventListener('cancel', event => { if (updating) event.preventDefault(); });
  dialog.addEventListener('close', () => {
    if (gameMenu.open) renderGameMenu().focus();
  });
  gameMenu.addEventListener('close', () => {
    if (suspended) game.scene.resume(suspended);
    suspended = undefined;
  });

  game.events.once('show-main-menu', () => {
    if (location.hash.startsWith(replayHash)) void openReplayLink(replayMenu());
    else mainMenu();
    requestAnimationFrame(() => window.CoffeeRecovery?.ready());
  });
  const returnToStoryMap = (mode: StoryMode) => {
    game.scene.stop('FallingScene');
    storyMap(mode);
  };
  game.events.on('return-to-story-map', returnToStoryMap);
  const closeReplay = () => {
    game.scene.stop('GameScene');
    game.scene.stop('FallingScene');
    replayMenu(replaySaveMessage);
    replaySaveMessage = '';
  };
  game.events.on('close-replay', closeReplay);
  window.addEventListener('game-menu', openGameMenu);
  game.events.once('destroy', () => {
    window.removeEventListener('game-menu', openGameMenu);
    window.removeEventListener('pointerdown', usePointer, true);
    window.removeEventListener('keydown', useKeyboard, true);
    game.events.off('return-to-story-map', returnToStoryMap);
    game.events.off('close-replay', closeReplay);
    screen.remove();
    dialog.remove();
    gameMenu.remove();
  });
}
