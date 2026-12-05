import { awardSpeed, speedMarks, t, type Awards } from './preferences';

export function storyStars(
  awards: Awards, className: 'level-stars' | 'story-attempt-stars', singleStar = false, blueFourth = false
): HTMLElement {
  const stars = document.createElement('span');
  stars.className = className;
  const blue = ((awards.normal ?? 0) | (awards.thoughtful ?? 0) | (awards.meditative ?? 0)) & 16;
  const speeds = (singleStar ? [0] : [0, 1, 2, 3]).map(star => awardSpeed(awards, star));
  if (!singleStar && !speeds[3]) speeds.pop();
  const marks: string[] = [];
  for (const [star, speed] of speeds.entries()) {
    const icon = document.createElement('span');
    icon.className = 'story-star';
    if (speed && star === 2 && blue) icon.classList.add('blue-third-star');
    if (speed && star === 3 && blueFourth) icon.classList.add('blue-fourth-star');
    icon.textContent = speed ? '★' : '☆';
    const mark = speed && speedMarks[speed];
    if (mark) {
      const label = document.createElement('span');
      label.className = 'story-star-mark';
      label.textContent = mark;
      icon.append(label);
      marks.push(`${star + 1} ${mark}`);
    }
    stars.append(icon);
  }
  stars.setAttribute('role', 'img');
  const label = className === 'level-stars' ? t('Stars') : `${t('Stars')}:`;
  stars.setAttribute('aria-label', [`${label} ${speeds.filter(Boolean).length}/${speeds.length}`, ...marks,
    ...(blue ? [t('Blue third star')] : []), ...(blueFourth && speeds[3] ? [t('Blue fourth star')] : [])].join(' · '));
  return stars;
}
