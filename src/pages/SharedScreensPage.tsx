import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ROUTES } from '../lib/constants';
import { BrandLogo } from '../components/BrandLogo';

type SharedSubScreen = 'hub' | 'settings' | 'help' | 'privacy' | 'terms' | '404' | '500';

interface SharedScreensPageProps {
  darkMode: boolean;
  onToggleDarkMode: () => void;
}

export const SharedScreensPage: React.FC<SharedScreensPageProps> = ({
  darkMode,
  onToggleDarkMode,
}) => {
  const navigate = useNavigate();
  const [subScreen, setSubScreen] = useState<SharedSubScreen>('hub');
  const [helpQuery, setHelpQuery] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  const faqs = [
    {
      q: 'How are opportunities reviewed on OpportunityScout AI?',
      a: 'Submitted ventures, ideas, and talent profiles are structured with consistent summaries and optional AI-assisted review prompts to highlight key questions and missing information.',
    },
    {
      q: 'How do investors request access to confidential documents?',
      a: 'Click Express Interest on any opportunity detail page to send an indicative commitment and introduction note to the opportunity owner.',
    },
    {
      q: 'How is sample data distinguished during Phase 1?',
      a: 'All demonstration listings in Phase 1 carry clear Sample Listing labels so illustrative data is never mistaken for verified live offerings.',
    },
  ].filter(
    (f) =>
      !helpQuery.trim() ||
      f.q.toLowerCase().includes(helpQuery.toLowerCase()) ||
      f.a.toLowerCase().includes(helpQuery.toLowerCase())
  );

  return (
    <div className="min-h-screen flex flex-col justify-between bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface">
      <header className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="max-w-7xl mx-auto px-6 md:px-8 py-4 flex items-center justify-between gap-6">
          <Link to={ROUTES.home}>
            <BrandLogo variant="light" size="md" />
          </Link>

          <div className="flex items-center gap-4">
            {subScreen !== 'hub' && (
              <button
                type="button"
                onClick={() => setSubScreen('hub')}
                className="text-label-lg text-light-primary hover:underline cursor-pointer"
              >
                All Shared Screens
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate(ROUTES.home)}
              className="px-4 py-2 rounded border border-light-outline-variant text-label-lg cursor-pointer"
            >
              Return Home
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-8 py-14">
        {subScreen === 'hub' && (
          <section className="max-w-3xl w-full flex flex-col gap-6">
            <h1 className="font-headline text-headline-lg text-center">Shared Screens</h1>

            {/* 6 Utility Tiles */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-stretch">
              <button
                type="button"
                onClick={() => setSubScreen('settings')}
                className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-6 flex flex-col items-center justify-center gap-3 hover:border-light-primary transition-colors h-full cursor-pointer"
              >
                <span className="material-symbols-outlined text-[32px]" aria-hidden="true">settings</span>
                <span className="font-body text-title-md">Settings</span>
              </button>
              <button
                type="button"
                onClick={() => setSubScreen('help')}
                className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-6 flex flex-col items-center justify-center gap-3 hover:border-light-primary transition-colors h-full cursor-pointer"
              >
                <span className="material-symbols-outlined text-[32px]" aria-hidden="true">help</span>
                <span className="font-body text-title-md">Help Centre</span>
              </button>
              <button
                type="button"
                onClick={() => setSubScreen('privacy')}
                className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-6 flex flex-col items-center justify-center gap-3 hover:border-light-primary transition-colors h-full cursor-pointer"
              >
                <span className="material-symbols-outlined text-[32px]" aria-hidden="true">description</span>
                <span className="font-body text-title-md">Privacy Policy</span>
              </button>
              <button
                type="button"
                onClick={() => setSubScreen('terms')}
                className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-6 flex flex-col items-center justify-center gap-3 hover:border-light-primary transition-colors h-full cursor-pointer"
              >
                <span className="material-symbols-outlined text-[32px]" aria-hidden="true">gavel</span>
                <span className="font-body text-title-md">Terms &amp; Conditions</span>
              </button>
              <button
                type="button"
                onClick={() => setSubScreen('404')}
                className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-6 flex flex-col items-center justify-center gap-3 hover:border-light-primary transition-colors h-full cursor-pointer"
              >
                <span className="font-headline text-headline-md tabular-nums">404</span>
                <span className="font-body text-title-md">404 Page</span>
              </button>
              <button
                type="button"
                onClick={() => setSubScreen('500')}
                className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-6 flex flex-col items-center justify-center gap-3 hover:border-light-primary transition-colors h-full cursor-pointer"
              >
                <span className="material-symbols-outlined text-[32px]" aria-hidden="true">error_outline</span>
                <span className="font-body text-title-md">500 Error</span>
              </button>
            </div>

            {/* Operation Successful Banner */}
            <div role="status" className="bg-success-container border border-success rounded-md p-5 flex items-center gap-4">
              <div className="w-10 h-10 rounded-full bg-success text-on-success flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[24px]" aria-hidden="true">check</span>
              </div>
              <div>
                <p className="font-body text-title-md text-on-success-container">Operation Successful!</p>
                <p className="font-body text-body-md text-on-success-container">Your action was completed successfully.</p>
              </div>
            </div>
          </section>
        )}

        {subScreen === 'settings' && (
          <section className="max-w-xl w-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-lg p-8 flex flex-col gap-6">
            <h1 className="font-headline text-headline-md">Settings</h1>
            <div className="flex items-center justify-between py-3 border-b border-light-outline-variant">
              <div>
                <p className="text-title-md">Appearance Theme</p>
                <p className="text-body-sm text-light-on-surface-variant">Switch between Warm Ivory and Deep Espresso surfaces</p>
              </div>
              <button
                type="button"
                onClick={onToggleDarkMode}
                className="px-4 py-2 rounded border border-light-outline-variant bg-light-surface-container-low text-label-lg cursor-pointer"
              >
                {darkMode ? 'Switch to Light' : 'Switch to Dark'}
              </button>
            </div>
            <div className="flex items-center justify-between py-3 border-b border-light-outline-variant">
              <div>
                <p className="text-title-md">Deal Digest Notifications</p>
                <p className="text-body-sm text-light-on-surface-variant">Weekly summary of verified listings in selected markets</p>
              </div>
              <input type="checkbox" defaultChecked className="rounded border-light-outline-variant text-light-primary" />
            </div>
            {savedNotice && (
              <p className="text-body-sm text-success font-medium">Preferences saved.</p>
            )}
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setSavedNotice(true)}
                className="px-5 py-2.5 rounded bg-light-primary text-light-on-primary text-label-lg cursor-pointer"
              >
                Save Settings
              </button>
            </div>
          </section>
        )}

        {subScreen === 'help' && (
          <section className="max-w-2xl w-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-lg p-8 flex flex-col gap-6">
            <h1 className="font-headline text-headline-md">Help Centre</h1>
            <input
              type="search"
              value={helpQuery}
              onChange={(e) => setHelpQuery(e.target.value)}
              placeholder="Search help articles..."
              className="w-full px-4 py-2.5 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md"
            />
            <div className="divide-y divide-light-outline-variant">
              {faqs.map((f) => (
                <div key={f.q} className="py-4">
                  <h2 className="text-title-md mb-1">{f.q}</h2>
                  <p className="text-body-md text-light-on-surface-variant">{f.a}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {subScreen === 'privacy' && (
          <section className="max-w-2xl w-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-lg p-8 flex flex-col gap-4">
            <h1 className="font-headline text-headline-md">Privacy Policy</h1>
            <p className="text-body-md text-light-on-surface-variant leading-relaxed">
              OpportunityScout AI protects founder intellectual property, financial statements, and investor mandate details under strict confidentiality controls. Confidential documents in deal data rooms are shared only after an Opportunity Owner explicitly approves an investor interest request.
            </p>
          </section>
        )}

        {subScreen === 'terms' && (
          <section className="max-w-2xl w-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-lg p-8 flex flex-col gap-4">
            <h1 className="font-headline text-headline-md">Terms &amp; Conditions</h1>
            <p className="text-body-md text-light-on-surface-variant leading-relaxed">
              OpportunityScout AI provides market discovery and AI-assisted due diligence summaries for informational purposes. All investment commitments and legal agreements are executed directly between verified counterparties and their legal counsel.
            </p>
          </section>
        )}

        {subScreen === '404' && (
          <section className="max-w-lg w-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-lg p-10 text-center flex flex-col items-center gap-4">
            <p className="font-headline text-display-lg text-light-primary tabular-nums">404</p>
            <h1 className="font-headline text-headline-sm">Page Not Found</h1>
            <p className="text-body-md text-light-on-surface-variant">
              The opportunity or workspace route you requested could not be located.
            </p>
            <button
              type="button"
              onClick={() => navigate(ROUTES.discover)}
              className="mt-2 px-5 py-2.5 rounded bg-light-primary text-light-on-primary text-label-lg cursor-pointer"
            >
              Return to Discover
            </button>
          </section>
        )}

        {subScreen === '500' && (
          <section className="max-w-lg w-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-lg p-10 text-center flex flex-col items-center gap-4">
            <span className="material-symbols-outlined text-[48px] text-light-error">error_outline</span>
            <h1 className="font-headline text-headline-sm">Temporary Service Disruption (500)</h1>
            <p className="text-body-md text-light-on-surface-variant">
              We encountered an unexpected error processing your request. Please retry or return to the main directory.
            </p>
            <button
              type="button"
              onClick={() => setSubScreen('hub')}
              className="mt-2 px-5 py-2.5 rounded bg-light-primary text-light-on-primary text-label-lg cursor-pointer"
            >
              Retry Request
            </button>
          </section>
        )}
      </main>
    </div>
  );
};
