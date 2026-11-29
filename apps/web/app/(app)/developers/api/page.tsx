import { Card, CardContent, CardDescription, CardHeader, CardTitle, PageHeader } from '@pactlab/ui';
import { oauthOrigins } from '../../../../lib/oauth-metadata';
import { apiGet } from '../../deals/_lib/api';
import { getI18n } from '../../../../lib/i18n/server';
import { Code, type DeveloperAccess, Rich, Step } from '../_lib/code';
import { Reference, type OpenApiSpec } from './reference';

export const dynamic = 'force-dynamic';

const DEVICE = 'urn:ietf:params:oauth:grant-type:device_code';

/**
 * Developers → API (T-128): how to sign your own script in to the Pactlab API as yourself, and
 * the reference generated from the API's own route schemas (`/v1/openapi.json`).
 */
export default async function ApiDevelopersPage() {
  const { api, issuer } = oauthOrigins();
  const c = (await getI18n()).m.developers.api;
  const [access, spec] = await Promise.all([apiGet<DeveloperAccess>('/v1/me/developer-access'), apiGet<OpenApiSpec>('/v1/openapi.json')]);
  const state = access.kind === 'ok' ? access.data : null;
  const curl = `API=${api}

# 1. Ask for a sign-in code (use a name for your script; add "-d scope=api:write" only if it changes things)
curl -s -X POST $API/v1/oauth/device_authorization -d client_id=my-script

# → {"device_code":"…","user_code":"BCDF-GHJK","verification_uri":"${issuer}/device","interval":5,…}
# 2. Open ${issuer}/device, check the code and approve.

# 3. Swap the device code for tokens (poll every 5 seconds until you approve)
curl -s -X POST $API/v1/oauth/token \\
  -d grant_type=${DEVICE} \\
  -d client_id=my-script -d device_code=DEVICE_CODE

# 4. Call the API as yourself
curl -s $API/v1/deals -H "Authorization: Bearer $ACCESS_TOKEN"`;
  const python = `import time, requests

API = "${api}"
CLIENT = "my-script"

start = requests.post(f"{API}/v1/oauth/device_authorization", data={"client_id": CLIENT}).json()
print(f"Open {start['verification_uri_complete']} and approve code {start['user_code']}")

while True:
    time.sleep(start["interval"])
    reply = requests.post(f"{API}/v1/oauth/token", data={
        "grant_type": "${DEVICE}",
        "client_id": CLIENT,
        "device_code": start["device_code"],
    }).json()
    if "access_token" in reply:
        break
    if reply.get("error") not in ("authorization_pending", "slow_down"):
        raise SystemExit(reply.get("error_description"))

headers = {"Authorization": f"Bearer {reply['access_token']}"}
cursor = None
while True:  # every pact you can see, a page at a time
    page = requests.get(f"{API}/v1/deals", headers=headers, params={"limit": 100, **({"cursor": cursor} if cursor else {})}).json()
    for deal in page["items"]:
        print(deal["name"])
    cursor = page["nextCursor"]
    if not cursor:
        break`;
  const refresh = `# Access tokens last an hour. Refresh tokens rotate: use each once, keep the new one.
curl -s -X POST $API/v1/oauth/token \\
  -d grant_type=refresh_token -d client_id=my-script -d refresh_token=REFRESH_TOKEN`;

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <PageHeader
        breadcrumbs={[{ href: '/', label: c.home }, { label: c.developers }, { label: c.crumb }]}
        title={c.title}
        description={c.description}
      />

      {state && !state.pactlabSignIn ? (
        <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          {c.notPactlabSignIn}
        </p>
      ) : state && !state.apiEnabled ? (
        <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          {c.off}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{c.gettingStarted}</CardTitle>
          <CardDescription>{c.gettingStartedDescription}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <Step n={1} title={c.step1.title}>
            <p>
              <Rich text={c.step1.body} />
            </p>
            <Code label={c.step1.terminal}>{curl}</Code>
          </Step>
          <Step n={2} title={c.step2.title}>
            <p>
              <Rich text={c.step2.body} />
            </p>
            <Code label={c.step2.python}>{python}</Code>
          </Step>
          <Step n={3} title={c.step3.title}>
            <Code label={c.step3.refresh}>{refresh}</Code>
            <p>
              {c.step3.body}
            </p>
          </Step>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{c.willWont}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <p>
              <Rich text={c.will} />
            </p>
            <p>
              <Rich text={c.wont} />
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{c.errorsTitle}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <p>
              <Rich text={c.errorsBody} />
            </p>
            <p>
              {c.seeScripts}{' '}
              <a href="/settings#connected-apps" className="font-medium text-indigo-ink underline">
                {c.connectedApps}
              </a>
              . <Rich text={c.webSignIn.replace('{resource}', `${api}/v1`)} />
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{c.referenceTitle}</CardTitle>
          <CardDescription>
            {c.referenceDescription}{' '}
            <a href={`${api}/v1/openapi.json`} className="font-medium text-indigo-ink underline">
              {c.download}
            </a>{' '}
            {c.downloadAfter}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {spec.kind === 'ok' ? <Reference spec={spec.data} copy={c.reference} /> : <p className="text-sm text-muted-foreground">{c.referenceFailed}</p>}
        </CardContent>
      </Card>
    </div>
  );
}
