/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: {
          950: '#07090e',
          900: '#0b0e16',
          850: '#10141f',
          800: '#151a28',
          750: '#1b2234',
          700: '#232c42',
          600: '#313d59',
        },
        accent: {
          DEFAULT: 'rgb(var(--accent-rgb) / <alpha-value>)',
          soft: 'rgb(var(--accent-soft-rgb) / <alpha-value>)',
          alt: 'rgb(var(--accent-alt-rgb) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'system-ui', 'sans-serif'],
        display: ['Rajdhani', 'Orbitron', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'Cascadia Code', 'Consolas', 'monospace'],
      },
      boxShadow: {
        glow: '0 0 24px rgb(var(--accent-rgb) / 0.18)',
        'glow-strong': '0 0 36px rgb(var(--accent-rgb) / 0.28)',
        panel: '0 12px 32px rgba(0, 0, 0, 0.35)',
      },
      keyframes: {
        pulseSlow: {
          '0%, 100%': { opacity: '0.75' },
          '50%': { opacity: '1' },
        },
        fadeInUp: {
          from: { opacity: '0', transform: 'translateY(8px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'pulse-slow': 'pulseSlow 2.6s ease-in-out infinite',
        'fade-in-up': 'fadeInUp 0.28s ease-out both',
      },
    },
  },
  plugins: [],
};
