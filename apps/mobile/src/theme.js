// Design tokens. The palette follows the delivery window: night ink before dawn,
// cool milk white, marigold morning light. Bricolage Grotesque carries headings and
// every number (rupees, streaks, countdowns); body text uses the system font.

export const colors = {
  ink: '#1B2A4A', // night before delivery: the bold surfaces
  inkSoft: '#2C3E63',
  milk: '#F3F6FA', // app background: cool white, like milk in glass
  surface: '#FFFFFF',
  marigold: '#F2A93B', // highlights, warnings, the morning
  marigoldSoft: '#FDF1DC',
  leaf: '#2F8F5B', // delivered, success
  leafSoft: '#E3F2EA',
  chilli: '#C8453B', // missed, errors
  chilliSoft: '#FBE8E6',
  slate: '#5B6B82', // secondary text
  line: '#DCE3EC', // hairlines and borders
  text: '#16213A',
  onInk: '#F3F6FA',
  onInkMuted: '#A9B6CC',
};

export const fonts = {
  display: 'BricolageGrotesque_700Bold',
  displayMedium: 'BricolageGrotesque_600SemiBold',
  displayRegular: 'BricolageGrotesque_400Regular',
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

// Radius encodes hierarchy: the hero block is the roundest, controls are tighter.
export const radius = { hero: 24, card: 16, control: 12, pill: 999 };

// A modular type scale (ratio ~1.25).
export const type = {
  hero: { fontFamily: fonts.display, fontSize: 40, lineHeight: 44, letterSpacing: -0.5 },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 34, letterSpacing: -0.3 },
  heading: { fontFamily: fonts.displayMedium, fontSize: 20, lineHeight: 26 },
  subheading: { fontFamily: fonts.displayMedium, fontSize: 16, lineHeight: 22 },
  body: { fontSize: 16, lineHeight: 23 },
  small: { fontSize: 14, lineHeight: 20 },
  tiny: { fontSize: 12, lineHeight: 16 },
};

// The rider app is dark: riders work from 5 to 7 AM, often before sunrise, one-handed.
// High contrast, large text and large buttons; the same marigold / leaf / chilli meanings.
export const rider = {
  bg: '#0F1A30', // deeper than ink, so cards on it stand out
  card: colors.ink,
  cardActive: colors.inkSoft,
  line: 'rgba(243,246,250,0.14)',
  text: colors.onInk,
  muted: colors.onInkMuted,
  accent: colors.marigold,
  ok: '#4CC38A', // leaf, lifted for contrast on the dark background
  bad: '#F0705F', // chilli, lifted for contrast
};
