import { actionOnClipEnd, nextSplashAction } from '../splashPlan';

describe('nextSplashAction', () => {
  it('every launch: plays 0-5, then leaves when the app is ready', () => {
    expect(nextSplashAction({ positionS: 2, firstOpen: false, appReady: true })).toBe('continue');
    expect(nextSplashAction({ positionS: 4.9, firstOpen: false, appReady: true })).toBe('continue');
    expect(nextSplashAction({ positionS: 5, firstOpen: false, appReady: true })).toBe('finish');
  });

  it('still loading after 5 s: plays 5-10 as the loading animation, loops back to 5', () => {
    expect(nextSplashAction({ positionS: 6, firstOpen: null, appReady: false })).toBe('continue');
    expect(nextSplashAction({ positionS: 10, firstOpen: null, appReady: false })).toBe('loopLoading');
    // Becomes ready mid-loading: leaves at once.
    expect(nextSplashAction({ positionS: 7, firstOpen: false, appReady: true })).toBe('finish');
  });

  it('first open: the whole 0-10 even when the app is ready early', () => {
    expect(nextSplashAction({ positionS: 5, firstOpen: true, appReady: true })).toBe('continue');
    expect(nextSplashAction({ positionS: 9.9, firstOpen: true, appReady: true })).toBe('continue');
    expect(nextSplashAction({ positionS: 10, firstOpen: true, appReady: true })).toBe('finish');
    expect(nextSplashAction({ positionS: 10, firstOpen: true, appReady: false })).toBe('loopLoading');
  });

  it('a short or broken clip: leave when ready, else keep the loading part', () => {
    expect(actionOnClipEnd(true)).toBe('finish');
    expect(actionOnClipEnd(false)).toBe('loopLoading');
  });
});
