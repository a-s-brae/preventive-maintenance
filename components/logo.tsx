/** The "a" of the A.S. logo, from the official artwork (also in app/icon.svg). */
export const LOGO_A = "M0 125.6C0.9 133.9 7.9 140.3 16.3 140.3L136.6 140.3 136.6 111.6 39.7 111.6 39.7 34.9 152.2 34.9 152.2 140.3 193 140.3 193 0 16.3 0C7.3 0 0 7.3 0 16.3L0 125.6Z";
const LOGO_S =
  "M207.5 16.3C207.5 7.3 214.8 0 223.8 0L376 0C384.4 0 391.5 6.5 392.2 14.9L392.3 14.9 392.3 34.8 250.3 34.8 250.3 58.8 392.3 58.8 392.3 124.1C392.3 133.1 385 140.4 376 140.4L376 140.4 223.8 140.4C214.9 140.4 207.7 133.3 207.6 124.4L207.6 124.4 207.6 111.7 347.5 111.7 347.5 88.4 223.8 88.3C215.5 88.3 208.6 82.7 207.6 74.6L207.5 73.3 207.5 16.3Z";

/** The A.S. logo in its own colours, or all white on a dark background. Set a height; the width follows. */
export function Logo({ white = false, className = "h-4" }: { white?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 392.3 140.4" className={`w-auto shrink-0 ${className}`} role="img" aria-label="A.S.">
      <path d={LOGO_A} fill={white ? "#fff" : "#517f96"} />
      <path d={LOGO_S} fill={white ? "#fff" : "#9b9b9b"} />
    </svg>
  );
}
