import type { Config } from 'tailwindcss';

/**
 * Tailwind v4 is largely zero-config; this file is here so projects that
 * still use a classic config (or future migrations) have a single source.
 * Theming proper lives in CSS custom properties — see
 * `@s2d/editor-ui/theme.css`.
 */
const config: Config = {
  content: [
    './index.html',
    './src/**/*.{ts,tsx}',
    '../../packages/editor-ui/src/**/*.{ts,tsx}',
  ],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};

export default config;
