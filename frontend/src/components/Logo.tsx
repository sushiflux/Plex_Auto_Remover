/** Product mark (same drawing as branding/logo.svg), fixed colours so it reads on both themes. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg viewBox="0 0 512 512" width={size} height={size} aria-hidden="true" className="shrink-0 rounded-[7px]">
      <rect width="512" height="512" rx="96" fill="#0f172a" />
      <rect x="28" y="28" width="456" height="456" rx="72" fill="none" stroke="#f59e0b" strokeWidth="10" strokeOpacity="0.35" />
      <rect x="116" y="132" width="232" height="220" rx="28" fill="#1e293b" stroke="#f59e0b" strokeWidth="18" />
      <path d="M116 204h232M164 132v72M232 132v72M300 132v72" stroke="#f59e0b" strokeWidth="14" strokeLinecap="round" />
      <circle cx="232" cy="278" r="30" fill="#f59e0b" />
      <circle cx="364" cy="364" r="68" fill="#dc2626" />
      <path
        d="M336 346h56M348 346v-10h32v10M346 346l4 46h28l4-46"
        fill="none"
        stroke="#ffffff"
        strokeWidth="10"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
