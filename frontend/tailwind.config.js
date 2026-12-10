/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        watermelon: {
          50: '#FBF3EC',
          100: '#F7E1DC',
          200: '#EBD5C8',
          300: '#E8B4B8',
          400: '#E8B4B8', // Watermelon Pink
          500: '#B76E79', // Primary Watermelon Coral
          600: '#9E5A63', // Deep Watermelon
          700: '#B5223F',
          800: '#911B33',
          900: '#76182C',
          DEFAULT: '#B76E79',
        },
        lime: {
          50: '#FBF3EC',
          100: '#F7E1DC',
          200: '#EBD5C8',
          300: '#E8B4B8', // Fresh Lime
          400: '#B76E79',
          500: '#9E5A63',
          DEFAULT: '#E8B4B8',
        },
        forest: {
          50: '#FBF3EC',
          100: '#F6E9DE',
          200: '#EBD5C8',
          300: '#E8B4B8',
          400: '#9A857D',
          500: '#6B5750',
          600: '#6B5750',
          700: '#6B5750', // Leaf Green
          800: '#3B2A26',
          900: '#3B2A26', // Dark Forest
          950: '#3B2A26',
          DEFAULT: '#6B5750',
        },
        cream: {
          50: '#FFFCFA',
          100: '#FBF3EC', // Warm Cream
          200: '#F6E9DE',
          300: '#EBD5C8',
          DEFAULT: '#FBF3EC',
        },
        // Harmonized legacy tokens so all existing pages stay cohesive
        ivory: {
          50: '#FFFCFA',
          100: '#FBF3EC',
          200: '#F6E9DE',
          300: '#EBD5C8',
          400: '#EED2BE',
          DEFAULT: '#FBF3EC',
        },
        olive: {
          50: '#FBF3EC',
          100: '#F6E9DE',
          200: '#EBD5C8',
          300: '#E8B4B8',
          400: '#9A857D',
          500: '#6B5750',
          600: '#6B5750',
          700: '#6B5750',
          800: '#3B2A26',
          900: '#3B2A26',
          950: '#3B2A26',
          DEFAULT: '#6B5750',
        },
        terracotta: {
          50: '#FBF3EC',
          100: '#F7E1DC',
          200: '#EBD5C8',
          300: '#E8B4B8',
          400: '#E8B4B8',
          500: '#B76E79',
          600: '#9E5A63',
          700: '#B5223F',
          800: '#911B33',
          900: '#76182C',
          DEFAULT: '#B76E79',
        },
        rose: {
          50: '#FBF3EC',
          100: '#F7E1DC',
          200: '#EBD5C8',
          300: '#E8B4B8',
          400: '#E8B4B8',
          500: '#B76E79',
          600: '#9E5A63',
          700: '#B5223F',
          DEFAULT: '#B76E79',
        },
        sage: {
          50: '#FBF3EC',
          100: '#F7E1DC',
          200: '#EBD5C8',
          300: '#E8B4B8',
          400: '#9A857D',
          500: '#6B5750',
          600: '#6B5750',
          DEFAULT: '#6B5750',
        },
        espresso: {
          50: '#FBF3EC',
          100: '#F6E9DE',
          200: '#EBD5C8',
          300: '#E8B4B8',
          400: '#9A857D',
          500: '#6B5750',
          600: '#6B5750',
          700: '#6B5750',
          800: '#3B2A26',
          900: '#3B2A26',
          950: '#3B2A26',
          DEFAULT: '#3B2A26',
        },
        champagne: {
          50: '#FBF3EC',
          100: '#F6E9DE',
          200: '#EBD5C8',
          300: '#EBD5C8',
          400: '#E8B4B8',
          500: '#A89174',
          600: '#897257',
          DEFAULT: '#F6E9DE',
        },
      },
      fontFamily: {
        serif: ['"Playfair Display"', 'Georgia', 'serif'],
        display: ['"Playfair Display"', 'Georgia', 'serif'],
        sans: ['"Inter"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"Inter"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        'soft-lift': '0 10px 30px -10px rgba(22, 61, 50, 0.08)',
        'luxury-card': '0 16px 38px -14px rgba(22, 61, 50, 0.12), 0 0 0 1px rgba(255, 84, 112, 0.10)',
        'glow-rose': '0 0 28px -5px rgba(255, 84, 112, 0.32)',
        'glow-olive': '0 0 25px -5px rgba(40, 92, 67, 0.26)',
        'glow-champagne': '0 0 25px -5px rgba(200, 245, 106, 0.35)',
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

