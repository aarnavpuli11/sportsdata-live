import { Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { BRAND, TAGLINE, SITE_URL } from '../lib/brand.mjs';
import Analytics from './analytics.jsx';

// Fonts are downloaded at build time and served from this site, so visitors'
// browsers never contact Google. Inter for text, JetBrains Mono for figures.
const text = Inter({ subsets: ['latin', 'latin-ext'], weight: ['400', '500', '600'], variable: '--font-text', display: 'swap' });
const mono = JetBrains_Mono({ subsets: ['latin', 'latin-ext'], weight: ['400', '500'], variable: '--font-mono', display: 'swap' });

export const metadata = {
  metadataBase: new URL(SITE_URL),
  alternates: { canonical: '/' },
  title: BRAND,
  description: TAGLINE,
  applicationName: BRAND,
  openGraph: { title: BRAND, description: TAGLINE, siteName: BRAND, type: 'website', url: SITE_URL },
};

export const viewport = { width: 'device-width', initialScale: 1, themeColor: '#09090b' };

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${text.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://cdn.nba.com" />
      </head>
      <body>{children}{process.env.VERCEL && <Analytics />}</body>
    </html>
  );
}
