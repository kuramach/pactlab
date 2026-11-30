import type { ContactProfileView } from '@pactlab/contracts';
import { Button, buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle, ProviderButton } from '@pactlab/ui';
import type { I18n } from '../../../../lib/i18n';
import { connectLine, disconnectChannel, testChannel } from './actions';

/**
 * Your profile → LINE (T-182): Connect LINE signs in with LINE Login, then the person adds the Pactlab
 * Official Account as a friend; the link is made only after both. Messages carry no deal details.
 */
export function LineCard({ t, profile }: { t: I18n; profile: ContactProfileView }) {
  const words = t.m.settings.line;
  const channel = profile.channels.find((row) => row.kind === 'LINE');
  return (
    <Card id="line">
      <CardHeader>
        <CardTitle>{words.title}</CardTitle>
        <CardDescription>{words.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {channel ? (
          <>
            <p>
              <span className="font-medium">{words.connected}</span> · <span className="text-emerald-800">{words.verified}</span>{' '}
              <span className="text-muted-foreground">{t.fill(words.since, { date: t.date(channel.verifiedAt) })}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              <form action={testChannel.bind(null, channel.id)}>
                <Button type="submit" size="sm" variant="outline">
                  {words.test}
                </Button>
              </form>
              <form action={disconnectChannel.bind(null, channel.id)}>
                <Button type="submit" size="sm" variant="ghost">
                  {words.disconnect}
                </Button>
              </form>
            </div>
            <p className="text-xs text-muted-foreground">{words.blockHint}</p>
          </>
        ) : !profile.available.line ? (
          <p className="text-muted-foreground">{words.off}</p>
        ) : profile.line.waitingForFriend && profile.line.friendUrl ? (
          <>
            <p role="status">{words.waiting}</p>
            <div className="flex flex-wrap gap-2">
              <a href={profile.line.friendUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ size: 'sm' })}>
                {words.addFriend}
              </a>
              <a href="/settings/profile#line" className={buttonVariants({ size: 'sm', variant: 'outline' })}>
                {words.check}
              </a>
            </div>
          </>
        ) : (
          <>
            <form action={connectLine}>
              <ProviderButton type="submit" provider="line" action="sign-in" label={words.connect} locale={t.locale} />
            </form>
            <p className="text-xs text-muted-foreground">{words.connectHint}</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
