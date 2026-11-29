/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        ivory: {
          50: '#FDFCF9',
          100: '#FAF7F2', // Warm Ivory Primary Canvas
          200: '#F2EDE3',
          300: '#E5DDD0',
          400: '#D4C8B6',
          DEFAULT: '#FAF7F2',
        },
        olive: {
          50: '#F4F6F3',
          100: '#E6EBE4',
          200: '#CBD6C7',
          300: '#A5B79F',
          400: '#7B9275',
          500: '#587052',
          600: '#42573E',
          700: '#344531',
          800: '#2E3B2B', // Deep Olive Primary Brand Tone
          900: '#222C20',
          950: '#161D15',
          DEFAULT: '#2E3B2B',
        },
        terracotta: {
          50: '#FBF5F2',
          100: '#F5E7E1',
          200: '#E9CEC3',
          300: '#DAB09F',
          400: '#C98A74',
          500: '#B86B52', // Muted Terracotta Accent
          600: '#9D553E',
          700: '#7D412F',
          800: '#5E3124',
          900: '#3F2119',
          DEFAULT: '#B86B52',
        },
        // Preserved semantic aliases mapped cleanly into the Warm Ivory + Deep Olive + Terracotta system
        rose: {
          50: '#FBF5F2',
          100: '#F5E7E1',
          200: '#E9CEC3',
          300: '#DAB09F',
          400: '#C98A74',
          500: '#B86B52',
          600: '#9D553E',
          700: '#7D412F',
          DEFAULT: '#B86B52',
        },
        sage: {
          50: '#F4F6F3',
          100: '#E6EBE4',
          200: '#CBD6C7',
          300: '#A5B79F',
          400: '#7B9275',
          500: '#587052',
          600: '#42573E',
          DEFAULT: '#587052',
        },
        espresso: {
          50: '#F6F7F5',
          100: '#EAECE8',
          200: '#D2D6CE',
          300: '#ADB4A8',
          400: '#7B8477',
          500: '#586254',
          600: '#434C40',
          700: '#2E3B2B',
          800: '#222C20',
          900: '#192118',
          950: '#111610',
          DEFAULT: '#2E3B2B',
        },
        champagne: {
          50: '#FAF7F2',
          100: '#F2EDE3',
          200: '#E5DDD0',
          300: '#D4C8B6',
          400: '#C2B097',
          500: '#A89174',
          600: '#897257',
          DEFAULT: '#D4C8B6',
        },
      },
      fontFamily: {
        serif: ['"Playfair Display"', 'Georgia', 'serif'],
        display: ['"Playfair Display"', 'Georgia', 'serif'],
        sans: ['"Geist"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        'soft-lift': '0 10px 30px -10px rgba(34, 44, 32, 0.08)',
        'luxury-card': '0 16px 36px -14px rgba(34, 44, 32, 0.11), 0 0 0 1px rgba(46, 59, 43, 0.08)',
        'glow-rose': '0 0 25px -5px rgba(184, 107, 82, 0.28)',
        'glow-olive': '0 0 25px -5px rgba(46, 59, 43, 0.24)',
        'glow-champagne': '0 0 25px -5px rgba(194, 176, 151, 0.3)',
      },
      animation: {
        'fade-in': 'fadeIn 0.6s cubic-bezier(0.16, 1, 0.3, 1) forwards',
        'float-slow': 'float 6s ease-in-out infinite',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0', transform: 'translateY(12px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-6px)' },
        },
      },
    },
  },
  plugins: [],
};
