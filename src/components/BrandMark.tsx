import React from 'react';

interface BrandMarkProps {
  className?: string;
  rotate?: boolean;
  variantIndex?: number;
}

export const LOGO_VARIANT_NAMES = [
  'Online Earning Official',
  'Online Earning Official',
  'Online Earning Official',
  'Online Earning Official',
  'Online Earning Official',
  'Online Earning Official',
] as const;

export const LOGO_ROTATION_KEY = 'oe_logo_idx';

export function triggerLogoRotate(): void {
  // Official static logo active
}

export const BrandMark: React.FC<BrandMarkProps> = ({
  className = 'w-8 h-8',
}) => {
  return (
    <img
      src="/logo.png"
      alt="Online Earning"
      className={`${className} rounded-full object-cover ring-1 ring-sky-400/40 shadow-sm`}
    />
  );
};
