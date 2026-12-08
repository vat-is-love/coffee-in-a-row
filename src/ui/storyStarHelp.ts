import type { loadStory, StoryChallenge, StoryMode } from '../game/levels/story';
import { installMenuKeyboard } from './keyboard';
import { awardSpeed, getPreferences, getStoryAwards, t } from './preferences';

type StarText = Pick<ReturnType<typeof loadStory>['stages'][number], 'singleStar' | 'firstStarText' | 'secondStarText' | 'blueStarText'>;

export function revealedFourthStar(mode: StoryMode, index: number, stage: ReturnType<typeof loadStory>['stages'][number]): string | undefined {
  if (awardSpeed(getStoryAwards(mode, index), 3)) {
    return (stage.victory?.fourthStar ?? stage.fourthStar?.hint ?? stage.ruleFourthStarText ?? stage.milestoneStar?.hint)?.[getPreferences().language];
  }
}

export function storyChallengeHint(challenge: StoryChallenge | undefined, revealed: boolean): HTMLElement {
  const hint = document.createElement('p');
  hint.textContent = challenge?.hint[getPreferences().language] ?? t('This level has no third-star challenge.');
  if (!challenge || revealed) return hint;

  return lockedStarHint(hint);
}

export function lockedStarHint(hint: HTMLElement): HTMLElement {
  hint.inert = true;
  const notice = document.createElement('p');
  notice.textContent = t('Clear this level to reveal the hint.');
  const locked = document.createElement('div');
  locked.className = 'story-hint-locked';
  locked.append(hint, notice);
  return locked;
}

export function storyStarRules(challenge: StoryChallenge | undefined, hasLives: boolean, revealed: boolean, stage: StarText, fourthStarText?: string): HTMLElement {
  const rules = document.createElement('dl');
  rules.className = 'story-star-rules';
  const addRule = (label: string, text?: string) => {
    const heading = document.createElement('dt');
    heading.textContent = t(label);
    const description = document.createElement('dd');
    description.textContent = text ? t(text) : '';
    rules.append(heading, description);
    return description;
  };

  const { language } = getPreferences();
  const first = addRule('First star', 'Win the level.');
  if (stage.firstStarText) first.textContent = stage.firstStarText[language];
  if (stage.singleStar) return rules;
  const second = addRule('Second star', hasLives ? 'Win without losing a life.' : 'In a level without lives, every win earns the second star.');
  if (stage.secondStarText) second.textContent = stage.secondStarText[language];
  const third = addRule('Third star', challenge ? 'Win and complete this challenge in the same attempt.' : undefined);
  third.append(storyChallengeHint(challenge, revealed));
  const blue = addRule('Blue third star', !challenge ? 'Unavailable on this level.' : stage.secondStarText
    ? 'Earn the second and third stars in the same attempt.' : hasLives
    ? 'Earn the third star without losing a life in that attempt.'
    : 'In a level without lives, the third star is always blue.');
  if (stage.blueStarText) blue.textContent = stage.blueStarText[language];
  blue.previousElementSibling!.classList.add('blue-third-star');
  if (challenge && !revealed) {
    const hint = document.createElement('p');
    hint.textContent = blue.textContent;
    blue.replaceChildren(lockedStarHint(hint));
  }
  if (fourthStarText) addRule('Fourth star').textContent = fourthStarText;
  return rules;
}

export function storyStarHelpButton(challenge: StoryChallenge | undefined, hasLives: boolean, stage: StarText, fourthStarText?: string, customRules?: () => HTMLElement): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'story-star-help';
  button.textContent = '?';
  button.setAttribute('aria-label', t('How to earn stars'));
  button.setAttribute('aria-haspopup', 'dialog');
  button.addEventListener('click', () => {
    const dialog = document.createElement('dialog');
    dialog.className = 'settings-dialog';
    dialog.setAttribute('aria-labelledby', 'story-star-help-title');
    dialog.innerHTML = `
      <form method="dialog">
        <button class="settings-close" aria-label="${t('Close')}">×</button>
        <h1 id="story-star-help-title">${t('How to earn stars')}</h1>
      </form>`;
    dialog.append(customRules?.() ?? storyStarRules(challenge, hasLives, true, stage, fourthStarText));
    installMenuKeyboard(dialog);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    button.closest('dialog')!.append(dialog);
    dialog.showModal();
  });
  return button;
}
