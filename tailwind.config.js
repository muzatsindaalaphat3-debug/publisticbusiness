/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './views/**/*.html',
    './public/js/**/*.js'
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--pb-font)', 'Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif']
      },
      colors: {
        brand: {
          50: 'rgb(var(--pb-brand-50) / <alpha-value>)',
          100: 'rgb(var(--pb-brand-100) / <alpha-value>)',
          200: 'rgb(var(--pb-brand-200) / <alpha-value>)',
          300: 'rgb(var(--pb-brand-300) / <alpha-value>)',
          400: 'rgb(var(--pb-brand-400) / <alpha-value>)',
          500: 'rgb(var(--pb-brand-500) / <alpha-value>)',
          600: 'rgb(var(--pb-brand-600) / <alpha-value>)',
          700: 'rgb(var(--pb-brand-700) / <alpha-value>)',
          800: 'rgb(var(--pb-brand-800) / <alpha-value>)',
          900: 'rgb(var(--pb-brand-900) / <alpha-value>)',
          950: 'rgb(var(--pb-brand-950) / <alpha-value>)'
        },
        ink: {
          50: 'rgb(var(--pb-ink-50) / <alpha-value>)',
          100: 'rgb(var(--pb-ink-100) / <alpha-value>)',
          200: 'rgb(var(--pb-ink-200) / <alpha-value>)',
          300: 'rgb(var(--pb-ink-300) / <alpha-value>)',
          400: 'rgb(var(--pb-ink-400) / <alpha-value>)',
          500: 'rgb(var(--pb-ink-500) / <alpha-value>)',
          600: 'rgb(var(--pb-ink-600) / <alpha-value>)',
          700: 'rgb(var(--pb-ink-700) / <alpha-value>)',
          800: 'rgb(var(--pb-ink-800) / <alpha-value>)',
          900: 'rgb(var(--pb-ink-900) / <alpha-value>)',
          950: 'rgb(var(--pb-ink-950) / <alpha-value>)'
        }
      }
    }
  },
  plugins: []
};