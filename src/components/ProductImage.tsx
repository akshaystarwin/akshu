import React, { useState } from 'react';
import { Product } from '../types';
import { sanitizeImageUrl } from '../lib/urlSafety';

interface ProductImageProps {
  product: Product;
  className?: string;
}

export function ProductImage({ product, className = 'w-20 h-20 rounded-[12px]' }: ProductImageProps) {
  const [failed, setFailed] = useState(false);
  const safeSrc = sanitizeImageUrl(product.image_url);

  if (!safeSrc || failed) {
    return (
      <div
        className={`${className} bg-surface-container-low border border-outline-variant flex flex-col items-center justify-center gap-1 text-primary px-2 text-center select-none`}
        role="img"
        aria-label={product.name}
      >
        <span className="material-symbols-outlined text-[28px] text-primary" aria-hidden="true">
          inventory_2
        </span>
        <span className="font-mono text-[11px] font-medium text-on-surface-variant truncate max-w-full">
          {product.sku_barcode}
        </span>
      </div>
    );
  }

  return (
    <img
      src={safeSrc}
      alt={product.name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} object-cover border border-outline-variant bg-surface-container-low`}
    />
  );
}
