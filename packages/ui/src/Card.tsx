import React from 'react';
import { Platform, View, ViewProps } from 'react-native';
import { useTheme } from './ThemeProvider';
import { radius, spacing } from './tokens';

export interface CardProps extends ViewProps {
  glow?: string; // an accent color for this card's border/shadow, per Design System §6
  // Frosted-glass material (2026-11, founder-approved via mockup) instead
  // of the flat colors.surface fill — web + dark mode only. React Native
  // has no backdrop-filter equivalent (would need a native blur-view
  // library, out of scope), and a blurred surface over light mode's flat
  // white background reads as muddy gray rather than glass — same two
  // conditions AppShell.tsx's sidebar already gates its own glass
  // treatment on. Falls back to the normal flat surface on mobile/light
  // mode, so call sites can pass this unconditionally.
  glass?: boolean;
}

// Repainted 2026-08-05 (founder: "make it a closer look to Origin"): the
// original glow-based elevation used a wide, saturated color bloom around
// the whole card (0 0 12px at 0.35 alpha) — read as loud/neon rather than
// premium. Origin-style elevation went quiet: a thin border tinted only
// slightly by the accent color, plus a faint neutral shadow.
//
// Repainted again the same day ("merge the brands... need the colors to
// be more fun") to bring a touch of that glow energy back now that the
// accent colors themselves are vivid again — a genuine soft glow (0 0 8px
// at ~0.25 alpha), not just a tinted border, but still well short of the
// original's wide 0.35-alpha/12px bloom. `glow` still exists as a prop so
// call sites don't need to change.
export function Card({ glow, glass, style, children, ...rest }: CardProps) {
  const { colors, mode } = useTheme();
  const isGlass = glass && Platform.OS === 'web' && mode === 'dark';
  return (
    <View
      {...rest}
      style={[
        {
          backgroundColor: isGlass ? 'rgba(245, 243, 240, 0.08)' : colors.surface,
          borderRadius: radius.large,
          borderWidth: 1,
          borderColor: isGlass ? 'rgba(245, 243, 240, 0.22)' : glow ?? colors.border,
          padding: spacing.lg,
          ...(Platform.OS === 'web'
            ? {
                boxShadow: glow ? `0 0 8px ${glow}40, 0 1px 2px rgba(0,0,0,0.18)` : '0 1px 2px rgba(0,0,0,0.18)',
                ...(isGlass
                  ? {
                      backdropFilter: 'blur(28px) saturate(150%)',
                      WebkitBackdropFilter: 'blur(28px) saturate(150%)',
                    }
                  : {}),
              }
            : {
                shadowColor: glow ?? '#000',
                shadowOpacity: glow ? 0.22 : 0.16,
                shadowRadius: glow ? 8 : 4,
                shadowOffset: { width: 0, height: glow ? 0 : 1 },
              }),
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
