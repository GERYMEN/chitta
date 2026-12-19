import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StatusBar, StyleSheet, View } from 'react-native';
import Video, { OnProgressData, VideoRef } from 'react-native-video';
import { SPLASH_VIDEO } from '../splashAsset';
import { LOADING_START_S, SplashAction, actionOnClipEnd, nextSplashAction } from '../splashPlan';

export interface SplashVideoProps {
  /** Onboarding not finished; null while the app is still loading. */
  firstOpen: boolean | null;
  /** The app can be shown (data loaded, security applied). */
  appReady: boolean;
  /** Called once when the splash is done. */
  onDone: () => void;
  /** Background behind the video (letterbox / before the first frame). */
  backgroundColor: string;
}

/**
 * No playback progress for this long (never started, or froze mid-clip:
 * decoder hang, stuck buffer) = treat the clip as failed, so it can never
 * trap the user on the splash.
 */
const STALL_MS = 3000;
const WATCHDOG_TICK_MS = 500;
/** Layer above everything in the app, incl. the app-lock cover (1000). */
export const SPLASH_LAYER = 2000;
/** Extra time for the FIRST frame: a cold start may block JS for a moment. */
const FIRST_FRAME_GRACE_MS = 3000;

/**
 * Launch splash + loading animation from one muted clip; see splashPlan.ts
 * for which seconds play when. Covers the whole window, above the app lock.
 */
export function SplashVideo({ firstOpen, appReady, onDone, backgroundColor }: SplashVideoProps) {
  const ref = useRef<VideoRef>(null);
  const done = useRef(false);
  const [positionS, setPositionS] = useState(0);
  // The clip failed or stalled: wait for the app only.
  const [failed, setFailed] = useState(false);
  const lastProgressAt = useRef(Date.now() + FIRST_FRAME_GRACE_MS);

  const finish = useCallback(() => {
    if (done.current) return;
    done.current = true;
    onDone();
  }, [onDone]);

  const apply = useCallback(
    (action: SplashAction) => {
      if (action === 'finish') finish();
      else if (action === 'loopLoading') {
        // After onEnd the player is stopped: seek back AND resume.
        ref.current?.seek(LOADING_START_S);
        ref.current?.resume();
      }
    },
    [finish],
  );

  // Re-evaluated when the position OR the app state changes, so the splash
  // leaves as soon as the app becomes ready mid-loading.
  useEffect(() => {
    if (failed) {
      if (appReady) finish();
      return;
    }
    apply(nextSplashAction({ positionS, firstOpen, appReady }));
  }, [positionS, firstOpen, appReady, failed, apply, finish]);

  useEffect(() => {
    if (failed) return;
    const timer = setInterval(() => {
      if (Date.now() - lastProgressAt.current >= STALL_MS) setFailed(true);
    }, WATCHDOG_TICK_MS);
    return () => clearInterval(timer);
  }, [failed]);

  // Backgrounded: the player pauses (no progress) — not a stall. Restart the
  // clock when the app is back in front.
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') lastProgressAt.current = Date.now();
    });
    return () => sub.remove();
  }, []);

  const onProgress = useCallback((data: OnProgressData) => {
    lastProgressAt.current = Date.now();
    setPositionS(data.currentTime);
  }, []);

  return (
    <View style={[StyleSheet.absoluteFill, styles.top, { backgroundColor }]} testID="splash-video">
      <StatusBar barStyle="light-content" />
      {failed ? null : (
        <Video
          ref={ref}
          source={SPLASH_VIDEO}
          style={StyleSheet.absoluteFill}
          // Square clip on a tall screen: shown whole, centred; the clip's own
          // background is the brand green, so the rest of the screen matches.
          resizeMode="contain"
          muted
          paused={false}
          repeat={false}
          progressUpdateInterval={100}
          disableFocus
          playInBackground={false}
          onProgress={onProgress}
          onEnd={() => apply(actionOnClipEnd(appReady))}
          onError={() => setFailed(true)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // Above the app-lock cover (zIndex / elevation 1000), which stays up while
  // the splash plays — without this the clip plays hidden under a blank screen.
  top: { zIndex: SPLASH_LAYER, elevation: SPLASH_LAYER },
});
