import * as React from 'react';
import { cn } from '../../lib/utils';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  error?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = 'text', error = false, ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      aria-invalid={error || undefined}
      className={cn(
        'flex h-11 w-full rounded border bg-light-surface-container-low dark:bg-dark-surface-container-low px-3.5 py-2 text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus-visible:outline-none focus-visible:ring-1 disabled:cursor-not-allowed disabled:opacity-50',
        error
          ? 'border-light-error focus-visible:border-light-error focus-visible:ring-light-error'
          : 'border-light-outline-variant dark:border-dark-outline-variant focus-visible:border-light-primary focus-visible:ring-light-primary',
        className
      )}
      {...props}
    />
  )
);
Input.displayName = 'Input';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  error?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, error = false, ...props }, ref) => (
    <textarea
      ref={ref}
      aria-invalid={error || undefined}
      className={cn(
        'flex min-h-[96px] w-full rounded border bg-light-surface-container-low dark:bg-dark-surface-container-low px-3.5 py-2.5 text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus-visible:outline-none focus-visible:ring-1 disabled:cursor-not-allowed disabled:opacity-50',
        error
          ? 'border-light-error focus-visible:border-light-error focus-visible:ring-light-error'
          : 'border-light-outline-variant dark:border-dark-outline-variant focus-visible:border-light-primary focus-visible:ring-light-primary',
        className
      )}
      {...props}
    />
  )
);
Textarea.displayName = 'Textarea';
