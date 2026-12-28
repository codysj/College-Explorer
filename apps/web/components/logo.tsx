/** The brand mark: a name circled in pen, the way you mark up a college guide. Same drawing as app/icon.svg. */
export const LoopMark = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 32 32" aria-hidden className={className}>
    <rect width="32" height="32" rx="7" fill="var(--pen)" />
    <rect x="9.5" y="13" width="13" height="6" rx="1.4" fill="#ffe65c" />
    <path
      d="M23.4 8.6C18.9 5.7 10.6 6.3 7.1 11.4c-3.7 5.5-.4 12 6 13.6 6.6 1.7 13.2-1.9 13.5-8.3.3-5.7-5.3-9.3-12.2-8.6"
      fill="none" stroke="var(--on-pen)" strokeWidth="2.3" strokeLinecap="round"
    />
  </svg>
);
