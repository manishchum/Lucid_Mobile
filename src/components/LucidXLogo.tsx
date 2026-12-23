import React from "react";
import Svg, { Path } from "react-native-svg";
import Animated, {
  Extrapolation,
  SharedValue,
  interpolate,
  useAnimatedProps,
} from "react-native-reanimated";
import { COLORS } from "../constants/theme";

const AnimatedPath = Animated.createAnimatedComponent(Path);

// Exact geometry from assets/svg/logo.svg (viewBox 0 0 768 1024)
const TOP_RIGHT_L = "M256 0h512v512h-256v-256h-256z";
const BOTTOM_LEFT_L = "M0 256v512h512v-256h-256v-256z";
const BOTTOM_RIGHT_SQ = "M512 768h256v256h-256z";

const LOGO_PURPLE = "#6d28d9";
const LOGO_ACCENT = "#cbdbf5";

// Exact perimeters for strokeDasharray / strokeDashoffset in 768x1024 viewBox
const L_PERIMETER = 2048;
const SQ_PERIMETER = 1024;
const VIEWBOX_SCALE = 1024 / 100;

export interface LucidXLogoProps {
  size?: number;
  variant?: "outline" | "brand";
  animatedProgress?: SharedValue<number>;
  strokeWidth?: number;
}

export const LucidXLogo: React.FC<LucidXLogoProps> = ({
  size = 96,
  variant = "brand",
  animatedProgress,
  strokeWidth = 2.5,
}) => {
  const topRightProps = useAnimatedProps(() => {
    const progress = animatedProgress ? animatedProgress.value : 1;
    const offset = interpolate(
      progress,
      [0, 0.55],
      [L_PERIMETER, 0],
      Extrapolation.CLAMP,
    );
    return { strokeDashoffset: offset };
  });

  const bottomLeftProps = useAnimatedProps(() => {
    const progress = animatedProgress ? animatedProgress.value : 1;
    const offset = interpolate(
      progress,
      [0.2, 0.75],
      [L_PERIMETER, 0],
      Extrapolation.CLAMP,
    );
    return { strokeDashoffset: offset };
  });

  const bottomRightProps = useAnimatedProps(() => {
    const progress = animatedProgress ? animatedProgress.value : 1;
    const offset = interpolate(
      progress,
      [0.45, 1],
      [SQ_PERIMETER, 0],
      Extrapolation.CLAMP,
    );
    return { strokeDashoffset: offset };
  });

  if (variant === "brand") {
    return (
      <Svg
        width={size}
        height={size}
        viewBox="0 0 768 1024"
        accessibilityLabel="LucidX logo"
      >
        <Path d={TOP_RIGHT_L} fill={LOGO_PURPLE} />
        <Path d={BOTTOM_LEFT_L} fill={LOGO_PURPLE} />
        <Path d={BOTTOM_RIGHT_SQ} fill={LOGO_ACCENT} />
      </Svg>
    );
  }

  const scaledStrokeWidth = strokeWidth * VIEWBOX_SCALE;

  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 768 1024"
      accessibilityLabel="LucidX logo"
    >
      <AnimatedPath
        d={TOP_RIGHT_L}
        fill="none"
        stroke={COLORS.pureWhite}
        strokeWidth={scaledStrokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={L_PERIMETER}
        animatedProps={topRightProps}
      />
      <AnimatedPath
        d={BOTTOM_LEFT_L}
        fill="none"
        stroke={COLORS.pureWhite}
        strokeWidth={scaledStrokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={L_PERIMETER}
        animatedProps={bottomLeftProps}
      />
      <AnimatedPath
        d={BOTTOM_RIGHT_SQ}
        fill="none"
        stroke={COLORS.pureWhite}
        strokeWidth={scaledStrokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={SQ_PERIMETER}
        animatedProps={bottomRightProps}
      />
    </Svg>
  );
};

export default LucidXLogo;
