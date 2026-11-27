export function Spinner({ label = 'Loading', fullPage = false }: { label?: string; fullPage?: boolean }) {
  const el = (
    <div className="spinner-wrap" role="status" aria-live="polite">
      <span className="spinner" aria-hidden />
      <span className="sr-only">{label}</span>
    </div>
  );
  return fullPage ? <div className="full-page-center">{el}</div> : el;
}
