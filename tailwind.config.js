/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'monospace'],
        serif: ['"Newsreader"', 'Georgia', 'serif'],
      },
      colors: {
        atlas: {
          bg: '#0c1116',
          surface: '#131a22',
          paper: '#f2efe9',
          stone: '#b5b0a6',
          sage: '#82aba1',
          forest: '#2f625c',
          amber: '#d9a45b',
        },
      },
    },
  },
  plugins: [],
};
