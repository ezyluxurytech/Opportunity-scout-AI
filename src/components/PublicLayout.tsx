import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X, ArrowRight } from 'lucide-react';
import { AccountRole } from '../types';
import { ROUTES } from '../lib/constants';
import { BrandLogo } from './BrandLogo';
import { Button } from './ui/button';

interface PublicLayoutProps {
  currentRole: AccountRole | null;
  minimalHeader?: boolean;
  children: React.ReactNode;
}

export const PublicLayout: React.FC<PublicLayoutProps> = ({
  currentRole,
  minimalHeader = false,
  children,
}) => {
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const dashboardPath =
    currentRole === 'admin'
      ? ROUTES.admin
      : currentRole === 'investor'
      ? ROUTES.investor
      : ROUTES.owner;

  const navLinks = [
    { label: 'Discover', to: ROUTES.discover },
    { label: 'How It Works', to: ROUTES.howItWorks },
    { label: 'Pricing', to: ROUTES.pricing },
    { label: 'About', to: ROUTES.about },
    ...(!currentRole ? [{ label: 'Login', to: ROUTES.login }] : []),
  ];

  const isActive = (path: string) => {
    if (path === ROUTES.discover) {
      return location.pathname === ROUTES.discover || location.pathname.startsWith('/opportunities/');
    }
    return location.pathname === path;
  };

  return (
    <div className="min-h-screen flex flex-col justify-between bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface">
      <header className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant sticky top-0 z-30">
        {minimalHeader ? (
          <div className="max-w-5xl mx-auto px-6 md:px-8 py-4 flex items-center justify-center">
            <Link to={ROUTES.home} className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary rounded">
              <BrandLogo variant="light" size="md" />
            </Link>
          </div>
        ) : (
          <div className="max-w-7xl mx-auto px-6 md:px-8 py-4 flex items-center justify-between gap-8">
            {/* Zone 1: Consistent OpportunityScout Logo */}
            <Link to={ROUTES.home} className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary rounded">
              <BrandLogo variant="light" size="md" />
            </Link>

            {/* Zone 2: 4 Concise Single-Line Navigation Links */}
            <nav aria-label="Primary Navigation" className="hidden lg:flex items-center gap-8">
              {navLinks.map((link) => (
                <Link
                  key={link.to}
                  to={link.to}
                  className={`font-body text-label-lg whitespace-nowrap shrink-0 pb-0.5 border-b-2 transition-colors ${
                    isActive(link.to)
                      ? 'text-light-primary dark:text-dark-primary border-light-primary dark:border-dark-primary'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant border-transparent hover:text-charcoal dark:hover:text-dark-on-surface'
                  }`}
                >
                  {link.label}
                </Link>
              ))}
            </nav>

            {/* Zone 3: 1 Primary CTA + Mobile Toggle */}
            <div className="flex items-center gap-3 shrink-0">
              <Link to={currentRole ? dashboardPath : ROUTES.register} className="hidden sm:inline-flex">
                <Button variant="primary" size="md">
                  {currentRole ? 'Open Workspace' : 'Get Started'}
                </Button>
              </Link>
              <button
                type="button"
                aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={mobileMenuOpen}
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                className="lg:hidden w-11 h-11 rounded border border-light-outline-variant flex items-center justify-center text-charcoal dark:text-dark-on-surface hover:bg-light-surface-container-low cursor-pointer"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>
        )}

        {/* Mobile Responsive Drawer */}
        {!minimalHeader && mobileMenuOpen && (
          <div className="lg:hidden border-t border-light-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-6 py-4 flex flex-col gap-2">
            <Link
              to={ROUTES.home}
              onClick={() => setMobileMenuOpen(false)}
              className="py-3 px-2 text-label-lg text-charcoal dark:text-dark-on-surface border-b border-light-outline-variant/60"
            >
              Home
            </Link>
            {navLinks.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                onClick={() => setMobileMenuOpen(false)}
                className={`py-3 px-2 text-label-lg border-b border-light-outline-variant/60 ${
                  isActive(link.to)
                    ? 'text-light-primary font-semibold'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                }`}
              >
                {link.label}
              </Link>
            ))}
            <div className="pt-3">
              <Link
                to={currentRole ? dashboardPath : ROUTES.register}
                onClick={() => setMobileMenuOpen(false)}
                className="block"
              >
                <Button variant="primary" size="lg" className="w-full">
                  {currentRole ? 'Open Workspace' : 'Get Started'}
                </Button>
              </Link>
            </div>
          </div>
        )}
      </header>

      <div className="flex-1 flex flex-col">{children}</div>

      {/* Brand Charcoal Footer */}
      <footer className="bg-charcoal text-cream border-t border-gold-accent/20 mt-12">
        <div className="max-w-7xl mx-auto px-6 md:px-8 py-10 flex flex-col gap-8">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex flex-col gap-3">
              <Link to={ROUTES.home}>
                <BrandLogo variant="dark" size="md" />
              </Link>
              <p className="font-headline text-body-lg italic text-sidebar-muted max-w-md">
                Where Great Ideas Meet the Right Investors.
              </p>
            </div>

            <nav aria-label="Footer Navigation" className="flex flex-wrap items-center gap-x-6 gap-y-2 text-body-md text-sidebar-muted">
              <Link to={ROUTES.discover} className="hover:text-cream transition-colors">
                Discover Opportunities
              </Link>
              <Link to={ROUTES.howItWorks} className="hover:text-cream transition-colors">
                How It Works
              </Link>
              <Link to={ROUTES.about} className="hover:text-cream transition-colors">
                About
              </Link>
              <Link to={ROUTES.pricing} className="hover:text-cream transition-colors">
                Pricing
              </Link>
              <Link to={ROUTES.shared} className="hover:text-cream transition-colors">
                Help &amp; Legal
              </Link>
            </nav>

            <Link to={currentRole ? dashboardPath : ROUTES.register}>
              <Button variant="gold" size="md">
                <span>{currentRole ? 'Open Workspace' : 'Get Started Today'}</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            </Link>
          </div>

          <div className="pt-6 border-t border-white/10 flex flex-wrap items-center justify-between gap-4 text-body-sm text-sidebar-muted">
            <span>© {new Date().getFullYear()} OpportunityScout. All rights reserved.</span>
            <div className="flex items-center gap-5">
              <Link to={ROUTES.shared} className="hover:text-cream transition-colors">
                Privacy Policy
              </Link>
              <Link to={ROUTES.shared} className="hover:text-cream transition-colors">
                Terms &amp; Conditions
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
