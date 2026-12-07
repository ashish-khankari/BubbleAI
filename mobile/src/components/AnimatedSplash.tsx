import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { COLORS } from "../constants/theme";

interface Props {
  /** Keeps the finished emblem gently visible until SQLite finishes booting. */
  appReady: boolean;
}

// Emblem dimensions (matches mobile/assets/icon.png proportions 1:1)
const OUTER_SIZE = 168;
const DISC_SIZE = 154;
const DOT_SIZE = 14;
// Final resting polar coordinates of the vermilion dot relative to center:
// Upper-right (-45 deg in screen coordinates where +Y is down, radius = 54px)
const ORBIT_RADIUS = 54;
const FINAL_ANGLE_DEG = -405; // Full 360° + 45° anticlockwise sweep (0° -> -90° top -> -180° left -> -270° bottom -> -405° upper-right)
const DEG_TO_RAD = Math.PI / 180;

/**
 * 60/120fps Reanimated launch splash:
 * 1. Vermilion recorder dot spawns at center from nothing with a soft pulse.
 * 2. Dot spirals outward and orbits anticlockwise around the microphone while the
 *    emblem expands smoothly from a tiny dot into the full matte circle + mic glyph.
 * 3. Upon reaching its upper-right home spot, the dot performs 3 springy, progressively
 *    damped bounces with realistic squash-and-stretch and subtle sympathetic ring pulses.
 * 4. Fades smoothly into the app once the animation settles and local DB is ready.
 */
