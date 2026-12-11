import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bookmark, BookmarkCheck, Info, MapPin, Search, SearchX } from 'lucide-react';
import { Opportunity, OpportunityCategory } from '../types';
import { ROUTES, SAMPLE_DATA_DISCLAIMER } from '../lib/constants';
import { isLiveSupabaseEnabled } from '../lib/supabase/client';
import { Button } from '../components/ui/button';
import { SafeImage } from '../components/SafeImage';

interface DiscoverPageProps {
  opportunities: Opportunity[];
  savedIds: string[];
  onToggleSave: (id: string) => void;
}

type DiscoverTab = 'All' | OpportunityCategory;

export const DiscoverPage: React.FC<DiscoverPageProps> = ({
  opportunities,
  savedIds,
  onToggleSave,
}) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialCatParam = searchParams.get('category');
  const validInitialTab: DiscoverTab =
    initialCatParam === 'Business' || initialCatParam === 'Ideas' || initialCatParam === 'Talent'
      ? initialCatParam
      : 'All';

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All Categories' | OpportunityCategory>('All Categories');
  const [sectorFilter, setSectorFilter] = useState('All Sectors');
  const [locationFilter, setLocationFilter] = useState('All Locations');
  const [activeTab, setActiveTab] = useState<DiscoverTab>(validInitialTab);

  useEffect(() => {
    const param = searchParams.get('category');
    if (param === 'Business' || param === 'Ideas' || param === 'Talent') {
      setActiveTab(param);
    } else {
      setActiveTab('All');
    }
  }, [searchParams]);

  const sectors = useMemo(
    () => ['All Sectors', ...Array.from(new Set(opportunities.map((o) => o.sector)))],
    [opportunities]
  );

  const locations = useMemo(
    () => ['All Locations', ...Array.from(new Set(opportunities.map((o) => o.location)))],
    [opportunities]
  );

  const filtered = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return opportunities.filter((opp) => {
      const effectiveCategory = categoryFilter !== 'All Categories' ? categoryFilter : activeTab;
      if (effectiveCategory !== 'All' && opp.category !== effectiveCategory) return false;
      if (sectorFilter !== 'All Sectors' && opp.sector !== sectorFilter) return false;
      if (locationFilter !== 'All Locations' && opp.location !== locationFilter) return false;
      if (
        query &&
        !opp.title.toLowerCase().includes(query) &&
        !opp.shortDescription.toLowerCase().includes(query) &&
        !opp.sector.toLowerCase().includes(query) &&
        !opp.location.toLowerCase().includes(query)
      ) {
        return false;
      }
      return true;
    });
  }, [opportunities, activeTab, categoryFilter, sectorFilter, locationFilter, searchQuery]);

  const handleCategoryDropdown = (value: string) => {
    if (value === 'All Categories') {
      setCategoryFilter('All Categories');
      setActiveTab('All');
      setSearchParams({});
    } else {
      const cat = value as OpportunityCategory;
      setCategoryFilter(cat);
      setActiveTab(cat);
      setSearchParams({ category: cat });
    }
  };

  const handleTabClick = (tab: DiscoverTab) => {
    setActiveTab(tab);
    setCategoryFilter('All Categories');
    if (tab === 'All') {
      setSearchParams({});
    } else {
      setSearchParams({ category: tab });
    }
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setCategoryFilter('All Categories');
    setSectorFilter('All Sectors');
    setLocationFilter('All Locations');
    setActiveTab('All');
    setSearchParams({});
  };

  const hasActiveFilter =
    Boolean(searchQuery.trim()) ||
    sectorFilter !== 'All Sectors' ||
    locationFilter !== 'All Locations' ||
    categoryFilter !== 'All Categories' ||
    activeTab !== 'All';

  const showSampleNotice =
    !isLiveSupabaseEnabled() || opportunities.some((o) => o.isSampleData);

  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-6 md:px-8 py-10 flex flex-col gap-8">
      {/* Page Title */}
      <div className="flex flex-col gap-2">
        <h1 className="font-headline text-headline-lg text-charcoal dark:text-dark-on-surface">
          Discover Opportunities
        </h1>
        <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Explore businesses, innovative ideas, and specialized talent across sectors and regions.
        </p>
      </div>

      {/* Clear Sample Data Notice (only shown when preview/sample records are present) */}
      {showSampleNotice && (
        <div
          role="note"
          className="bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-md px-4 py-3 flex items-start gap-3"
        >
          <Info className="w-4 h-4 text-light-primary dark:text-dark-primary shrink-0 mt-0.5" aria-hidden="true" />
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {SAMPLE_DATA_DISCLAIMER}
          </p>
        </div>
      )}

      {/* Search & Filter Bar */}
      <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-md p-4 shadow-xs">
        <form
          onSubmit={(e) => e.preventDefault()}
          className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
        >
          <div className="md:col-span-5 relative flex items-center">
            <Search
              className="w-4 h-4 absolute left-3.5 text-light-outline pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search opportunities..."
              aria-label="Search opportunities"
              className="w-full pl-10 pr-4 py-2.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus:border-light-primary focus:ring-1 focus:ring-light-primary outline-none"
            />
          </div>
          <div className="md:col-span-2">
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => handleCategoryDropdown(e.target.value)}
              className="w-full px-3 py-2.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary outline-none"
            >
              <option value="All Categories">All Categories</option>
              <option value="Business">Business</option>
              <option value="Ideas">Ideas</option>
              <option value="Talent">Talent</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <select
              aria-label="Filter by sector"
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
              className="w-full px-3 py-2.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary outline-none"
            >
              {sectors.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <select
              aria-label="Filter by location"
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              className="w-full px-3 py-2.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary outline-none"
            >
              {locations.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-1">
            <Button
              type="button"
              variant="primary"
              onClick={handleResetFilters}
              className="w-full px-3"
            >
              {hasActiveFilter ? 'Reset' : 'Search'}
            </Button>
          </div>
        </form>
      </section>

      {/* Category Tabs */}
      <div
        role="tablist"
        aria-label="Opportunity categories"
        className="flex items-center gap-8 border-b border-light-outline-variant dark:border-dark-outline-variant overflow-x-auto"
      >
        {(['All', 'Business', 'Ideas', 'Talent'] as DiscoverTab[]).map((tab) => {
          const count =
            tab === 'All'
              ? opportunities.length
              : opportunities.filter((o) => o.category === tab).length;
          const isActive = activeTab === tab;
          return (
            <button
              key={tab}
              role="tab"
              type="button"
              aria-selected={isActive}
              onClick={() => handleTabClick(tab)}
              className={`pb-3 border-b-2 font-body text-label-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer flex items-center gap-2 ${
                isActive
                  ? 'border-light-primary dark:border-dark-primary text-charcoal dark:text-dark-on-surface'
                  : 'border-transparent text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-charcoal dark:hover:text-dark-on-surface'
              }`}
            >
              <span>{tab === 'All' ? 'All Opportunities' : tab}</span>
              <span className="font-mono text-body-sm text-light-outline tabular-nums">{count}</span>
            </button>
          );
        })}
      </div>

      {/* 3-Column Opportunity Cards */}
      {filtered.length === 0 ? (
        <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-md p-12 text-center flex flex-col items-center gap-3">
          <SearchX className="w-9 h-9 text-light-outline" aria-hidden="true" />
          <h2 className="font-body text-title-lg text-charcoal dark:text-dark-on-surface">
            No matching opportunities found
          </h2>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-md">
            Adjust your search keywords, sector, or location filters to explore other sample listings.
          </p>
          <Button type="button" variant="primary" onClick={handleResetFilters} className="mt-2">
            Reset Filters
          </Button>
        </div>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-stretch">
          {filtered.map((opp) => {
            const isSaved = savedIds.includes(opp.id);
            return (
              <article
                key={opp.id}
                className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-md overflow-hidden shadow-xs flex flex-col justify-between h-full transition-colors hover:border-gold-accent"
              >
                <div>
                  <SafeImage
                    src={opp.image}
                    alt={opp.imageAlt}
                    fallbackTitle={opp.title}
                    className="w-full h-48 object-cover"
                  />
                  <div className="p-5 flex flex-col gap-3">
                    <h2 className="font-headline text-title-lg text-charcoal dark:text-dark-on-surface">
                      {opp.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      <span className="font-medium text-light-primary dark:text-dark-primary">
                        {opp.isSampleData ? 'Sample Data' : opp.verification}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{opp.sector}</span>
                      <span aria-hidden="true">·</span>
                      <span>{opp.stage}</span>
                    </div>
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-light-primary dark:text-dark-primary shrink-0" aria-hidden="true" />
                      <span>{opp.location}</span>
                    </p>
                    <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {opp.shortDescription}
                    </p>
                  </div>
                </div>
                <footer className="px-5 pb-5 flex items-center gap-3">
                  <Link to={ROUTES.opportunityDetails(opp.id)} className="flex-1">
                    <Button type="button" variant="primary" className="w-full">
                      View Opportunity
                    </Button>
                  </Link>
                  <button
                    type="button"
                    onClick={() => onToggleSave(opp.id)}
                    aria-label={isSaved ? `Remove ${opp.title} from saved` : `Save ${opp.title}`}
                    aria-pressed={isSaved}
                    className={`w-10 h-10 rounded border flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                      isSaved
                        ? 'border-light-primary bg-soft-beige text-light-primary'
                        : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface-variant hover:bg-light-surface-container-low'
                    }`}
                  >
                    {isSaved ? (
                      <BookmarkCheck className="w-5 h-5" aria-hidden="true" />
                    ) : (
                      <Bookmark className="w-5 h-5" aria-hidden="true" />
                    )}
                  </button>
                </footer>
              </article>
            );
          })}
        </section>
      )}
    </main>
  );
};
