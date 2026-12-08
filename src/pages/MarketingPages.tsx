import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { BrainCircuit, Compass, Handshake, UserPlus, CheckCircle2, X } from 'lucide-react';
import { IMAGES } from '../data/seed';
import { ROUTES } from '../lib/constants';
import { UserProfile } from '../types';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { SafeImage } from '../components/SafeImage';

export const HowItWorksPage: React.FC = () => {
  const steps = [
    {
      icon: UserPlus,
      title: '1. Create Your Profile',
      desc: 'Sign up as an Investor or Opportunity Owner and define your sector, stage, and regional focus.',
    },
    {
      icon: Compass,
      title: '2. Submit or Discover Opportunities',
      desc: 'Present your business, idea, or talent clearly—or filter opportunities across categories and sectors.',
    },
    {
      icon: BrainCircuit,
      title: '3. Explore AI Insights',
      desc: 'Review structured AI summaries, category alignment, missing-information checks, and review questions.',
    },
    {
      icon: Handshake,
      title: '4. Connect & Track Progress',
      desc: 'Express interest, unlock confidential documents upon mutual approval, and track milestones.',
    },
  ];

  return (
    <main className="flex-1 flex flex-col items-center justify-center px-6 md:px-8 py-14 gap-10">
      <section className="max-w-6xl w-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg p-8 md:p-12 shadow-xs flex flex-col items-center gap-12">
        <div className="text-center flex flex-col gap-3 max-w-2xl">
          <h1 className="font-headline text-display-lg text-charcoal dark:text-dark-on-surface text-balance">
            How It Works
          </h1>
          <p className="font-body text-body-lg text-light-on-surface-variant dark:text-dark-on-surface-variant">
            A simple process to discover, evaluate and connect.
          </p>
        </div>

        <div className="w-full grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 items-start">
          {steps.map((step) => {
            const Icon = step.icon;
            return (
              <div key={step.title} className="flex flex-col items-center text-center gap-4">
                <div className="w-20 h-20 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-center text-light-primary dark:text-dark-primary shadow-xs">
                  <Icon className="w-8 h-8" aria-hidden="true" />
                </div>
                <h2 className="font-body text-title-md text-charcoal dark:text-dark-on-surface">
                  {step.title}
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {step.desc}
                </p>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
          <Link to={ROUTES.register}>
            <Button variant="primary" size="lg">
              Create Your Account
            </Button>
          </Link>
          <Link to={ROUTES.discover}>
            <Button variant="outline" size="lg">
              Explore Opportunities
            </Button>
          </Link>
        </div>
      </section>
    </main>
  );
};

export const AboutPage: React.FC = () => {
  return (
    <main className="flex-1 flex flex-col items-center justify-center px-6 md:px-8 py-14 gap-10">
      {/* Main About Split matching Stitch Screen 5 */}
      <section className="max-w-6xl w-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg overflow-hidden shadow-xs grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-6 p-8 md:p-12 flex flex-col justify-center gap-6">
          <h1 className="font-headline text-headline-lg text-charcoal dark:text-dark-on-surface text-balance">
            About OpportunityScout AI
          </h1>
          <p className="font-body text-body-lg text-charcoal dark:text-dark-on-surface max-w-prose">
            Our mission is to make opportunities easier to discover and evaluate.
          </p>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-prose">
            OpportunityScout AI connects entrepreneurs, business owners, innovators, and skilled individuals seeking capital or strategic backing with investors and organizations looking for well-structured opportunities.
          </p>
          <div className="pt-2 flex flex-wrap gap-3">
            <Link to={ROUTES.howItWorks}>
              <Button variant="primary" size="lg">
                How It Works
              </Button>
            </Link>
            <Link to={ROUTES.discover}>
              <Button variant="outline" size="lg">
                Explore Opportunities
              </Button>
            </Link>
          </div>
        </div>
        <div className="lg:col-span-6">
          <SafeImage
            src={IMAGES.aboutFounder}
            alt="OpportunityScout AI leadership collaborating in a modern glass office"
            fallbackTitle="OpportunityScout AI"
            className="w-full h-full min-h-[360px] object-cover"
          />
        </div>
      </section>

      {/* Mission, Vision & Ecosystem Connection (No invented history or fake statistics) */}
      <section className="max-w-6xl w-full grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
        <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-7 flex flex-col gap-3">
          <h2 className="font-headline text-headline-sm text-charcoal dark:text-dark-on-surface">
            Platform Mission
          </h2>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Lower the friction between high-potential builders and aligned capital by bringing clarity, structured documentation, and objective AI-assisted review to early discovery.
          </p>
        </article>

        <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-7 flex flex-col gap-3">
          <h2 className="font-headline text-headline-sm text-charcoal dark:text-dark-on-surface">
            Our Vision
          </h2>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            A trusted marketplace where promising businesses, early ideas, and exceptional talent are evaluated on merit, readiness, and clear alignment with investor mandates.
          </p>
        </article>

        <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-7 flex flex-col gap-3">
          <h2 className="font-headline text-headline-sm text-charcoal dark:text-dark-on-surface">
            How We Connect the Ecosystem
          </h2>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Opportunity Owners present businesses, ideas, or talent with privacy controls. Investors discover curated categories, inspect AI readiness insights, and initiate direct connections.
          </p>
        </article>
      </section>
    </main>
  );
};

interface PricingPageProps {
  currentPlan: UserProfile['plan'];
  onSelectPlan: (plan: UserProfile['plan']) => void;
}

export const PricingPage: React.FC<PricingPageProps> = ({ currentPlan, onSelectPlan }) => {
  const [selectedPlanModal, setSelectedPlanModal] = useState<UserProfile['plan'] | null>(null);
  const [enterpriseEmail, setEnterpriseEmail] = useState('');
  const [confirmed, setConfirmed] = useState(false);

  const handleConfirmPlan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlanModal) return;
    onSelectPlan(selectedPlanModal);
    setConfirmed(true);
    setTimeout(() => {
      setConfirmed(false);
      setSelectedPlanModal(null);
      setEnterpriseEmail('');
    }, 1300);
  };

  return (
    <main className="flex-1 flex items-center justify-center px-6 md:px-8 py-14">
      <section className="max-w-5xl w-full flex flex-col items-center gap-10">
        <div className="text-center flex flex-col gap-2">
          <h1 className="font-headline text-display-lg text-charcoal dark:text-dark-on-surface text-balance">
            Choose Your Plan
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Powered by Paystack (currently in Test Mode). Subscriptions activate strictly after server-side payment verification.
          </p>
        </div>

        <div className="w-full grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
          <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-8 shadow-xs flex flex-col justify-between text-center h-full">
            <div className="flex flex-col gap-3">
              <h2 className="font-body text-title-lg text-charcoal dark:text-dark-on-surface">Free</h2>
              <p className="font-body text-body-md text-light-on-surface-variant">
                Explore opportunities with basic features
              </p>
              <p className="font-headline text-headline-lg text-charcoal dark:text-dark-on-surface py-4 tabular-nums">
                $0
              </p>
            </div>
            <Button type="button" variant="primary" size="lg" className="w-full" onClick={() => setSelectedPlanModal('Free')}>
              {currentPlan === 'Free' ? 'Current Selection' : 'Get Started'}
            </Button>
          </article>

          <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border-2 border-light-primary rounded-md p-8 shadow-xs flex flex-col justify-between text-center h-full">
            <div className="flex flex-col gap-3">
              <h2 className="font-body text-title-lg text-charcoal dark:text-dark-on-surface">
                Investor Premium
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant">
                Unlock advanced insights and priority access
              </p>
              <p className="font-headline text-headline-lg text-charcoal dark:text-dark-on-surface py-4 tabular-nums">
                $49/month
              </p>
            </div>
            <Button
              type="button"
              variant="primary"
              size="lg"
              className="w-full"
              onClick={() => setSelectedPlanModal('Investor Premium')}
            >
              {currentPlan === 'Investor Premium' ? 'Selected Plan' : 'Preview Plan'}
            </Button>
          </article>

          <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-8 shadow-xs flex flex-col justify-between text-center h-full">
            <div className="flex flex-col gap-3">
              <h2 className="font-body text-title-lg text-charcoal dark:text-dark-on-surface">
                Investor Enterprise
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant">
                Tailored solutions for institutional investors
              </p>
              <p className="font-headline text-headline-md text-charcoal dark:text-dark-on-surface py-4">
                Contact Us
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="w-full"
              onClick={() => setSelectedPlanModal('Investor Enterprise')}
            >
              Get In Touch
            </Button>
          </article>
        </div>
      </section>

      {selectedPlanModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-lg p-6 shadow-lg flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-sm">{selectedPlanModal}</h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setSelectedPlanModal(null)}
                className="w-8 h-8 rounded-full hover:bg-light-surface-container-low flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {confirmed ? (
              <div className="bg-success-container border border-success rounded-md p-4 flex items-center gap-3 text-on-success-container">
                <CheckCircle2 className="w-5 h-5 shrink-0" />
                <p className="font-body text-body-md">Plan preference recorded for {selectedPlanModal}.</p>
              </div>
            ) : (
              <form onSubmit={handleConfirmPlan} className="flex flex-col gap-4">
                <p className="text-body-md text-light-on-surface-variant">
                  {selectedPlanModal === 'Investor Enterprise'
                    ? 'Leave your work email for enterprise onboarding once Paystack live billing launches.'
                    : `Save ${selectedPlanModal} as your preferred tier. Paystack is currently configured for Test Mode only; no live charges will be processed.`}
                </p>
                {selectedPlanModal === 'Investor Enterprise' && (
                  <Input
                    type="email"
                    required
                    value={enterpriseEmail}
                    onChange={(e) => setEnterpriseEmail(e.target.value)}
                    placeholder="partnerships@firm.com"
                  />
                )}
                <div className="flex justify-end gap-3">
                  <Button type="button" variant="outline" onClick={() => setSelectedPlanModal(null)}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary">
                    Confirm
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </main>
  );
};
