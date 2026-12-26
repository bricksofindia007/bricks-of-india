'use client';

import type { ReactNode } from 'react';

interface AutoSubmitFormProps {
  action: string;
  className?: string;
  children: ReactNode;
}

// A GET form that submits as soon as a field changes. The page number is not a field, so a change starts at page 1.
// The Apply button is in a noscript block: visitors without script see it, everyone else sees no button.
export function AutoSubmitForm({ action, className, children }: AutoSubmitFormProps) {
  return (
    <form
      method="get"
      action={action}
      autoComplete="off"
      className={className}
      onChange={(e) => e.currentTarget.requestSubmit()}
    >
      {children}
    </form>
  );
}
