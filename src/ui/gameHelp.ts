import type { FallingScene } from '../game/scenes/FallingScene';
import { isStaticBoard } from '../game/logic/falling';
import { isStoryMode } from '../game/levels/story';
import { rowsPerLife } from '../game/render/storyLives';
import { installMenuKeyboard } from './keyboard';
import { isStoryLevelCompleted, t } from './preferences';
import { puzzleAwardRules } from './storyPuzzle';
import { storyVictoryCondition } from './storyIntro';
import { revealedFourthStar, storyStarRules } from './storyStarHelp';

export function showGameHelp(mode: unknown, rules?: FallingScene['roundRules']): void {
  const dialog = document.createElement('dialog');
  dialog.className = 'settings-dialog';
  dialog.setAttribute('aria-labelledby', 'game-help-title');
  dialog.innerHTML = `
    <h1 id="game-help-title" tabindex="-1" autofocus></h1>
    <div class="story-intro"></div>
    <form method="dialog" class="settings-actions"><button></button></form>`;
  dialog.querySelector('h1')!.textContent = t(isStoryMode(mode) ? 'Level rules' : 'How to play');
  dialog.querySelector('button')!.textContent = t('Back');
  const content = dialog.querySelector('.story-intro')!;
  if (rules?.stage && isStoryMode(mode)) {
    const stars = document.createElement('section');
    const starsHeading = document.createElement('h2');
    starsHeading.textContent = t('How to earn stars');
    stars.append(starsHeading, rules.stage.clearBoardSeeds ? puzzleAwardRules(rules.stage.clearBoardSeeds.length) : storyStarRules(rules.stage.thirdStar, rules.hasLives, isStoryLevelCompleted(mode, rules.levelIndex),
      rules.stage,
      revealedFourthStar(mode, rules.levelIndex, rules.stage)));

    const goal = document.createElement('section');
    const goalHeading = document.createElement('h2');
    goalHeading.textContent = t('Victory conditions');
    const condition = document.createElement('p');
    condition.textContent = storyVictoryCondition(rules.stage, rules.withoutLives);
    goal.append(goalHeading, condition);
    content.append(stars, goal);
  }
  const section = document.createElement('section');
  const heading = document.createElement('h2');
  heading.textContent = t('Controls');
  section.append(heading);
  content.append(section);

  const addRule = (text: string) => {
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    section.append(paragraph);
  };
  if (!rules) {
    addRule(t('Swap neighboring tiles with a swipe or by selecting two tiles. Match three or more in a line to clear their cells. Clear every shaded cell to win.'));
    addRule(t('Use the arrow keys or WASD to move and Enter or Space to select a tile.'));
  } else {
    const refill = rules.level.refillAfterRemoval;
    if (!rules.stage?.opponentCue) addRule(t(refill
      ? 'Tap a group of two or more matching tiles that touch along an edge. After a clear, tiles fall and new ones fill the board from above.'
      : rules.stage?.createRule ? 'Tap groups of 2+' :
        'Tap a group of two or more matching tiles that touch along an edge. After a clear, the remaining columns move toward the center.'));
    addRule(t('Use the arrow keys or WASD to move and Enter or Space to clear a group.'));
    if (rules.wholeStory && rules.hasLives) addRule(t('Each level adds one life to the shared supply.'));
    if (isStaticBoard(rules.level)) {
      addRule(t('Tiles fall down after a clear. No new tiles enter the board.'));
    } else if (!refill) {
      addRule(t('New rows arrive from above when the timer runs out.'));
      if (rules.level.incomingRows.allowEarlyDrop) addRule(t('Drop the next row early with the button below the board or the E key.'));
      if (!rules.stage?.createRule) addRule(t(rules.hasLives
        ? 'When a new row cannot fit, you spend a life to make room at the top. If you are out of lives, the round ends.'
        : 'The round ends when a new row cannot fit.'));
      if (rules.hasLives && !rules.wholeStory) addRule(t('Every {rows} new rows restore one life.').replace('{rows}', String(rowsPerLife)));
    } else if (rules.level.delivery && 'firstRow' in rules.level.delivery) {
      addRule(t('When the timer runs out, the next refill brings an item from above.'));
    }
    if (rules.level.delivery) addRule(t('Clear tiles below an item so it reaches the bottom and is delivered.'));
    const buffs = rules.level.buffs?.types;
    if (buffs?.includes('horizontal')) addRule(t('Tap horizontal lightning to clear its row.'));
    if (buffs?.includes('vertical')) addRule(t('Tap vertical lightning to clear its column.'));
    if (buffs?.includes('bomb')) {
      addRule(t('Tap a bomb to clear the surrounding 3 × 3 area.'));
      addRule(t('A bomb hit by another power-up clears a 5 × 5 area. All blasts in the chain happen together.'));
    }
  }
  installMenuKeyboard(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
}
