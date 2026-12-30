/** The tracker's mark: an N held between two viewfinder corners. */
export function Mark({ size = 30 }: { size?: number }) {
  return (
    <svg className="mark" viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
      <path d="M1 12V1h11v2.6H3.6V12zM31 20v11H20v-2.6h8.4V20z" />
      <path d="M8.6 24V8h4.1l6.7 9.6V8h4v16h-4.1l-6.7-9.6V24z" />
    </svg>
  );
}
