import Link from 'next/link';

export function PublishTerms() {
  return (
    <p className="publish-terms">
      By publishing, you agree to the{' '}
      <Link href="/terms" target="_blank">
        Terms of Service
      </Link>
      .
    </p>
  );
}
