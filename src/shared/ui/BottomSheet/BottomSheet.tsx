import React, { useMemo, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radii, spacing, useColors, ColorTokens } from '../../../theme';
import { shadows } from '../../../theme/shadows';

export interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Level-2 focused review surface (DESIGN.md "Interactive Floating Elements").
 * Built on core RN Modal + Animated only — no gesture/animation native
 * dependency — used by Pending → Review and any other modal review flow.
 */
export function BottomSheet({ visible, onClose, children }: BottomSheetProps) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  // LIVE window height (useWindowDimensions re-renders on rotation) — a
  // module-level Dimensions snapshot goes stale after a rotation and breaks the
  // keyboard-height math below.
  const { height: windowHeight } = useWindowDimensions();
  const translateY = useRef(new Animated.Value(windowHeight)).current;
  const [mounted, setMounted] = React.useState(visible);
  // The sheet is a bottom-pinned Modal window, which the OS does NOT resize for
  // the keyboard — so lift it by the keyboard height to keep inputs / the last
  // action button visible instead of hidden behind the keyboard.
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  // Keep the last action row clear of the gesture-nav zone: the sheet is
  // pinned to the physical screen bottom, so add the system bottom inset on
  // top of the regular content padding.
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.timing(translateY, {
        toValue: 0,
        duration: 260,
        useNativeDriver: true,
      }).start();
    } else if (mounted) {
      Animated.timing(translateY, {
        toValue: windowHeight,
        duration: 220,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', e => setKeyboardHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  if (!mounted) return null;

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <Animated.View
        style={[
          styles.sheet,
          shadows.level2,
          {
            bottom: keyboardHeight,
            // When lifted above the keyboard, cap the height to the space that
            // is left between the status bar and the keyboard, so the sheet's
            // top (and the first input) never slides off the top of the screen.
            maxHeight:
              keyboardHeight > 0
                ? Math.max(320, windowHeight - keyboardHeight - insets.top - spacing.sm)
                : windowHeight * 0.9,
            transform: [{ translateY }],
          },
        ]}>
        <View style={styles.handle} />
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: spacing.xl + (keyboardHeight > 0 ? spacing.sm : insets.bottom) },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          {children}
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}

const makeStyles = (c: ColorTokens) => StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: c.backdrop,
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '90%',
    backgroundColor: c.surfaceContainerLowest,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    paddingTop: spacing.sm,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: c.outlineVariant,
    marginBottom: spacing.sm,
  },
  content: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
  },
});
