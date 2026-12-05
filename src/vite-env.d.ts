/// <reference types="vite/client" />

declare module '@game/levels/match3.json' {
  const level: import('./game/levels/match3').Match3Level;
  export default level;
}

declare module '@game/levels/falling.json' {
  const level: import('./game/logic/falling').FallingLevel;
  export default level;
}

declare module '@game/levels/story.json' {
  const story: import('./game/levels/story').StoryConfig;
  export default story;
}

declare module '@game/levels/shady-souls.json' {
  const story: import('./game/levels/story').StoryConfig;
  export default story;
}

declare module '@game/levels/story-challenges.mjs' {
  export function getThirdStarChallenge(id?: string): import('./game/levels/story').StoryChallenge | undefined;
}

interface Window { CoffeeRecovery?: { diagnostics(): { webBuild: string; stage: string; ready: boolean; online: boolean; events: unknown[] }; isReady(): boolean; log(kind: string, detail?: string): void; stage(value: string): void; ready(): void; fail(code: string): void }; }

declare module '@game/levels/clear-board-puzzles.mjs' {
  type Engine = typeof import('./game/logic/falling');
  type Level = import('./game/logic/falling').FallingLevel;
  type State = import('./game/logic/falling').FallingState;
  type Position = import('./game/logic/types').Position;
  export function puzzleFromSeed(level: Level, tier: number, seed: number,
    engine: Pick<Engine, 'createFalling'> & { SeededRNG: typeof import('./game/logic/rng').SeededRNG }): State;
  export function certifyPuzzle(state: State, level: Level, tier: number,
    engine: Pick<Engine, 'clearAt' | 'findGroup'>, limit?: number, finalColor?: number): Position[] | null;
}
