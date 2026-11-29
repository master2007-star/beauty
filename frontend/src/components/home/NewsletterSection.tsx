import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';

export function NewsletterSection() {
  const [email, setEmail] = useState('');
  const [subscribed, setSubscribed] = useState(false);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubscribed(true);
    setEmail('');
  };

  return (
    <section className="bg-[#FFFCFA] py-16 sm:py-20">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <div className="rounded-[32px] border border-[#49353D]/15 bg-[#E5D7D3]/50 p-8 text-center sm:p-14">
          <p className="text-xs font-semibold tracking-[0.18em] text-[#49353D] uppercase">
            Weekly Price Dispatch
          </p>
          <h2 className="font-editorial mt-3 text-4xl font-medium text-[#242124] sm:text-5xl">
            Receive verified skincare price drops.
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-[#242124]/75">
            One calm editorial digest per week highlighting historical-low serums, sunscreens, and
            new clinical dupe matches.
          </p>

          {subscribed ? (
            <div className="mx-auto mt-8 inline-flex items-center gap-2 rounded-full bg-[#49353D] px-6 py-3 text-xs font-semibold text-[#FFFCFA]">
              <CheckCircle2 className="h-4 w-4 text-[#E5D7D3]" />
              You are subscribed to the PriceWise Beauty dispatch.
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              className="mx-auto mt-8 flex max-w-md flex-col gap-3 sm:flex-row"
            >
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email address"
                aria-label="Email address for newsletter"
                className="flex-1 rounded-full border border-[#49353D]/20 bg-[#FFFCFA] px-5 py-3 text-sm text-[#242124] placeholder:text-[#242124]/45 focus:border-[#49353D] focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-[#49353D] px-6 py-3 text-xs font-semibold tracking-wide text-[#FFFCFA] transition-opacity hover:opacity-95"
              >
                Subscribe
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
