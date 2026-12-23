import React from 'react';
import Navbar from '@/components/Navbar';
import Hero from '@/components/Hero';
import Features from '@/components/Features';
import Workflows from '@/components/Workflows';
import HowItWorks from '@/components/HowItWorks';
import Download from '@/components/Download';
import Footer from '@/components/Footer';

export default function Home() {
  return (
    <main data-liquid-glass-page="" id="top" className="min-h-screen">
      <Navbar />
      <Hero />
      <Features />
      <Workflows />
      <HowItWorks />
      <Download />
      <Footer />
    </main>
  );
}
