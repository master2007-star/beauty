import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { AnnouncementBar } from '@/components/AnnouncementBar';
import { AuthModal } from '@/components/AuthModal';
import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';

export function MainLayout() {
  const [authOpen, setAuthOpen] = useState(false);

  return (
    <div className="flex min-h-screen flex-col bg-[#F5F0EB] text-[#242124]">
      <AnnouncementBar />
      <Navbar onOpenAuth={() => setAuthOpen(true)} />
      <main className="flex-1">
        <Outlet />
      </main>
      <Footer />
      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
    </div>
  );
}