export function AnimatedSplash({ appReady }: Props) {
  const [visible, setVisible] = useState(true);
  const [animSettled, setAnimSettled] = useState(false);

  // Container exit
  const overlayOpacity = useSharedValue(1);
  const emblemExitScale = useSharedValue(1);

  // Dot creation & pulse
  const dotOpacity = useSharedValue(0);
  const dotBirthScale = useSharedValue(0);
  const pulseScale = useSharedValue(0.2);
  const pulseOpacity = useSharedValue(0);

  // Anticlockwise orbit polar values
  const orbitAngleDeg = useSharedValue(0);
  const orbitRadius = useSharedValue(0);
  const trailOpacity = useSharedValue(0);

  // Icon dot-to-full-circle expansion & subtle mechanical counter-rotation
  const discScale = useSharedValue(0.05);
  const discOpacity = useSharedValue(0);
  const ringScale = useSharedValue(0.06);
  const ringOpacity = useSharedValue(0);
  const ringPulse = useSharedValue(1);
  const micScale = useSharedValue(0.22);
  const micOpacity = useSharedValue(0);
  const micRotateDeg = useSharedValue(24);

  // 3 springy bounces at the resting position (vertical/radial lift + squash & stretch)
  const bounceLift = useSharedValue(0);
  const squashX = useSharedValue(1);
  const squashY = useSharedValue(1);

  useEffect(() => {
    // --- PHASE 1: Red dot creation (0ms - 260ms) ---
    dotOpacity.value = withTiming(1, { duration: 140, easing: Easing.out(Easing.quad) });
    dotBirthScale.value = withSpring(1, {
      damping: 11,
      stiffness: 280,
      mass: 0.7,
    });

    // Subtle ignition ring ripple around the newly created dot
    pulseOpacity.value = withSequence(
      withTiming(0.45, { duration: 110, easing: Easing.out(Easing.quad) }),
      withTiming(0, { duration: 360, easing: Easing.out(Easing.cubic) })
    );
    pulseScale.value = withTiming(2.8, {
      duration: 460,
      easing: Easing.out(Easing.cubic),
    });

    // --- PHASE 2: Anticlockwise orbit + Dot-to-Full-Circle icon expansion (220ms - 1100ms) ---
    const ORBIT_DELAY = 220;
    const ORBIT_DURATION = 880;

    // Dot spirals smoothly outward from center into orbit radius
    orbitRadius.value = withDelay(
      ORBIT_DELAY,
      withTiming(ORBIT_RADIUS, {
        duration: 420,
        easing: Easing.bezier(0.22, 1, 0.36, 1),
      })
    );

    // Smooth anticlockwise sweep (0° -> -405°, passing top -> left -> bottom -> right -> upper-right)
    orbitAngleDeg.value = withDelay(
      ORBIT_DELAY,
      withTiming(FINAL_ANGLE_DEG, {
        duration: ORBIT_DURATION,
        easing: Easing.bezier(0.32, 0.04, 0.18, 1),
      })
    );

    // Soft motion trail visible only during fast orbit
    trailOpacity.value = withDelay(
      ORBIT_DELAY + 60,
      withSequence(
        withTiming(1, { duration: 180, easing: Easing.out(Easing.quad) }),
        withDelay(360, withTiming(0, { duration: 240, easing: Easing.in(Easing.quad) }))
      )
    );

    // Matte circle grows smoothly from a central dot (0.05) to full circle (1.0) during the orbit
    discOpacity.value = withDelay(
      ORBIT_DELAY + 40,
      withTiming(1, { duration: 220, easing: Easing.out(Easing.quad) })
    );
    discScale.value = withDelay(
      ORBIT_DELAY + 40,
      withTiming(1, {
        duration: 680,
        easing: Easing.bezier(0.16, 1, 0.3, 1),
      })
    );

    // Outer hairline ring unfolds slightly after the disc
    ringOpacity.value = withDelay(
      ORBIT_DELAY + 140,
      withTiming(1, { duration: 260, easing: Easing.out(Easing.quad) })
    );
    ringScale.value = withDelay(
      ORBIT_DELAY + 140,
      withSpring(1, {
        damping: 16,
        stiffness: 150,
        mass: 0.9,
      })
    );

    // Microphone glyph emerges smoothly inside the circle as the dot rotates around it
    micOpacity.value = withDelay(
      ORBIT_DELAY + 180,
      withTiming(1, { duration: 360, easing: Easing.out(Easing.cubic) })
    );
    micScale.value = withDelay(
      ORBIT_DELAY + 180,
      withSpring(1, {
        damping: 15,
        stiffness: 180,
        mass: 0.85,
      })
    );
    micRotateDeg.value = withDelay(
      ORBIT_DELAY + 180,
      withTiming(0, {
        duration: 620,
        easing: Easing.bezier(0.16, 1, 0.3, 1),
      })
    );

    // --- PHASE 3: Three springy bounces until resting stop (1100ms - 1880ms) ---
    const BOUNCE_START = ORBIT_DELAY + ORBIT_DURATION;

    // 3 progressively smaller elastic bounces (upward/outward apex -> snappy drop -> final spring settle)
    bounceLift.value = withDelay(
      BOUNCE_START,
      withSequence(
        // Bounce 1 (high springy hop)
        withTiming(24, { duration: 125, easing: Easing.out(Easing.cubic) }),
        withTiming(0, { duration: 130, easing: Easing.in(Easing.quad) }),
        // Bounce 2 (medium springy hop)
        withTiming(13, { duration: 105, easing: Easing.out(Easing.cubic) }),
        withTiming(0, { duration: 105, easing: Easing.in(Easing.quad) }),
        // Bounce 3 (crisp final hop -> soft spring stop)
        withTiming(5.5, { duration: 85, easing: Easing.out(Easing.cubic) }),
        withSpring(
          0,
          {
            damping: 10,
            stiffness: 320,
            mass: 0.55,
            restDisplacementThreshold: 0.15,
            restSpeedThreshold: 0.5,
          },
          (finished) => {
            if (finished) {
              runOnJS(setAnimSettled)(true);
            }
          }
        )
      )
    );

    // Safety guarantee: never stall if system animations are disabled in Developer Options
    const fallbackTimer = setTimeout(() => setAnimSettled(true), 2350);

    // Matching squash-and-stretch on each launch and landing for genuine spring physics
    squashX.value = withDelay(
      BOUNCE_START,
      withSequence(
        // Launch 1 stretch -> impact 1 squash
        withTiming(0.84, { duration: 110, easing: Easing.out(Easing.quad) }),
        withTiming(1.0, { duration: 115 }),
        withTiming(1.26, { duration: 40, easing: Easing.out(Easing.quad) }),
        // Launch 2 stretch -> impact 2 squash
        withTiming(0.89, { duration: 95, easing: Easing.out(Easing.quad) }),
        withTiming(1.0, { duration: 85 }),
        withTiming(1.16, { duration: 35, easing: Easing.out(Easing.quad) }),
        // Launch 3 stretch -> impact 3 spring settle
        withTiming(0.94, { duration: 75, easing: Easing.out(Easing.quad) }),
        withTiming(1.08, { duration: 35, easing: Easing.out(Easing.quad) }),
        withSpring(1, { damping: 12, stiffness: 280, mass: 0.5 })
      )
    );

    squashY.value = withDelay(
      BOUNCE_START,
      withSequence(
        // Launch 1 stretch -> impact 1 squash
        withTiming(1.20, { duration: 110, easing: Easing.out(Easing.quad) }),
        withTiming(1.0, { duration: 115 }),
        withTiming(0.76, { duration: 40, easing: Easing.out(Easing.quad) }),
        // Launch 2 stretch -> impact 2 squash
        withTiming(1.13, { duration: 95, easing: Easing.out(Easing.quad) }),
        withTiming(1.0, { duration: 85 }),
        withTiming(0.86, { duration: 35, easing: Easing.out(Easing.quad) }),
        // Launch 3 stretch -> impact 3 spring settle
        withTiming(1.07, { duration: 75, easing: Easing.out(Easing.quad) }),
        withTiming(0.93, { duration: 35, easing: Easing.out(Easing.quad) }),
        withSpring(1, { damping: 12, stiffness: 280, mass: 0.5 })
      )
    );

    // Subtle sympathetic ring pulse on each of the 3 landings
    ringPulse.value = withDelay(
      BOUNCE_START + 245,
      withSequence(
        withSpring(1.028, { damping: 12, stiffness: 360 }),
        withSpring(1.0, { damping: 14, stiffness: 280 }),
        withDelay(
          75,
          withSequence(
            withSpring(1.015, { damping: 12, stiffness: 360 }),
            withSpring(1.0, { damping: 14, stiffness: 280 })
          )
        ),
        withDelay(
          60,
          withSequence(
            withSpring(1.007, { damping: 14, stiffness: 360 }),
            withSpring(1.0, { damping: 15, stiffness: 280 })
          )
        )
      )
    );

    return () => clearTimeout(fallbackTimer);
  }, []);

  // Smooth exit once both the 3-bounce settle AND app boot are complete
  useEffect(() => {
    if (!animSettled || !appReady) return;
    const timer = setTimeout(() => {
      emblemExitScale.value = withTiming(1.04, {
        duration: 280,
        easing: Easing.out(Easing.cubic),
      });
      overlayOpacity.value = withTiming(
        0,
        { duration: 280, easing: Easing.out(Easing.cubic) },
        (finished) => {
          if (finished) {
            runOnJS(setVisible)(false);
          }
        }
      );
    }, 220);
    return () => clearTimeout(timer);
  }, [animSettled, appReady, emblemExitScale, overlayOpacity]);

  // --- Animated Styles (all evaluated natively on UI thread) ---

  const overlayStyle = useAnimatedStyle(() => ({
    opacity: overlayOpacity.value,
  }));

  const stageStyle = useAnimatedStyle(() => ({
    transform: [{ scale: emblemExitScale.value }],
  }));

  const pulseRingStyle = useAnimatedStyle(() => ({
    opacity: pulseOpacity.value,
    transform: [{ scale: pulseScale.value }],
  }));

  const outerRingStyle = useAnimatedStyle(() => ({
    opacity: ringOpacity.value,
    transform: [{ scale: ringScale.value * ringPulse.value }],
  }));

  const discStyle = useAnimatedStyle(() => ({
    opacity: discOpacity.value,
    transform: [{ scale: discScale.value }],
  }));

  const micStyle = useAnimatedStyle(() => ({
    opacity: micOpacity.value,
    transform: [
      { scale: micScale.value },
      { rotate: `${micRotateDeg.value}deg` },
    ],
  }));

  const dotStyle = useAnimatedStyle(() => {
    const rad = orbitAngleDeg.value * DEG_TO_RAD;
    const baseX = Math.cos(rad) * orbitRadius.value;
    const baseY = Math.sin(rad) * orbitRadius.value;
    // Bounces push slightly outward + upward along the upper-right normal for natural gravity feel
    const bounceX = bounceLift.value * 0.32;
    const bounceY = -bounceLift.value;
    return {
      opacity: dotOpacity.value,
      transform: [
        { translateX: baseX + bounceX },
        { translateY: baseY + bounceY },
        { scaleX: dotBirthScale.value * squashX.value },
        { scaleY: dotBirthScale.value * squashY.value },
      ],
    };
  });

  const trail1Style = useAnimatedStyle(() => {
    const rad = (orbitAngleDeg.value + 16) * DEG_TO_RAD;
    return {
      opacity: trailOpacity.value * 0.34,
      transform: [
        { translateX: Math.cos(rad) * orbitRadius.value },
        { translateY: Math.sin(rad) * orbitRadius.value },
        { scale: 0.72 },
      ],
    };
  });

  const trail2Style = useAnimatedStyle(() => {
    const rad = (orbitAngleDeg.value + 32) * DEG_TO_RAD;
    return {
      opacity: trailOpacity.value * 0.16,
      transform: [
        { translateX: Math.cos(rad) * orbitRadius.value },
        { translateY: Math.sin(rad) * orbitRadius.value },
        { scale: 0.48 },
      ],
    };
  });

  if (!visible) return null;

  return (
    <Animated.View
      style={[styles.overlay, overlayStyle]}
      pointerEvents={animSettled && appReady ? "none" : "auto"}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Animated.View style={[styles.stage, stageStyle]}>
        {/* Subtle outer hairline ring */}
        <Animated.View style={[styles.outerRing, outerRingStyle]} />

        {/* Matte graphite disc expanding smoothly from a dot to a full circle */}
        <Animated.View style={[styles.disc, discStyle]} />

        {/* Crisp geometric studio microphone glyph */}
        <Animated.View style={[styles.micWrap, micStyle]}>
          {/* Capsule with center grille bar */}
          <View style={styles.micCapsule}>
            <View style={styles.micGrilleBar} />
          </View>
          {/* U-cradle (clipped uniform stadium -> zero Android border-miter artifacts) */}
          <View style={styles.micCradleClip}>
            <View style={styles.micCradleInner} />
          </View>
          {/* Stem + base */}
          <View style={styles.micStem} />
          <View style={styles.micBase} />
        </Animated.View>

        {/* Ignition pulse ring when the vermilion dot is created */}
        <Animated.View style={[styles.pulseRing, pulseRingStyle]} />

        {/* Soft trailing echoes during the anticlockwise orbit */}
        <Animated.View style={[styles.dot, trail2Style]} />
        <Animated.View style={[styles.dot, trail1Style]} />

        {/* Primary signal-vermilion recorder dot */}
        <Animated.View style={[styles.dot, dotStyle]} />
      </Animated.View>
    </Animated.View>
  );
}

