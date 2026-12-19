import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SPLASH_LAYER, SplashVideo, SplashVideoProps } from '../components/SplashVideo';

jest.mock('../splashAsset', () => ({ SPLASH_VIDEO: 1, SPLASH_BACKGROUND: '#13875C' }));

type Renderer = ReturnType<typeof ReactTestRenderer.create>;

function render(props: Partial<SplashVideoProps> = {}) {
  const onDone = jest.fn();
  const all: SplashVideoProps = {
    firstOpen: false,
    appReady: false,
    onDone,
    backgroundColor: '#13875C',
    ...props,
  };
  let r!: Renderer;
  act(() => {
    r = ReactTestRenderer.create(<SplashVideo {...all} />);
  });
  const video = () => r.root.findByProps({ testID: 'mock-video' });
  const progress = (currentTime: number) =>
    act(() => {
      video().props.onProgress({ currentTime, playableDuration: 10, seekableDuration: 10 });
    });
  const update = (next: Partial<SplashVideoProps>) =>
    act(() => {
      r.update(<SplashVideo {...all} {...next} />);
    });
  return { r, onDone, video, progress, update };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('SplashVideo', () => {
  it('every launch: leaves at 5 s when the app is ready', () => {
    const { onDone, progress } = render({ appReady: true });
    progress(3);
    expect(onDone).not.toHaveBeenCalled();
    progress(5);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('still loading: keeps playing 5-10, loops to 5, leaves once ready', () => {
    const { onDone, progress, update } = render({ firstOpen: null, appReady: false });
    progress(5.5);
    progress(10);
    expect(onDone).not.toHaveBeenCalled();
    update({ firstOpen: false, appReady: true });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('first open: plays the whole 0-10', () => {
    const { onDone, progress } = render({ firstOpen: true, appReady: true });
    progress(5);
    progress(8);
    expect(onDone).not.toHaveBeenCalled();
    progress(10);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('a clip that never starts never traps the user', () => {
    const { onDone, update } = render({ appReady: false });
    act(() => {
      jest.advanceTimersByTime(6000);
    });
    expect(onDone).not.toHaveBeenCalled();
    update({ appReady: true });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('a clip that freezes mid-way never traps the user', () => {
    const { onDone, progress } = render({ appReady: true });
    progress(1);
    progress(2); // ...then no more progress
    expect(onDone).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(3500);
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('steady progress is never mistaken for a stall', () => {
    const { onDone, progress } = render({ appReady: false, firstOpen: null });
    for (let t = 0.5; t < 9; t += 0.5) {
      act(() => {
        jest.advanceTimersByTime(500);
      });
      progress(t);
    }
    expect(onDone).not.toHaveBeenCalled();
  });

  it('a slow cold start gets extra time for the first frame', () => {
    const { onDone } = render({ appReady: true });
    act(() => {
      jest.advanceTimersByTime(4500);
    });
    expect(onDone).not.toHaveBeenCalled();
  });

  it('coming back from the background is not a stall', () => {
    const { AppState } = require('react-native');
    const spy = jest.spyOn(AppState, 'addEventListener');
    const { onDone, progress } = render({ appReady: true, firstOpen: true });
    progress(2);
    const handler = spy.mock.calls[spy.mock.calls.length - 1][1] as (s: string) => void;
    // 10 s in the background: no progress, the timer is not ticking either.
    jest.setSystemTime(Date.now() + 10_000);
    act(() => {
      handler('active');
      jest.advanceTimersByTime(500);
    });
    expect(onDone).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('a playback error: leaves as soon as the app is ready', () => {
    const { onDone, video } = render({ appReady: true });
    act(() => {
      video().props.onError({ error: {} });
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('draws above the app-lock cover (zIndex / elevation 1000)', () => {
    const { r } = render();
    const flat = Object.assign({}, ...[r.root.findByProps({ testID: 'splash-video' }).props.style].flat(3));
    expect(SPLASH_LAYER).toBeGreaterThan(1000);
    expect(flat.zIndex).toBe(SPLASH_LAYER);
    expect(flat.elevation).toBe(SPLASH_LAYER);
  });

  it('plays muted, whole clip shown on the brand background', () => {
    const { r, video } = render();
    expect(video().props.muted).toBe(true);
    expect(video().props.resizeMode).toBe('contain');
    const root = r.root.findByProps({ testID: 'splash-video' });
    expect(JSON.stringify(root.props.style)).toContain('#13875C');
  });
});
