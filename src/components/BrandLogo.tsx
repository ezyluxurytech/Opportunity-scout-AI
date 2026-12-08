import React from 'react';
import { cn } from '../lib/utils';

interface BrandLogoProps {
  variant?: 'light' | 'dark';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * OpportunityScout AI Brand Mark & Wordmark
 * Consistent gold compass-star crest + Playfair Display serif wordmark
 * used across main navigation, dashboard sidebars, auth screens, and footer.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'light',
  size = 'md',
  className,
}) => {
  const iconSize = size === 'sm' ? 'w-8 h-8' : size === 'lg' ? 'w-11 h-11' : 'w-9 h-9';
  const textSize =
    size === 'sm'
      ? 'text-[16px] leading-tight'
      : size === 'lg'
      ? 'text-[22px] leading-tight'
      : 'text-[18px] leading-tight';

  const isDarkSurface = variant === 'dark';

  return (
    <span className={cn('inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none', className)}>
      <span
        className={cn(
          'rounded-full flex items-center justify-center shrink-0 border shadow-xs',
          iconSize,
          isDarkSurface
            ? 'bg-gold-accent text-charcoal border-gold-accent/40'
            : 'bg-charcoal text-cream border-gold-accent/50'
        )}
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 32 32"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-[62%] h-[62%]"
        >
          {/* Outer compass ring */}
          <circle
            cx="16"
            cy="16"
            r="12.25"
            stroke={isDarkSurface ? '#252525' : '#A58A58'}
            strokeWidth="1.5"
          />
          {/* Cardinal ticks */}
          <path
            d="M16 2.5V5.5M16 26.5V29.5M2.5 16H5.5M26.5 16H29.5"
            stroke={isDarkSurface ? '#252525' : '#A58A58'}
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          {/* Compass needle pointing North-East (Opportunity discovery motif) */}
          <path
            d="M21.5 10.5L17.8 17.8L10.5 21.5L14.2 14.2L21.5 10.5Z"
            fill={isDarkSurface ? '#252525' : '#A58A58'}
          />
          <circle
            cx="16"
            cy="16"
            r="1.75"
            fill={isDarkSurface ? '#F7F4EE' : '#252525'}
          />
        </svg>
      </span>
      <span
        className={cn(
          'font-headline font-bold tracking-tight whitespace-nowrap',
          textSize,
          isDarkSurface ? 'text-cream' : 'text-charcoal dark:text-dark-on-surface'
        )}
      >
        OpportunityScout <span className={isDarkSurface ? 'text-gold-accent' : 'text-light-primary dark:text-dark-primary'}>AI</span>
      </span>
    </span>
  );
};
