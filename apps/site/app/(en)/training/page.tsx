import type { Metadata } from 'next';
import { PageHero, Section } from '../../../components/page-hero';
import { pageMetadata } from '../../../lib/seo';
import { isPublished, mediaUrls, minutesLabel, TRACKS, trackEntries, TRAINING_LISTED, TRAINING_PAGE, transcriptOf, type SeriesEntry } from '../../../lib/training';

export const metadata: Metadata = {
  ...pageMetadata({ title: TRAINING_PAGE.title, description: TRAINING_PAGE.description, path: '/training' }),
  // Pilot first: reachable by URL for review, indexed only once Kumar approves the pilot.
  ...(TRAINING_LISTED ? {} : { robots: { index: false, follow: false } }),
};

export default function TrainingPage() {
  return (
    <>
      <PageHero eyebrow="Academy" title={TRAINING_PAGE.title} body={TRAINING_PAGE.description} action>
        <p className="max-w-2xl text-sm text-white/70">{TRAINING_PAGE.syntheticNote}</p>
      </PageHero>
      {TRACKS.map(({ track, title, body }, index) => (
        <Section key={track} title={title} body={body} tone={index % 2 === 0 ? 'white' : 'mist'}>
          <ol className="flex flex-col gap-6">
            {trackEntries(track).map((entry) => (
              <li key={entry.id}>
                <TrainingVideo entry={entry} />
              </li>
            ))}
          </ol>
        </Section>
      ))}
    </>
  );
}

function TrainingVideo({ entry }: { entry: SeriesEntry }) {
  const urls = mediaUrls(entry);
  const transcript = isPublished(entry) ? transcriptOf(entry) : null;
  return (
    <article id={entry.id} className="flex flex-col gap-4 rounded-2xl border border-foreground/10 bg-card p-6">
      <header className="flex flex-wrap items-baseline justify-between gap-3">
        <h3 className="text-xl font-extrabold text-foreground">{entry.title}</h3>
        <span className="text-sm text-slate-text">
          {minutesLabel(entry)}
          {urls ? null : ' · in production'}
        </span>
      </header>
      <p className="text-slate-text">{entry.summary}</p>
      {urls && entry.media ? (
        <>
          {/* Captions on by default; chapters for players that show them. Hosted on pactlab.ai only. */}
          <video controls preload="metadata" poster={urls.poster} className="aspect-video w-full rounded-xl bg-navy" data-testid={`training-video-${entry.id}`}>
            <source src={urls.video} type="video/mp4" />
            <track kind="captions" src={urls.captions} srcLang="en" label="English" default />
            <track kind="chapters" src={urls.chapters} srcLang="en" label="Chapters" />
          </video>
          <p className="text-xs text-slate-text">
            Demo pact: {entry.demoPact}. Rendered against Pactlab {entry.media.productVersion}.
          </p>
          {transcript ? (
            <details className="rounded-xl bg-cloud p-4">
              <summary className="cursor-pointer font-semibold text-foreground">Transcript</summary>
              <div className="mt-3 flex flex-col gap-4">
                {transcript.map((section) => (
                  <section key={section.title}>
                    <h4 className="font-bold text-foreground">{section.title}</h4>
                    {section.paragraphs.map((paragraph) => (
                      <p key={paragraph} className="mt-2 text-slate-text">
                        {paragraph}
                      </p>
                    ))}
                  </section>
                ))}
              </div>
            </details>
          ) : null}
        </>
      ) : null}
    </article>
  );
}
