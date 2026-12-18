import React from 'react';

export function BrandLogo({ size = 'sm' }: { size?: 'sm' | 'lg' }) {
  const isLg = size === 'lg';
  return (
    <div
      className={`${
        isLg ? 'w-16 h-16 rounded-[20px] shadow-sm' : 'w-9 h-9 rounded-[12px]'
      } bg-primary flex items-center justify-center shrink-0`}
    >
      <svg
        className={`${isLg ? 'w-9 h-9' : 'w-5 h-5'} text-on-primary`}
        viewBox="0 0 36 36"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M7 12L18 6L29 12V24L18 30L7 24V12Z"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        <path
          d="M7 12L18 18M18 18L29 12M18 18V30"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        <circle cx="27" cy="9" r="4" fill="#F28C28" />
      </svg>
    </div>
  );
}
