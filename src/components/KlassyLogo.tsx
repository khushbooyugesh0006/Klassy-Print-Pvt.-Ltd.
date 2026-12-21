import React, { useEffect, useState } from 'react';
import { appendVersion, useBrand } from '../context/BrandContext.tsx';
import type { BrandLogoContext } from '../types.ts';

interface KlassyLogoProps {
  variant?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  context?: BrandLogoContext;
  overrideUrl?: string;
  respectAlignment?: boolean;
  disableAutoSize?: boolean;
  className?: string;
}

export const KlassyLogo: React.FC<KlassyLogoProps> = ({
  variant = 'dark',
  size = 'md',
  showWordmark = true,
  context,
  overrideUrl,
  respectAlignment = false,
  disableAutoSize = false,
  className = '',
}) => {
  const { brand, getLogoUrl } = useBrand();
  const [imgFailed, setImgFailed] = useState(false);

  const resolvedCtx: BrandLogoContext = context || (variant === 'light' ? 'dark' : 'light');
  const uploadedUrl = overrideUrl !== undefined
    ? (overrideUrl ? appendVersion(overrideUrl, brand.version) : '')
    : getLogoUrl(resolvedCtx);

  useEffect(() => {
    setImgFailed(false);
  }, [uploadedUrl, brand.version]);

  const dim = size === 'sm' ? 'h-8 w-8' : size === 'lg' ? 'h-11 w-11' : 'h-9 w-9';
  const textSize = size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg';
  const boxFill = variant === 'light' ? '#FFFFFF' : '#0F1115';
  const kFill = variant === 'light' ? '#0F1115' : '#FFFFFF';
  const wordColor = variant === 'light' ? 'text-white' : 'text-slate-950';

  const alignClass = respectAlignment
    ? brand.logoAlignment === 'center'
      ? 'justify-center'
      : brand.logoAlignment === 'right'
      ? 'justify-end'
      : 'justify-start'
    : '';

  const nameParts = (brand.brandName || 'Klassy Print').trim().split(/\s+/);
  const firstPart = nameParts[0] || 'Klassy';
  const restPart = nameParts.slice(1).join(' ');

  const canShowImage = brand.showLogo && Boolean(uploadedUrl) && !imgFailed;
  const shouldShowWordmark = showWordmark && brand.showWordmark;

  const isCompactSize = size === 'sm';
  const mobileLogoUrl = !overrideUrl && !context && variant === 'light' ? getLogoUrl('mobile') : '';

  const desktopStyle: React.CSSProperties | undefined = disableAutoSize
    ? undefined
    : {
        maxWidth: `${isCompactSize ? Math.min(brand.logoWidth, 140) : brand.logoWidth}px`,
        maxHeight: `${isCompactSize ? Math.min(brand.logoHeight, 34) : brand.logoHeight}px`,
      };

  const mobileStyle: React.CSSProperties | undefined = disableAutoSize
    ? undefined
    : {
        maxWidth: `${brand.mobileLogoWidth}px`,
        maxHeight: `${brand.mobileLogoHeight}px`,
      };

  return (
    <span className={`inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0 ${alignClass} ${className}`}>
      {brand.showLogo && (
        canShowImage ? (
          <>
            {mobileLogoUrl && mobileLogoUrl !== uploadedUrl ? (
              <>
                <img
                  src={mobileLogoUrl}
                  alt={brand.brandName}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  style={mobileStyle}
                  className="sm:hidden h-auto w-auto object-contain shrink-0"
                />
                <img
                  src={uploadedUrl}
                  alt={brand.brandName}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  style={desktopStyle}
                  className="hidden sm:block h-auto w-auto object-contain shrink-0"
                />
              </>
            ) : (
              <img
                src={uploadedUrl}
                alt={brand.brandName}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                style={desktopStyle}
                className={disableAutoSize ? `${dim} object-contain shrink-0` : 'h-auto w-auto object-contain shrink-0'}
              />
            )}
          </>
        ) : (
          <svg
            viewBox="0 0 40 40"
            className={`${dim} shrink-0`}
            aria-label={`${brand.brandName} K Logo`}
            role="img"
          >
            <rect x="0" y="0" width="40" height="40" rx="10" fill={boxFill} />
            <path
              d="M12.5 10.5H17.2V19.1L25.1 10.5H30.8L22.1 19.8L31.2 29.5H25.3L18.4 21.7L17.2 23V29.5H12.5V10.5Z"
              fill={kFill}
            />
            <polygon points="29.5,9.5 32.5,12.5 29.5,15.5 26.5,12.5" fill="#DC2626" />
          </svg>
        )
      )}

      {shouldShowWordmark && !canShowImage && (
        <span className={`font-display font-bold tracking-tight ${textSize} ${wordColor}`}>
          {firstPart}
          {restPart ? (
            <>
              {' '}
              <span className="text-red-600">{restPart}</span>
            </>
          ) : null}
        </span>
      )}

      {shouldShowWordmark && canShowImage && !overrideUrl && resolvedCtx !== 'invoice' && (
        <span className={`sr-only`}>{brand.brandName}</span>
      )}
    </span>
  );
};
