import type { CertificationView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@pactlab/ui';
import type { I18n } from '../../../lib/i18n';
import { markWatched, playerFinished, startExam } from './actions';
import { TrainingVideo } from './training-video';

/**
 * The onboarding a reseller completes before any client (T-191): the four modules in sequence, the exam,
 * the attempts with their scores and sections to restudy (never answers), and the certificate.
 */
export function CertificationCard({ view, t }: { view: CertificationView; t: I18n }) {
  const words = t.m.reseller.certification;
  const exam = view.exam;
  const target = view.currentVersion ?? view.certifiedVersion ?? 1;
  return (
    <Card>
      <CardHeader><CardTitle>{words.title}</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <p>{words.body}</p>
        <div className="flex flex-wrap items-center gap-2" aria-label={words.title}>
          <Badge variant={view.state === 'CERTIFIED' ? 'reviewed' : 'neutral'}>{words.states[view.state]}</Badge>
          <span>{t.fill(words.stateNotes[view.state], { version: view.state === 'CERTIFIED' ? (view.certifiedVersion ?? target) : target })}</span>
        </div>

        <section className="flex flex-col gap-3" aria-label={words.modules.title}>
          <h3 className="font-medium">{words.modules.title}</h3>
          <ol className="flex flex-col gap-3">
            {view.modules.map((module) => {
              const name = words.modules.names[module.module as 1 | 2 | 3 | 4];
              const label = t.fill(words.modules.label, { module: module.module });
              return (
                <li key={module.module} className="flex flex-col gap-2 rounded-lg border border-border p-3" aria-label={`${label}: ${name}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{label}</span>
                    <span>{name}</span>
                    {module.watched ? <Badge variant="reviewed">{words.modules.watched}</Badge> : null}
                  </div>
                  {!module.unlocked ? (
                    <p className="text-muted-foreground">{t.fill(words.modules.locked, { previous: module.module - 1 })}</p>
                  ) : (
                    <>
                      {module.video ? (
                        <TrainingVideo provider={module.video.provider} embedId={module.video.embedId} title={t.fill(words.modules.videoTitle, { module: module.module })} onFinished={playerFinished.bind(null, module.module)} />
                      ) : (
                        <p className="text-muted-foreground">{words.modules.noVideo}</p>
                      )}
                      {!module.watched ? (
                        <form action={markWatched.bind(null, module.module)}>
                          <Button size="sm" variant="outline" type="submit">{words.modules.markWatched}</Button>
                        </form>
                      ) : null}
                    </>
                  )}
                </li>
              );
            })}
          </ol>
        </section>

        {exam ? (
          <section className="flex flex-col gap-2" aria-label={words.exam.title}>
            <h3 className="font-medium">{words.exam.title}</h3>
            <p>{t.fill(words.exam.rules, { draw: exam.draw, minutes: exam.timeLimitMinutes, passMark: exam.passMark, hours: exam.cooldownHours })}</p>
            {exam.eligible ? (
              <form action={startExam}>
                <Button type="submit">{exam.openAttemptId ? words.exam.continue : view.attempts.length > 0 ? words.exam.retake : words.exam.start}</Button>
              </form>
            ) : exam.refusal ? (
              <p role="status">{t.fill(words.exam.refusals[exam.refusal], { date: exam.retryAt ? t.dateTime(exam.retryAt) : '' })}</p>
            ) : null}
          </section>
        ) : null}

        <section className="flex flex-col gap-2" aria-label={words.exam.attempts}>
          <h3 className="font-medium">{words.exam.attempts}</h3>
          {view.attempts.length === 0 ? <p>{words.exam.noAttempts}</p> : (
            <ul className="divide-y divide-border">
              {view.attempts.map((attempt) => (
                <li key={attempt.id} className="flex flex-col gap-1 py-2">
                  <span className="flex flex-wrap items-center gap-2">
                    <Badge variant={attempt.status === 'PASSED' ? 'reviewed' : 'neutral'}>{words.exam.statuses[attempt.status]}</Badge>
                    {attempt.score !== null ? t.fill(words.exam.attempt, { date: t.dateTime(attempt.startedAt), version: attempt.examVersion, score: attempt.score, total: attempt.total ?? 0 }) : t.dateTime(attempt.startedAt)}
                  </span>
                  {attempt.restudy.length > 0 ? (
                    <span className="text-muted-foreground">{t.fill(words.exam.restudy, { sections: attempt.restudy.map((r) => t.fill(words.exam.restudyItem, { title: r.title, module: r.module })).join(', ') })}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {view.certificateAvailable ? <a href="/reseller/certificate" className="font-medium underline">{words.exam.certificate}</a> : null}
        </section>
      </CardContent>
    </Card>
  );
}
