/**
 * The Conek logo, exactly as supplied (client/public/conek-*.png, cut from the brand sheet):
 * - conek-lockup-dark.png: icon and wordmark for dark backgrounds (sidebar, phone header)
 * - conek-logo.png: the full logo with "Teach · Engage · Assess" for light backgrounds (sign-in page)
 * - conek-icon.png: the app icon (browser tab, home screen)
 */
export function Brand({ school, height = 40 }: { school?: string | null; height?: number }) {
  return (
    <div className="brand">
      <img src="/conek-lockup-dark.png" height={height} style={{ width: 'auto' }} alt="conek" />
      {school && <small>{school}</small>}
    </div>
  );
}

export function FullLogo({ width = 300 }: { width?: number }) {
  return <img className="full-logo" src="/conek-logo.png" width={width} style={{ height: 'auto' }} alt="conek: Teach, Engage, Assess" />;
}
