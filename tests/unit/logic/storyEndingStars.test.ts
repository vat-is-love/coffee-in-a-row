import { expect, test } from 'vitest';
import { victoryEndingStars, type StoryVictory } from '../../../src/game/levels/story';

test('an optional ending upgrades the fourth star only after every required ending', () => {
  const text = { en: 'Ending', ru: 'Концовка' };
  const victory: StoryVictory = {
    prompt: text,
    fourthStar: text,
    endings: Array.from({ length: 4 }, () => ({ title: text })),
    blueFourthStarEnding: 3
  };
  expect(victoryEndingStars(victory, [3, 1, 2])).toEqual({ fourth: false, blue: false });
  expect(victoryEndingStars(victory, [0, 1, 2])).toEqual({ fourth: true, blue: false });
  expect(victoryEndingStars(victory, [0, 1, 2, 3])).toEqual({ fourth: true, blue: true });
  expect(victoryEndingStars(victory, [3, 0, 1, 2])).toEqual({ fourth: true, blue: true });
  expect(victoryEndingStars({ ...victory, blueFourthStarEnding: undefined }, [0, 1, 2]))
    .toEqual({ fourth: false, blue: false });
});
