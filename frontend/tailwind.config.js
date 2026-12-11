import plugin from 'tailwindcss/plugin.js';

const palette = {
  bg: '#EDE8E2', 'bg-soft': '#F4F0EA', surface: '#FAF7F3',
  blush: '#E7CFC4', 'blush-deep': '#D8B4A6', clay: '#B98A76',
  ink: '#3A332E', 'ink-soft': '#6E645C', line: '#DCD2C8',
  best: '#1E7A4F', sale: '#B4432F',
};

// Existing utility-based pages and drawers share the same design tokens.
const neutral = {
  DEFAULT: palette.ink, 50: palette.surface, 100: palette['bg-soft'], 200: palette.line,
  300: palette['blush-deep'], 400: palette['ink-soft'], 500: palette['ink-soft'],
  600: palette['ink-soft'], 700: palette['ink-soft'], 800: palette.ink, 900: palette.ink, 950: palette.ink,
};
const accent = { ...neutral, 100: palette.blush, 300: palette['blush-deep'], 400: palette.clay, 500: palette.ink, 600: palette.ink };
const paper = { ...neutral, DEFAULT: palette.bg };
const ui = ['"Instrument Sans"', 'Arial', 'sans-serif'];
const shadow = '0 24px 60px -24px rgb(58 51 46 / .18)';

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ...palette, white: palette.surface, black: palette.ink,
        ivory: paper, cream: paper, forest: neutral, olive: neutral, espresso: neutral, slate: neutral,
        sage: neutral, lime: neutral, champagne: neutral, watermelon: accent, terracotta: accent,
        rose: accent, amber: accent, teal: neutral, emerald: neutral, indigo: neutral,
      },
      fontFamily: { sans: ui, display: ui, editorial: ui, serif: ui, mono: ui },
      borderRadius: { '2xl': '22px', '3xl': '28px' },
      boxShadow: Object.fromEntries(['soft-lift', 'luxury-card', 'glow-rose', 'glow-olive', 'glow-champagne', 'sm', 'md', 'lg', 'xl', '2xl'].map(key => [key, shadow])),
    },
  },
  plugins: [plugin(({ addBase }) => addBase({
    ':root': { ...Object.fromEntries(Object.entries(palette).map(([key, value]) => ['--' + key, value])), '--shadow': shadow },
  }))],
}