const STROKE = 5.5;

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: COLORS.bg,
    justifyContent: "center",
    alignItems: "center",
    zIndex: 999,
    elevation: 999,
  },
  stage: {
    width: OUTER_SIZE + 64,
    height: OUTER_SIZE + 64,
    justifyContent: "center",
    alignItems: "center",
  },
  outerRing: {
    position: "absolute",
    width: OUTER_SIZE,
    height: OUTER_SIZE,
    borderRadius: OUTER_SIZE / 2,
    borderWidth: 1.6,
    borderColor: "#323238",
  },
  disc: {
    position: "absolute",
    width: DISC_SIZE,
    height: DISC_SIZE,
    borderRadius: DISC_SIZE / 2,
    backgroundColor: "#1A1A1E",
    borderWidth: 1,
    borderColor: "#29292F",
  },
  micWrap: {
    alignItems: "center",
    justifyContent: "center",
    marginTop: -2,
  },
  micCapsule: {
    width: 30,
    height: 58,
    borderRadius: 15,
    borderWidth: STROKE,
    borderColor: COLORS.textPrimary,
    justifyContent: "center",
    alignItems: "center",
    zIndex: 2,
  },
  micGrilleBar: {
    width: "100%",
    height: STROKE,
    backgroundColor: COLORS.textPrimary,
  },
  micCradleClip: {
    width: 54,
    height: 44,
    marginTop: -30,
    overflow: "hidden",
  },
  micCradleInner: {
    position: "absolute",
    top: -30,
    left: 0,
    width: 54,
    height: 74,
    borderRadius: 27,
    borderWidth: STROKE,
    borderColor: COLORS.textPrimary,
  },
  micStem: {
    width: STROKE,
    height: 15,
    backgroundColor: COLORS.textPrimary,
  },
  micBase: {
    width: 34,
    height: STROKE,
    backgroundColor: COLORS.textPrimary,
  },
  pulseRing: {
    position: "absolute",
    width: DOT_SIZE,
    height: DOT_SIZE,
    borderRadius: DOT_SIZE / 2,
    borderWidth: 1.5,
    borderColor: COLORS.accent,
  },
  dot: {
    position: "absolute",
    width: DOT_SIZE,
    height: DOT_SIZE,
    borderRadius: DOT_SIZE / 2,
    backgroundColor: COLORS.accent,
  },
});
