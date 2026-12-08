import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded font-body text-label-lg transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
  {
    variants: {
      variant: {
        primary:
          'bg-light-primary text-light-on-primary hover:bg-light-primary-container shadow-xs',
        charcoal:
          'bg-charcoal text-cream hover:bg-charcoal/90 shadow-xs',
        gold:
          'bg-gold-accent text-on-gold-accent hover:bg-gold-hover shadow-xs',
        outline:
          'border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high',
        secondary:
          'bg-soft-beige dark:bg-dark-surface-container-high text-charcoal dark:text-dark-on-surface hover:bg-light-surface-container-high',
        ghost:
          'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container hover:text-light-on-surface',
        destructive:
          'bg-light-error text-light-on-error hover:opacity-90',
      },
      size: {
        sm: 'h-9 px-3.5 text-label-md',
        md: 'h-10 px-5 py-2',
        lg: 'h-12 px-6 py-3',
        icon: 'h-10 w-10 p-0',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button
      ref={ref}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
);
Button.displayName = 'Button';

export { buttonVariants };
