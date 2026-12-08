import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Briefcase,
  Lightbulb,
  Users,
  UserPlus,
  Compass,
  BrainCircuit,
  Handshake,
  HelpCircle,
  ShieldCheck,
  FileSearch,
} from 'lucide-react';
import { IMAGES } from '../data/seed';
import { ROUTES } from '../lib/constants';
import { Button } from '../components/ui/button';
import { SafeImage } from '../components/SafeImage';

export const LandingPage: React.FC = () => {
  const categories = [
    {
      name: 'Business',
      icon: Briefcase,
      summary:
        'Established and early-stage ventures presenting clear operational traction, market demand, and structured growth plans.',
      to: `${ROUTES.discover}?category=Business`,
      image: IMAGES.solarEnergy,
      imageAlt: 'Commercial clean energy business arrays',
    },
    {
      name: 'Ideas',
      icon: Lightbulb,
      summary:
        'Promising pre-commercial concepts, prototypes, and research-backed innovations seeking early validation and seed partners.',
      to: `${ROUTES.discover}?category=Ideas`,
      image: IMAGES.agritechGreenhouse,
      imageAlt: 'Agricultural greenhouse innovation prototype',
    },
    {
      name: 'Talent',
      icon: Users,
      summary:
        'Domain-specialist operators, technical founders, and venture leaders seeking aligned capital partners and executive mandates.',
      to: `${ROUTES.discover}?category=Talent`,
      image: IMAGES.healthtechPlatform,
      imageAlt: 'Healthcare domain specialist reviewing diagnostics',
    },
  ];

  const steps = [
    {
      step: '01',
      icon: UserPlus,
      title: 'Create Your Profile',
      desc: 'Choose Investor or Opportunity Owner and define your sector, stage, and geographic focus.',
    },
    {
      step: '02',
      icon: Compass,
      title: 'Submit or Discover Opportunities',
      desc: 'Present a structured opportunity profile or filter businesses, ideas, and talent by sector and location.',
    },
    {
      step: '03',
      icon: BrainCircuit,
      title: 'Explore AI Insights',
      desc: 'Review structured AI summaries, category suggestions, missing-information checks, and review questions.',
    },
    {
      step: '04',
      icon: Handshake,
      title: 'Connect & Track Progress',
      desc: 'Express interest, exchange documents with privacy controls, and follow deal milestones directly.',
    },
  ];

  return (
    <main className="flex-1 flex flex-col">
      {/* 1. Hero Section */}
      <section className="max-w-7xl w-full mx-auto px-6 md:px-8 pt-12 pb-16 md:pt-16 md:pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center gap-6">
            <p className="font-body text-label-md text-light-primary dark:text-dark-primary tracking-wide">
              Intelligent Opportunity Discovery &amp; Evaluation
            </p>
            <h1 className="font-headline text-display-lg text-charcoal dark:text-dark-on-surface text-balance">
              Where Great Ideas Meet the Right Investors.
            </h1>
            <p className="font-body text-body-lg text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-xl text-pretty">
              Discover promising businesses, showcase innovative ideas and connect with investors through an intelligent platform.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <Link to={ROUTES.register}>
                <Button variant="primary" size="lg">
                  <span>Get Started</span>
                  <ArrowRight className="w-4 h-4" />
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
            <div className="h-full min-h-[340px] md:min-h-[420px] rounded-lg overflow-hidden border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest shadow-sm relative">
              <SafeImage
                src={IMAGES.aboutFounder}
                alt="Entrepreneurs and investors collaborating in a warm sunlit boardroom"
                fallbackTitle="OpportunityScout AI"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-charcoal/85 via-charcoal/45 to-transparent p-6 text-cream">
                <p className="font-headline text-title-lg">
                  Structured Discovery Across Businesses, Ideas &amp; Talent
                </p>
                <p className="font-body text-body-sm text-cream/85 mt-1">
                  Built for clarity, disciplined evaluation, and trusted introductions.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Categories Section: Business, Ideas, Talent */}
      <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border-y border-light-outline-variant dark:border-dark-outline-variant py-16">
        <div className="max-w-7xl mx-auto px-6 md:px-8 flex flex-col gap-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="flex flex-col gap-2 max-w-2xl">
              <h2 className="font-headline text-headline-lg text-charcoal dark:text-dark-on-surface">
                Three Pillars of Opportunity
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Explore structured listings across operating businesses, early concepts, and specialized venture talent.
              </p>
            </div>
            <Link
              to={ROUTES.discover}
              className="inline-flex items-center gap-1.5 font-body text-label-lg text-light-primary dark:text-dark-primary hover:underline whitespace-nowrap shrink-0"
            >
              <span>View All Sample Listings</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
            {categories.map((cat) => {
              const Icon = cat.icon;
              return (
                <article
                  key={cat.name}
                  className="bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-md overflow-hidden flex flex-col justify-between h-full"
                >
                  <div>
                    <SafeImage
                      src={cat.image}
                      alt={cat.imageAlt}
                      fallbackTitle={cat.name}
                      className="w-full h-44 object-cover"
                    />
                    <div className="p-6 flex flex-col gap-3">
                      <div className="flex items-center gap-2.5 text-light-primary dark:text-dark-primary">
                        <Icon className="w-5 h-5" aria-hidden="true" />
                        <h3 className="font-headline text-headline-sm text-charcoal dark:text-dark-on-surface">
                          {cat.name}
                        </h3>
                      </div>
                      <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {cat.summary}
                      </p>
                    </div>
                  </div>
                  <div className="px-6 pb-6">
                    <Link
                      to={cat.to}
                      className="inline-flex items-center gap-1.5 font-body text-label-lg text-light-primary dark:text-dark-primary hover:underline"
                    >
                      <span>Explore {cat.name}</span>
                      <ArrowRight className="w-4 h-4" />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. How It Works Sequence */}
      <section className="max-w-7xl w-full mx-auto px-6 md:px-8 py-16">
        <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg p-8 md:p-12 flex flex-col gap-10">
          <div className="text-center max-w-2xl mx-auto flex flex-col gap-2">
            <h2 className="font-headline text-headline-lg text-charcoal dark:text-dark-on-surface">
              How It Works
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              A disciplined four-step workflow designed to take opportunities from discovery to direct connection.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 items-start">
            {steps.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.step} className="flex flex-col items-center text-center gap-4">
                  <div className="w-16 h-16 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant flex items-center justify-center text-light-primary dark:text-dark-primary">
                    <Icon className="w-7 h-7" aria-hidden="true" />
                  </div>
                  <h3 className="font-body text-title-md text-charcoal dark:text-dark-on-surface">
                    {item.step}. {item.title}
                  </h3>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {item.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4. AI Analysis Preview Section */}
      <section className="max-w-7xl w-full mx-auto px-6 md:px-8 pb-16">
        <div className="rounded-lg overflow-hidden border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container shadow-sm">
          {/* Dark Charcoal Banner */}
          <div className="bg-charcoal text-cream px-8 py-8 flex flex-wrap items-center justify-between gap-4 border-b border-gold-accent/30">
            <div className="flex flex-col gap-1">
              <span className="font-body text-label-md text-gold-accent">
                Illustrative Evaluation Preview
              </span>
              <h2 className="font-headline text-headline-md text-cream">
                AI-Assisted Opportunity Analysis
              </h2>
            </div>
            <Link to={ROUTES.discover}>
              <Button variant="gold" size="sm">
                Inspect Sample Listings
              </Button>
            </Link>
          </div>

          {/* 2-Column Structured Preview matching Stitch Screen 10 */}
          <div className="p-8 grid grid-cols-1 md:grid-cols-2 gap-8">
            <div className="flex flex-col gap-5">
              <div>
                <h3 className="font-body text-title-md text-charcoal dark:text-dark-on-surface mb-1.5">
                  Executive Summary
                </h3>
                <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Synthesizes each opportunity&apos;s operating model, sector alignment, and core value proposition into a concise brief for faster initial screening.
                </p>
              </div>
              <div>
                <h3 className="font-body text-title-md text-charcoal dark:text-dark-on-surface mb-1.5">
                  Category &amp; Missing Information Check
                </h3>
                <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Automatically suggests primary sector classification and highlights gaps—such as financial projections or partner agreements—before investor review.
                </p>
              </div>
            </div>

            <div className="bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-md p-6 flex flex-col gap-4">
              <h3 className="font-body text-title-md text-charcoal dark:text-dark-on-surface">
                Sample Due-Diligence Prompts
              </h3>
              <ul className="flex flex-col gap-3 text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <li className="flex items-start gap-2.5">
                  <HelpCircle className="w-4 h-4 text-light-primary shrink-0 mt-1" aria-hidden="true" />
                  <span>What is the expected payback horizon and capital allocation plan?</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <HelpCircle className="w-4 h-4 text-light-primary shrink-0 mt-1" aria-hidden="true" />
                  <span>Which local operating or distribution partners anchor execution?</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <FileSearch className="w-4 h-4 text-light-primary shrink-0 mt-1" aria-hidden="true" />
                  <span>Are supporting financial projections prepared for data-room review?</span>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Investor & Opportunity Owner Connection Explanation */}
      <section className="bg-soft-beige/55 dark:bg-dark-surface-container-low border-y border-light-outline-variant dark:border-dark-outline-variant py-16">
        <div className="max-w-7xl mx-auto px-6 md:px-8 flex flex-col gap-10">
          <div className="text-center max-w-2xl mx-auto flex flex-col gap-2">
            <h2 className="font-headline text-headline-lg text-charcoal dark:text-dark-on-surface">
              Built for Both Sides of the Table
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Clear roles, privacy-first document sharing, and structured introductions between founders and capital.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-stretch">
            <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md overflow-hidden flex flex-col justify-between">
              <div>
                <SafeImage
                  src={IMAGES.investorPortrait}
                  alt="Investor reviewing emerging market opportunities"
                  fallbackTitle="For Investors"
                  className="w-full h-56 object-cover"
                />
                <div className="p-6 flex flex-col gap-3">
                  <h3 className="font-headline text-headline-sm text-charcoal dark:text-dark-on-surface">
                    For Investors &amp; Organizations
                  </h3>
                  <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Filter businesses, ideas, and executive talent by sector and geography, review AI-structured briefs, bookmark promising profiles, and initiate direct introductions.
                  </p>
                </div>
              </div>
              <div className="px-6 pb-6">
                <Link to={`${ROUTES.register}?role=investor`}>
                  <Button variant="outline" size="md">
                    Join as an Investor
                  </Button>
                </Link>
              </div>
            </div>

            <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md overflow-hidden flex flex-col justify-between">
              <div>
                <SafeImage
                  src={IMAGES.ownerPortrait}
                  alt="Opportunity owner presenting a venture"
                  fallbackTitle="For Opportunity Owners"
                  className="w-full h-56 object-cover"
                />
                <div className="p-6 flex flex-col gap-3">
                  <h3 className="font-headline text-headline-sm text-charcoal dark:text-dark-on-surface">
                    For Opportunity Owners
                  </h3>
                  <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Present your business, concept, or specialized talent clearly, receive AI readiness feedback to close information gaps, and control who accesses confidential files.
                  </p>
                </div>
              </div>
              <div className="px-6 pb-6">
                <Link to={`${ROUTES.register}?role=owner`}>
                  <Button variant="outline" size="md">
                    Join as an Opportunity Owner
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6. About & Mission Section */}
      <section className="max-w-7xl w-full mx-auto px-6 md:px-8 py-16">
        <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-lg p-8 md:p-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-8 flex flex-col gap-4">
            <div className="inline-flex items-center gap-2 text-label-md text-light-primary dark:text-dark-primary">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>Our Mission</span>
            </div>
            <h2 className="font-headline text-headline-lg text-charcoal dark:text-dark-on-surface text-balance">
              Making Promising Opportunities Easier to Discover and Evaluate.
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-2xl">
              OpportunityScout AI bridges entrepreneurs, innovators, talented individuals, and aligned investors through structured presentation, privacy-aware workflows, and transparent AI evaluation tools.
            </p>
          </div>
          <div className="lg:col-span-4 flex lg:justify-end">
            <Link to={ROUTES.about}>
              <Button variant="outline" size="lg">
                Read About Our Mission
              </Button>
            </Link>
          </div>
        </div>
      </section>

      {/* 7. Final Call-To-Action */}
      <section className="max-w-7xl w-full mx-auto px-6 md:px-8 pb-8">
        <div className="bg-charcoal text-cream rounded-lg p-8 md:p-12 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 border border-gold-accent/30">
          <div className="flex flex-col gap-2 max-w-2xl">
            <h2 className="font-headline text-headline-md text-cream text-balance">
              Ready to Explore or Present an Opportunity?
            </h2>
            <p className="font-body text-body-md text-sidebar-muted">
              Create your Investor or Opportunity Owner profile to prepare for curated deal discovery and AI insights.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Link to={ROUTES.register}>
              <Button variant="gold" size="lg">
                <span>Get Started</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            </Link>
            <Link to={ROUTES.discover}>
              <Button
                variant="outline"
                size="lg"
                className="bg-transparent border-white/25 text-cream hover:bg-white/10"
              >
                Explore Opportunities
              </Button>
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
};
