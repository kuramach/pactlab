import type { ExamAttemptView } from '@pactlab/contracts';
import { isUuid } from '@pactlab/domain';
import { Button, Card, CardContent, PageHeader } from '@pactlab/ui';
import { notFound } from 'next/navigation';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet } from '../../../deals/_lib/api';
import { ApiState } from '../../../deals/_lib/states';
import { submitExam } from '../../actions';

export const dynamic = 'force-dynamic';

/**
 * One exam attempt (T-191): the drawn questions in their shuffled order, one option each, submitted once. The
 * page never holds an answer key; the API grades the option positions and replies with the score only.
 */
export default async function ExamAttempt({ params }: { params: Promise<{ attemptId: string }> }) {
  const { attemptId } = await params;
  if (!isUuid(attemptId)) notFound();
  const t = await getI18n();
  const words = t.m.reseller.certification.paper;
  const attempt = await apiGet<ExamAttemptView>(`/v1/reseller/certification/attempts/${attemptId}`);
  const header = <PageHeader title={words.title} description={words.body} />;
  if (attempt.kind !== 'ok') return <div className="flex max-w-3xl flex-col gap-4">{header}<ApiState result={attempt} t={t} /></div>;
  const back = <a href="/reseller" className="text-sm font-medium underline">{words.back}</a>;
  if (attempt.data.status !== 'OPEN' || attempt.data.questions.length === 0) {
    return <div className="flex max-w-3xl flex-col gap-4">{header}<p role="status">{words.finished}</p>{back}</div>;
  }
  const total = attempt.data.questions.length;
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      {header}
      <p role="status" className="text-sm">{t.fill(words.deadline, { time: t.dateTime(attempt.data.deadlineAt) })}</p>
      <form action={submitExam.bind(null, attempt.data.id)} className="flex flex-col gap-4" aria-label={words.title}>
        {attempt.data.questions.map((question, index) => (
          <Card key={question.questionId}>
            <CardContent className="pt-4">
              <fieldset className="flex flex-col gap-2 text-sm">
                <legend className="mb-2 flex flex-col gap-1">
                  <span className="text-xs text-muted-foreground">{t.fill(words.question, { n: index + 1, total })} · {question.sectionTitle}</span>
                  <span className="font-medium">{question.prompt}</span>
                </legend>
                {question.options.map((option, position) => (
                  <label key={option} className="flex items-start gap-2">
                    <input type="radio" name={`q:${question.questionId}`} value={position} required className="mt-1" />
                    <span>{option}</span>
                  </label>
                ))}
              </fieldset>
            </CardContent>
          </Card>
        ))}
        <div><Button type="submit">{words.submit}</Button></div>
      </form>
      {back}
    </div>
  );
}
