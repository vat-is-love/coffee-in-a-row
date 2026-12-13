import { getStoryConfig, victoryEndingStars, type StoryMode } from '../game/levels/story';
import { awardSpeed, getStoryAwards, getStoryRunProgress, unlockStoryAchievement } from './preferences';

export function unlockEligibleStoryAchievements(mode: StoryMode, victoryWithoutAbilities?: number): void {
  const story = getStoryConfig(mode);
  if (!story?.achievements?.length) return;

  for (const achievement of story.achievements) {
    if (achievement.condition === 'noAbilities') {
      if (victoryWithoutAbilities !== undefined && story.levels[victoryWithoutAbilities]?.rule === achievement.rule) {
        unlockStoryAchievement(achievement.id);
      }
      continue;
    }
    const allStars = getStoryRunProgress(mode).stars === 7 && story.levels.every((level, index) => {
      const awards = getStoryAwards(mode, index);
      if (!awardSpeed(awards, 0)) return false;
      if (level.singleStar) return true;
      if (!awardSpeed(awards, 1)) return false;

      const hasThird = level.thirdStar || level.ruleStar || story.thirdStar;
      const blueThird = ((awards.normal ?? 0) | (awards.thoughtful ?? 0) | (awards.meditative ?? 0)) & 16;
      if (hasThird && (!awardSpeed(awards, 2) || !blueThird)) return false;

      const hasFourth = level.milestoneStar || level.victory || level.fourthStar || level.ruleFourthStar;
      if (hasFourth && !awardSpeed(awards, 3)) return false;
      return level.victory?.blueFourthStarEnding === undefined || victoryEndingStars(level.victory, awards.endings ?? []).blue;
    });
    if (allStars) unlockStoryAchievement(achievement.id);
  }
}
