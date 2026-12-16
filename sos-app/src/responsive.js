import { Platform, StatusBar, useWindowDimensions } from 'react-native';

/**
 * Dynamic responsive layout hook for adapting screens, typography, spacing,
 * and modals across small phones, large phones, tablets, and orientation changes.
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

  const bottomInset = Platform.OS === 'ios' ? (isLandscape ? 12 : 22) : 12;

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
    sosOuterDiameter,
  };
}
