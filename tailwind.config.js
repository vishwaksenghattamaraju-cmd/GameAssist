/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: {
          950: '#080D13', // Main background
          900: '#0D141D', // Sidebar & deep chrome
          850: '#141E29', // Primary card surface
          800: '#141E29', // Card surface alias
          750: '#1B2734', // Elevated surface
          700: '#34404D', // Primary hairline border
          600: '#465463', // Emphasized metallic border
        },
        gold: {
          DEFAULT: '#D6A84F',
          soft: '#E4BF74',
          deep: '#A87E32',
        },
        silver: {
          DEFAULT: '#AEBBC8',
          bright: '#D2DCE6',
          muted: '#7B8A99',
        },
        ink: {
          primary: '#F2F4F7',
          secondary: '#9BA8B5',
        },
        status: {
          success: '#39B98A',
          warning: '#E5A84B',
          error: '#E16B6B',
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
        glow: '0 0 18px rgb(var(--accent-rgb) / 0.14)',
        'glow-strong': '0 0 26px rgb(var(--accent-rgb) / 0.22)',
        panel: '0 14px 36px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.04)',
      },
      keyframes: {
        pulseSlow: {
          '0%, 100%': { opacity: '0.78' },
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
