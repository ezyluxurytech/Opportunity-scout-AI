import React from 'react';
import { cn } from '../lib/utils';

interface BrandLogoProps {
  variant?: 'light' | 'dark';
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  className?: string;
}

/**
 * OpportunityScout AI Brand Mark & Wordmark
 * Uses the cropped compass-growth-handshake emblem (without embedded text)
 * with dedicated light-surface and dark-surface contrast variants so every
 * detail complements Cream (#F7F4EE), White (#FFFFFF), and Charcoal (#252525) surfaces.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'light',
  size = 'md',
  showWordmark = true,
  className,
}) => {
  const iconSize =
    size === 'sm' ? 'w-10 h-10' : size === 'lg' ? 'w-14 h-14' : 'w-11 h-11';
  const textSize =
    size === 'sm'
      ? 'text-[16px] leading-tight'
      : size === 'lg'
      ? 'text-[22px] leading-tight'
      : 'text-[19px] leading-tight';

  const isDarkSurface = variant === 'dark';

  return (
    <span
      className={cn(
        'inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none',
        className
      )}
    >
      <span
        className={cn('relative inline-flex items-center justify-center shrink-0', iconSize)}
        aria-hidden={showWordmark ? 'true' : undefined}
      >
        {isDarkSurface ? (
          <img
            src="/assets/logo-mark-dark.png"
            alt={showWordmark ? '' : 'OpportunityScout AI'}
            className="w-full h-full object-contain drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]"
            draggable={false}
          />
        ) : (
          <>
            <img
              src="/assets/logo-mark.png"
              alt={showWordmark ? '' : 'OpportunityScout AI'}
              className="w-full h-full object-contain block dark:hidden drop-shadow-[0_1px_1px_rgba(37,37,37,0.08)]"
              draggable={false}
            />
            <img
              src="/assets/logo-mark-dark.png"
              alt={showWordmark ? '' : 'OpportunityScout AI'}
              className="w-full h-full object-contain hidden dark:block drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]"
              draggable={false}
            />
          </>
        )}
      </span>
      {showWordmark && (
        <span
          className={cn(
            'font-headline font-bold tracking-tight whitespace-nowrap',
            textSize,
            isDarkSurface ? 'text-cream' : 'text-charcoal dark:text-dark-on-surface'
          )}
        >
          OpportunityScout{' '}
          <span
            className={
              isDarkSurface
                ? 'text-dark-primary'
                : 'text-light-primary dark:text-dark-primary'
            }
          >
            AI
          </span>
        </span>
      )}
    </span>
  );
};
