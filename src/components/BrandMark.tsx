import React from 'react';

interface BrandMarkProps {
  className?: string;
  rotate?: boolean;
  variantIndex?: number;
}

export const LOGO_VARIANT_NAMES = [
  'OnlineEarning.cv Official',
  'OnlineEarning.cv Official',
  'OnlineEarning.cv Official',
  'OnlineEarning.cv Official',
  'OnlineEarning.cv Official',
  'OnlineEarning.cv Official',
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
      alt="OnlineEarning.cv"
      className={`${className} object-contain`}
    />
  );
};
