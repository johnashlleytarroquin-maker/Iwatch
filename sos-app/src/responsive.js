import { useEffect, useState } from 'react';
import {
  Dimensions,
  Keyboard,
  LayoutAnimation,
  Platform,
  StatusBar,
  UIManager,
  useWindowDimensions,
} from 'react-native';
import Constants from 'expo-constants';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  try {
    UIManager.setLayoutAnimationEnabledExperimental(true);
  } catch {}
}

/**
 * Triggers a smooth native layout transition on the next state update
 * (e.g., expanding/collapsing drawers, switching modes, hiding TabBar on keyboard).
 */
export function smoothLayout() {
  try {
    LayoutAnimation.configureNext({
      duration: 220,
      create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
      update: { type: LayoutAnimation.Types.easeInEaseOut },
      delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
    });
  } catch {}
}

/**
 * Tracks soft keyboard visibility and height reliably across Android & iOS.
 */
export function useKeyboard() {
  const [state, setState] = useState({ keyboardVisible: false, keyboardHeight: 0 });

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => {
      setState({
        keyboardVisible: true,
        keyboardHeight: e?.endCoordinates?.height || 280,
      });
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setState({ keyboardVisible: false, keyboardHeight: 0 });
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return state;
}

/**
 * Dynamic responsive layout hook for adapting screens, typography, spacing,
 * system insets, and modals across small phones, large phones, tablets, and orientation changes.
 */
export function useResponsive() {
  const { width, height } = useWindowDimensions();
  const isLandscape = width > height;
  const shortSide = Math.min(width, height);

  const isSmallPhone = width < 360;
  const isCompactHeight = height < 680;
  const isTablet = shortSide >= 600;

  const wRatio = Math.min(Math.max(width / 390, 0.84), 1.22);
  const fRatio = Math.min(Math.max(shortSide / 390, 0.88), 1.14);

  const scale = (n) => Math.round(n * wRatio);
  const font = (n) => Math.round(n * fRatio);

  const padH = isSmallPhone ? 12 : isTablet ? 24 : 16;
  const modalMaxWidth = Math.min(width - 28, 500);
  const modalMaxHeight = Math.round(height * 0.88);

  const topInset =
    Platform.OS === 'android'
      ? (StatusBar.currentHeight || 24) + (isCompactHeight ? 4 : 8)
      : isLandscape
        ? 18
        : 50;

  const isExpoGo =
    Constants.appOwnership === 'expo' || Constants.executionEnvironment === 'storeClient';
  const screenHeight = Dimensions.get('screen').height || height;
  const edgeToEdgeLikely = Platform.OS === 'android' && screenHeight - height < 42;

  // In standalone APK, MainActivity.kt reserves exact navBars.bottom + ime.bottom on root content.
  // In Expo Go edge-to-edge or inside Android <Modal> Dialogs, keep bottom clearance above 3-button nav.
  const bottomInset =
    Platform.OS === 'ios'
      ? isLandscape
        ? 12
        : 22
      : isExpoGo && edgeToEdgeLikely
        ? 44
        : 10;

  const modalBottomInset =
    Platform.OS === 'ios' ? (isLandscape ? 16 : 28) : edgeToEdgeLikely ? 44 : 16;

  const sosOuterDiameter = Math.round(
    Math.min(width * 0.62, height * (isLandscape ? 0.44 : 0.33), 260)
  );

  return {
    width,
    height,
    isLandscape,
    isSmallPhone,
    isCompactHeight,
    isTablet,
    padH,
    scale,
    font,
    modalMaxWidth,
    modalMaxHeight,
    topInset,
    bottomInset,
    modalBottomInset,
    sosOuterDiameter,
  };
}
