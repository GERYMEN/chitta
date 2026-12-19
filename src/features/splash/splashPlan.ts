/**
 * Launch video plan (one clip, chitta.mp4):
 *  - every launch: the splash is seconds 0–5;
 *  - while the app is still loading after that, seconds 5–10 play as the
 *    loading animation (looped back to 5 until the app is ready);
 *  - the first open (onboarding not finished yet) plays the whole 0–10.
 * Pure: the component feeds it the playback position and app state.
 */
export const SPLASH_END_S = 5;
export const LOADING_START_S = 5;
export const LOADING_END_S = 10;

export type SplashAction = 'continue' | 'finish' | 'loopLoading';

export interface SplashState {
  /** Playback position in seconds. */
  positionS: number;
  /** Onboarding not finished; null while not known yet (app still loading). */
  firstOpen: boolean | null;
  /** Data loaded and security settings applied: the app can be shown. */
  appReady: boolean;
}

export function nextSplashAction({ positionS, firstOpen, appReady }: SplashState): SplashAction {
  if (positionS >= LOADING_END_S) return appReady ? 'finish' : 'loopLoading';
  // The first open always sees the whole clip.
  if (firstOpen === true) return 'continue';
  if (positionS >= SPLASH_END_S && appReady && firstOpen === false) return 'finish';
  return 'continue';
}

/**
 * The clip ended before LOADING_END_S (shorter file) or could not play:
 * leave as soon as the app is ready.
 */
export function actionOnClipEnd(appReady: boolean): SplashAction {
  return appReady ? 'finish' : 'loopLoading';
}
