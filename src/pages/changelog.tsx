import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GetStaticProps } from 'next';
import Head from 'next/head';
import { formatVersionMonth, renderChangelog, type Changelog } from '../utils/changelog';

interface ChangelogPageProps {
  changelog: Changelog;
}

export const getStaticProps: GetStaticProps<ChangelogPageProps> = async () => {
  const markdown = readFileSync(join(process.cwd(), 'CHANGELOG.md'), 'utf-8');
  return { props: { changelog: renderChangelog(markdown) } };
};

export default function ChangelogPage({ changelog }: ChangelogPageProps) {
  return (
    <>
      <Head>
        <title>What&apos;s new - BytebeatCloud</title>
        <meta
          name="description"
          content="New features, changes and fixes on BytebeatCloud, month by month."
        />
      </Head>
      <section className="changelog">
        <h1>What&apos;s new</h1>

        <p className="secondary-text">New features, changes and fixes, month by month.</p>

        <div className="changelog-index" role="navigation" aria-label="Months">
          {changelog.versions.map((version) => (
            <a key={version.id} href={`#${version.id}`}>
              {formatVersionMonth(version.id)}
            </a>
          ))}
        </div>

        {changelog.versions.map((version) => (
          <article key={version.id} id={version.id} className="changelog-version">
            <h2>
              <a href={`#${version.id}`}>{formatVersionMonth(version.id)}</a>
            </h2>
            <div dangerouslySetInnerHTML={{ __html: version.html }} />
          </article>
        ))}
      </section>
    </>
  );
}
