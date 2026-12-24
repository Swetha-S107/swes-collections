import { useEffect, useState } from 'react';
import { Gem } from 'lucide-react';

interface SmartImageProps {
  src: string;
  alt: string;
  className?: string;
  objectPosition?: string;
  fallbackLabel?: string;
  loading?: 'lazy' | 'eager';
}

export function SmartImage({
  src,
  alt,
  className = 'w-full h-full object-cover',
  objectPosition = 'center center',
  fallbackLabel,
  loading = 'lazy',
}: SmartImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (failed || !src) {
    return (
      <div
        className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#F8E9EC] via-[#F5EDE8] to-[#EFE1D8] text-[#8D3A51] p-6 text-center"
        role="img"
        aria-label={alt}
      >
        <Gem className="w-7 h-7 stroke-[1.25] mb-2 opacity-70" />
        {fallbackLabel && (
          <span className="font-serif text-base text-[#2D2226]">{fallbackLabel}</span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={loading}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
      style={{ objectPosition }}
    />
  );
}
