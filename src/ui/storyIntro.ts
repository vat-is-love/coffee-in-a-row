import { BOMB_ITEM, clearAt, COLUMN_CLEAR_ITEM, createFalling, ROW_CLEAR_ITEM, STORY_ITEM } from '../game/logic/falling';
import { getStoryConfig, type loadStory, type StoryMode } from '../game/levels/story';
import type { Textures } from 'phaser';
import { getPreferences, isStoryLevelCompleted, t } from './preferences';
import { showStoryResult } from './storyResult';
import { hardPuzzleTier, normalPuzzleTier, puzzleTiers } from '../game/logic/puzzleGeneration';
import { prepareStoryPuzzle, puzzleAwardRules, puzzleDifficultyName } from './storyPuzzle';
import { lockedStarHint, revealedFourthStar, storyChallengeHint } from './storyStarHelp';

const demoTiles = new Map([
  ['group', 0], ['horizontal', ROW_CLEAR_ITEM], ['vertical', COLUMN_CLEAR_ITEM],
  ['bomb', BOMB_ITEM], ['delivery', 0]
]);

function makeDemo(demo: string, textures: Textures.TextureManager): HTMLElement | undefined {
  const tile = demoTiles.get(demo);
  if (tile === undefined) return;
  const row = demo === 'delivery' ? 4 : 3;
  const col = 2;
  const grid = [
    [-1, -1, -1, -1, -1],
    [-1, -1, -1, -1, -1],
    [-1,  1, demo === 'delivery' ? STORY_ITEM : 2, -1, -1],
    [ 1,  2, demo === 'delivery' ? 0 : tile,  2,  1],
    [ 2,  0, demo === 'delivery' ? tile : 1,  1,  2]
  ];
  if (demo === 'group') grid[3][1] = 0;
  const { removed, motions, deliveries } = clearAt({ ...createFalling(0), grid }, { row, col });
  const board = document.createElement('div');
  board.className = 'story-demo';
  board.setAttribute('aria-hidden', 'true');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  grid.forEach((cells, r) => cells.forEach((value, c) => {
    if (value < 0) return;
    const sprite = document.createElement('img');
    sprite.alt = '';
    const image = textures.get(`tile-${value}`).getSourceImage();
    sprite.src = image instanceof HTMLCanvasElement ? image.toDataURL() : (image as HTMLImageElement).src;
    sprite.style.top = `${r * 20}%`;
    sprite.style.left = `${c * 20}%`;
    if (r === row && c === col) sprite.className = 'story-demo-target';
    board.append(sprite);
    if (reducedMotion) return;
    const matches = ({ row, col }: { row: number; col: number }) => row === r && col === c;
    const disappears = removed.some(matches);
    const delivery = deliveries.find(move => matches(move.from));
    const to = (delivery ?? motions.find(move => matches(move.from)))?.to;
    const transform = to ? `translate(${(to.col - c) * 100}%, ${(to.row - r) * 100}%)` : 'none';
    const fall = demo === 'delivery' && to ? `translateY(${(to.row - r) * 100}%)` : transform;
    sprite.animate([
      { offset: 0, opacity: 1, transform: 'none' },
      { offset: 0.32, opacity: 1, transform: 'none' },
      { offset: 0.43, opacity: disappears ? 0 : 1, transform: 'none' },
      { offset: 0.62, opacity: disappears ? 0 : 1, transform: fall },
      { offset: 0.7, opacity: disappears || delivery ? 0 : 1, transform: fall },
      { offset: 0.84, opacity: disappears || delivery ? 0 : 1, transform },
      { offset: 1, opacity: disappears || delivery ? 0 : 1, transform }
    ], { duration: 2800, iterations: Infinity, easing: 'linear' });
  }));
  return board;
}

export function storyVictoryCondition(
  { goalText, noLivesGoalText, level, target }: ReturnType<typeof loadStory>['stages'][number], withoutLives = false
): string {
  const { language } = getPreferences();
  const objective = goalText?.[language] ?? ((level.clearBoardGroups !== undefined || level.clearBoardLayouts !== undefined) ? t('Clear the entire board.') :
    `${t(level.delivery ? 'Items to deliver' : 'Tiles to clear')}: ${target}`);
  if (withoutLives && noLivesGoalText) return `${objective} ${noLivesGoalText[language]}`;
  return level.buffs && !level.delivery ? `${objective} · ${t('Use a power-up')}` : objective;
}

