import React from 'react';

interface PageHeaderProps {
  eyebrow: string;
  title: string;
  subtitle?: React.ReactNode;
  /** Κουμπιά ενεργειών: δεξιά, στοιχισμένα κάτω, με wrap στις μικρές οθόνες. */
  actions?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({ eyebrow, title, subtitle, actions }) => (
  <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
    <div className="min-w-0">
      <p className="eyebrow">{eyebrow}</p>
      <h1 className="font-title mt-2 text-[31px] leading-[1.05] text-fg sm:text-[44px]">{title}</h1>
      {subtitle && <p className="mt-2 text-[14px] text-fg-2">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);
