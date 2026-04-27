/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50:  '#eef3ff',
          100: '#e0e9ff',
          200: '#c7d6ff',
          300: '#a4b9ff',
          400: '#7b94ff',
          500: '#5b70ff',
          600: '#4550f5',
          700: '#383fd8',
          800: '#2f36ad',
          900: '#2b3289',
        },
      },
      fontFamily: {
        sans: ['ui-sans-serif', 'system-ui', 'Inter', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(16,24,40,0.06), 0 1px 3px rgba(16,24,40,0.1)',
        soft: '0 1px 0 rgba(16,24,40,0.04)',
      },
    },
  },
  plugins: [],
};