function storyLevelDetails(
  mode: StoryMode, levelIndex: number, stage: ReturnType<typeof loadStory>['stages'][number],
  textures: Textures.TextureManager, withoutLives: boolean
): HTMLElement {
  const { briefing, thirdStar } = stage;
  const { language } = getPreferences();
  const details = document.createElement('div');
  details.className = 'story-intro';
  const addSection = (label: string, text?: string) => {
    const section = document.createElement('section');
    const heading = document.createElement('h2');
    heading.textContent = label;
    section.append(heading);
    if (text !== undefined) {
      const paragraph = document.createElement('p');
      paragraph.textContent = text;
      section.append(paragraph);
    }
    details.append(section);
    return section;
  };
  const description = addSection(t('Description'), briefing?.[language] ?? '');
  if (briefing?.demo) {
    const demo = makeDemo(briefing.demo, textures);
    if (demo) description.append(demo);
  }
  const conditions = addSection(t('Victory conditions'), storyVictoryCondition(stage, withoutLives));
  if (stage.clearBoardSeeds) {
    addSection(t('How to earn stars')).append(puzzleAwardRules(stage.clearBoardSeeds.length));
    return details;
  }
  const noHearts = withoutLives || stage.level.clearBoardGroups !== undefined || (stage.createRule ? !stage.ruleLives : stage.level.refillAfterRemoval);
  const stars = document.createElement('p');
  stars.textContent = stage.secondStarText?.[language] ?? (stage.singleStar ? t('Win the level.') : t(noHearts
    ? (stage.createRule || stage.level.clearBoardGroups !== undefined) && !thirdStar ? 'In a level without lives, every win earns the second star.' :
      'Without lives, winning earns two stars. The third star requires a separate challenge.'
    : 'Win the level for the first star. Win without losing a life for the second star.'));
  if (stage.secondStarText) {
    const heading = document.createElement('strong');
    heading.textContent = t('Second star');
    conditions.append(heading);
  }
  conditions.append(stars);
  const completed = isStoryLevelCompleted(mode, levelIndex);
  if (!stage.singleStar && (completed || thirdStar || stage.createRule)) {
    addSection(t('Third star')).append(storyChallengeHint(thirdStar, completed));
  }
  if (stage.blueStarText) {
    const hint = document.createElement('p');
    hint.textContent = stage.blueStarText[language];
    addSection(t('Blue third star')).append(completed ? hint : lockedStarHint(hint));
  }
  const fourthStar = revealedFourthStar(mode, levelIndex, stage);
  if (fourthStar) addSection(t('Fourth star'), fourthStar);
  return details;
}

export function showStoryIntro(
  mode: StoryMode, levelIndex: number, stage: ReturnType<typeof loadStory>['stages'][number],
  textures: Textures.TextureManager, start: (puzzleSeed?: number) => void,
  { mapScreen, returnToMap, withoutLives = getStoryConfig(mode)?.withoutLives === true || getPreferences().storyWithoutLives }: {
    mapScreen?: HTMLElement; returnToMap?: () => void; withoutLives?: boolean;
  }
): () => void {
  const details = storyLevelDetails(mode, levelIndex, stage, textures, withoutLives);
  const puzzle = prepareStoryPuzzle(stage.level, stage.clearBoardSeeds);
  if (puzzle && stage.clearBoardSeeds) {
    const label = document.createElement('label');
    label.className = 'preference-option puzzle-difficulty';
    label.textContent = t('Difficulty');
    const select = document.createElement('select');
    for (const tier of puzzleTiers.slice(0, stage.clearBoardSeeds.length)) select.add(new Option(puzzleDifficultyName(tier), String(tier)));
    select.value = String(normalPuzzleTier);
    select.addEventListener('change', () => puzzle.select(puzzleTiers[select.selectedIndex]));
    label.append(select);
    details.firstElementChild?.after(label);
  }
  puzzle?.select(stage.clearBoardSeeds ? normalPuzzleTier : hardPuzzleTier);
  const close = showStoryResult(`${t('Level')} ${stage.numberLabel}`, t(mapScreen || puzzle ? 'Start level' : 'Next'),
    () => puzzle ? puzzle.start(start) : start(), {
      details,
      className: mapScreen ? undefined : 'story-briefing',
      closeLabel: t('Choose level'),
      onClose: () => {
        puzzle?.cancel();
        returnToMap?.();
      },
      parent: mapScreen
    });
  return () => {
    puzzle?.cancel();
    close();
  };
}
