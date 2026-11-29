import { LogOut, User as UserIcon } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '@/context/contextObjects';
import type { UserProfile } from '@/types';
import { getUserProfile, updateUserProfile } from '@/utils/api';

export function ProfilePage() {
  const { user, isAuthenticated, logout } = useAuth();
  const [skinType, setSkinType] = useState<UserProfile['skin_type']>('combination');
  const [budgetMax, setBudgetMax] = useState<number>(2000);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) return;
    getUserProfile().then(({ profile }) => {
      if (profile?.skin_type) setSkinType(profile.skin_type);
      if (typeof profile?.budget_max === 'number') setBudgetMax(profile.budget_max);
    });
  }, [isAuthenticated]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    const res = await updateUserProfile({
      skin_type: skinType,
      budget_max: budgetMax,
    });
    setSaving(false);
    setStatusMsg(
      res.success ? 'Beauty profile preferences saved.' : (res.error ?? 'Could not save profile.')
    );
  };

  return (
    <div className="bg-[#F5F0EB] py-12 sm:py-16">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-[0.18em] text-[#49353D] uppercase">
          <UserIcon className="h-4 w-4" />
          Account &amp; Skin Preferences
        </div>
        <h1 className="font-editorial mt-2 text-4xl font-medium text-[#242124] sm:text-5xl">
          Beauty Profile
        </h1>

        {!isAuthenticated ? (
          <div className="mt-8 rounded-[28px] border border-[#49353D]/12 bg-[#FFFCFA] p-8">
            <p className="font-editorial text-2xl text-[#242124]">Sign in required</p>
            <p className="mt-2 text-sm text-[#242124]/70">
              Use the Sign In button in the top navigation bar to access and sync your skincare
              profile.
            </p>
          </div>
        ) : (
          <div className="mt-8 rounded-[28px] border border-[#49353D]/12 bg-[#FFFCFA] p-8">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#49353D]/10 pb-6">
              <div>
                <p className="font-editorial text-2xl font-medium text-[#242124]">{user?.name}</p>
                <p className="text-sm text-[#242124]/65">{user?.email}</p>
              </div>
              <button
                type="button"
                onClick={logout}
                className="inline-flex items-center gap-2 rounded-full border border-[#49353D]/25 px-4 py-2 text-xs font-semibold text-[#242124] hover:bg-[#E5D7D3]/50"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-6 space-y-5">
              <div>
                <label className="mb-1.5 block text-xs font-semibold tracking-wider text-[#49353D] uppercase">
                  Skin Type
                </label>
                <select
                  value={skinType}
                  onChange={(e) => setSkinType(e.target.value as UserProfile['skin_type'])}
                  className="w-full rounded-xl border border-[#49353D]/20 bg-[#F5F0EB]/60 px-4 py-2.5 text-sm text-[#242124]"
                >
                  <option value="oily">Oily</option>
                  <option value="dry">Dry</option>
                  <option value="combination">Combination</option>
                  <option value="sensitive">Sensitive</option>
                  <option value="normal">Normal</option>
                  <option value="unsure">Unsure</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold tracking-wider text-[#49353D] uppercase">
                  Maximum Budget Preference (INR)
                </label>
                <select
                  value={budgetMax}
                  onChange={(e) => setBudgetMax(Number(e.target.value))}
                  className="w-full rounded-xl border border-[#49353D]/20 bg-[#F5F0EB]/60 px-4 py-2.5 text-sm text-[#242124]"
                >
                  <option value={800}>Budget-Friendly (Up to ₹800)</option>
                  <option value={2000}>Mid-Range (Up to ₹2,000)</option>
                  <option value={5000}>Prestige &amp; Luxury (Up to ₹5,000+)</option>
                </select>
              </div>

              {statusMsg && (
                <p className="rounded-xl bg-[#E5D7D3]/60 px-4 py-2 text-xs font-medium text-[#49353D]">
                  {statusMsg}
                </p>
              )}

              <button
                type="submit"
                disabled={saving}
                className="rounded-full bg-[#49353D] px-6 py-3 text-xs font-semibold text-[#FFFCFA] transition hover:opacity-95 disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save Preferences'}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
