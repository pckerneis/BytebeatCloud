export function PlayIcon({ isActive }: Readonly<{ isActive: boolean }>) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d={isActive ? 'M3 3h10v10H3z' : 'M4 2l10 6-10 6z'} />
    </svg>
  );
}
