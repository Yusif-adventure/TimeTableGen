const icons = {
  guide: <path d="M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14M5 9l4 .5M15 9.5l4-.5" />,
  review: <>
    <rect x="3" y="5" width="18" height="16" rx="3" />
    <path d="M7 3v4m10-4v4M3 10h18M8.5 15.5l2.5 2.5 5-5" />
  </>,
};

export function DialogIcon({ kind }: { kind: keyof typeof icons }) {
  return (
    <svg className="dialog-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {icons[kind]}
    </svg>
  );
}
