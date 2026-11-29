import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useAuth } from '@/context/contextObjects';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
}

export function AuthModal({ open, onClose }: AuthModalProps) {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res =
        mode === 'login'
          ? await login(email.trim(), password)
          : await register(name.trim(), email.trim(), password);
      if (res.success) {
        onClose();
      } else {
        setError(res.error ?? 'Authentication failed. Please check your details.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#242124]/50 p-4 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={mode === 'login' ? 'Sign in to PriceWise Beauty' : 'Create account'}
            className="relative w-full max-w-md rounded-3xl border border-[#49353D]/15 bg-[#FFFCFA] p-8 shadow-2xl"
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.25 }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Close authentication modal"
              className="absolute right-5 top-5 rounded-full p-2 text-[#242124]/60 transition-colors hover:bg-[#E5D7D3]/50 hover:text-[#242124]"
            >
              <X className="h-4 w-4" />
            </button>

            <p className="text-xs font-semibold tracking-[0.18em] text-[#49353D] uppercase">
              PriceWise Account
            </p>
            <h2 className="font-editorial mt-2 text-3xl font-medium text-[#242124]">
              {mode === 'login' ? 'Welcome back' : 'Create your profile'}
            </h2>
            <p className="mt-1.5 text-sm text-[#242124]/70">
              Sync your wishlist, price drop alerts, and skincare preferences.
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              {mode === 'register' && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#242124]/80">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Aria Kapoor"
                    className="w-full rounded-xl border border-[#49353D]/20 bg-[#F5F0EB]/60 px-4 py-2.5 text-sm text-[#242124] outline-none transition focus:border-[#49353D]"
                  />
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#242124]/80">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-[#49353D]/20 bg-[#F5F0EB]/60 px-4 py-2.5 text-sm text-[#242124] outline-none transition focus:border-[#49353D]"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#242124]/80">
                  Password
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-[#49353D]/20 bg-[#F5F0EB]/60 px-4 py-2.5 text-sm text-[#242124] outline-none transition focus:border-[#49353D]"
                />
              </div>

              {error && (
                <p className="rounded-xl bg-[#E5D7D3]/70 px-3 py-2 text-xs font-medium text-[#49353D]">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-full bg-[#49353D] px-5 py-3 text-sm font-medium text-[#FFFCFA] transition-opacity hover:opacity-95 disabled:opacity-60"
              >
                {submitting
                  ? 'Please wait...'
                  : mode === 'login'
                    ? 'Sign In'
                    : 'Create Account'}
              </button>
            </form>

            <div className="mt-5 text-center text-xs text-[#242124]/70">
              {mode === 'login' ? (
                <>
                  New to PriceWise?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError(null);
                    }}
                    className="font-semibold text-[#49353D] underline underline-offset-4"
                  >
                    Create an account
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError(null);
                    }}
                    className="font-semibold text-[#49353D] underline underline-offset-4"
                  >
                    Sign in
                  </button>
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
