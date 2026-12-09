// New cities (regular and free-build) start paused until the first successful construction edit (#348).
// Challenges, scenarios, demos and resumed saves keep their running clock; manually unpausing clears the wait.
import { isConstructionEdit } from './loans';

export type StartPauseState = {
  waiting: boolean;
  speed: number;
  lastSpeed: number;
};

export function onCityReplace(state: StartPauseState, pauseUntilBuild: boolean): StartPauseState {
  const wasAutoPaused = state.waiting && state.speed === 0;
  if (pauseUntilBuild) {
    return {
      waiting: true,
      speed: 0,
      lastSpeed: state.speed > 0 ? state.speed : (state.lastSpeed || 1),
    };
  }
  return {
    waiting: false,
    speed: wasAutoPaused ? (state.lastSpeed || 1) : state.speed,
    lastSpeed: state.lastSpeed,
  };
}

export function onSpeedChange(state: StartPauseState, speed: number): StartPauseState {
  return {
    waiting: speed > 0 ? false : state.waiting,
    speed,
    lastSpeed: speed > 0 ? speed : state.lastSpeed,
  };
}

export function shouldAutoResumeOnEdit(state: StartPauseState, editType: string, ok: boolean): boolean {
  return state.waiting && state.speed === 0 && ok && isConstructionEdit(editType);
}

export function shouldAutoResumeOnAutoBuild(state: StartPauseState): boolean {
  return state.waiting && state.speed === 0;
}
