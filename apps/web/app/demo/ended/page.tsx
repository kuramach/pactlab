import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import { getI18n } from '../../../lib/i18n/server';
import { AuthFrame } from '../../_components/auth-frame';

/** Where an ended, expired or unknown shared-demo link lands (T-113). */
export default async function DemoEndedPage() {
  const c = (await getI18n()).m.auth.demoEnded;
  return (
    <AuthFrame>
      <Card className="w-full shadow-xl shadow-navy/10">
        <CardHeader>
          <CardTitle>{c.title}</CardTitle>
          <CardDescription>{c.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          <a href="https://pactlab.ai" className="font-medium text-indigo-ink underline">
            {c.learn}
          </a>
        </CardContent>
      </Card>
    </AuthFrame>
  );
}
