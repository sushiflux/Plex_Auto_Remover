import { useMemo } from 'react';
import { encode } from 'uqr';

/**
 * QR code rendered client-side from the otpauth URI (library `uqr`, MIT). Always black on white with a quiet zone,
 * independent of the theme, so every authenticator app can scan it.
 */
export function QrCode({ value, label }: { value: string; label: string }) {
  const path = useMemo(() => {
    const matrix = encode(value, { ecc: 'M', border: 0 }).data;
    const cells: string[] = [];
    matrix.forEach((row, y) => row.forEach((on, x) => on && cells.push(`M${x} ${y}h1v1h-1z`)));
    return { d: cells.join(''), size: matrix.length };
  }, [value]);
  return (
    <div className="qr">
      <svg viewBox={`0 0 ${path.size} ${path.size}`} shapeRendering="crispEdges" role="img" aria-label={label}>
        <path d={path.d} fill="#000" />
      </svg>
    </div>
  );
}
