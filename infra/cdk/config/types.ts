export const ENVIRONMENT_NAMES = ['dev', 'qa', 'stage', 'prod'] as const;
export type EnvironmentName = (typeof ENVIRONMENT_NAMES)[number];

/**
 * Everything that differs between environments. Differences are data, not
 * forks of the infrastructure code. Account IDs are never committed: they are
 * supplied as CDK context (`pactlab:<env>:account`) by the deploy workflow.
 */
export interface EnvironmentConfig {
  readonly name: EnvironmentName;
  /** The one AWS CLI profile allowed to target this environment. */
  readonly profile: `pactlab-${EnvironmentName}`;
  readonly region: string;
  /**
   * Stage and production: stack termination protection, RETAIN on every
   * stateful resource and RDS deletion protection. Enforced by
   * StatefulProtectionAspect, which fails synthesis when any is missing.
   */
  readonly protectedState: boolean;
  /**
   * The environment's own network. `nat`: managed NAT gateways (production) or
   * one NAT instance (non-live, about $3–4 a month instead of about $33).
   * Ignored when the environment is on shared infrastructure (`shared`).
   */
  readonly network: { readonly maxAzs: number; readonly natGateways: number; readonly nat?: 'gateway' | 'instance' };
  /**
   * On the shared non-live base (dev and qa; Kumar, 2026-10-31; ADR 0019): one
   * network, NAT instance, load balancer and Redis. The environment keeps its
   * own database, secrets, key, buckets, services and pause; it uses its own
   * Redis logical database and a block of listener-rule priorities.
   */
  readonly shared?: { readonly base: 'nonlive'; readonly redisDb: number; readonly rulePriorityBase: number };
  readonly database: {
    readonly instanceClass: 't4g' | 'm7g' | 'r7g';
    readonly instanceSize: 'medium' | 'large' | 'xlarge';
    readonly multiAz: boolean;
    readonly allocatedStorageGiB: number;
    readonly maxAllocatedStorageGiB: number;
    readonly backupRetentionDays: number;
  };
  readonly redis: {
    readonly nodeType: string;
    readonly numCacheClusters: number;
    readonly snapshotRetentionDays: number;
  };
  /** Days a noncurrent evidence object version is kept before expiry. */
  readonly evidenceNoncurrentVersionDays: number;
  /** Object Lock default retention for exported audit archives. */
  readonly auditArchive: { readonly mode: 'GOVERNANCE' | 'COMPLIANCE'; readonly days: number };
  /**
   * The running application (ADR 0019): containers on Fargate behind one HTTPS
   * load balancer host. Absent: the environment has the data layer only.
   */
  readonly service?: ServiceConfig;
  /**
   * The environment's own copy of the marketing site, so the whole journey
   * (site → Sign up / Sign in → app) can be tested before live. Production's
   * site is `pactlab.ai` (PactlabSite, ADR 0003).
   */
  readonly site?: EnvironmentSiteConfig;
  /**
   * Pause when idle (Kumar's rule, 2026-10-30): only production runs all the
   * time. After `idleMinutes` without a request to the API, the services scale
   * to zero and the database stops; a wake page brings it back (ADR 0019).
   */
  readonly idlePause?: { readonly idleMinutes: number };
  /**
   * Hibernate when unused (Kumar, 2026-11-27; ADR 0063): dev, qa and stage only, never live. After
   * `idleHours` without use (the idle pause first, then the rest of the window paused), the
   * database is snapshotted and deleted with everything that bills by the hour; data, secrets,
   * keys and names are kept, and the environment is rebuilt on demand. `snapshotsKept`: how many
   * hibernate snapshots stay per environment. While asleep, `app.<env>` points at the sleep page
   * (CloudFront, its certificate from `-c pactlab:<env>:sleepCertificateArn`) with its Wake up button.
   */
  readonly hibernate?: { readonly idleHours: number; readonly snapshotsKept: number };
  /**
   * Log triage (T-150 live, T-157 pre-production; ADR 0048): a daily Lambda sweeps the app's logs,
   * triages error clusters with Bedrock, emails one digest and opens deduplicated GitHub issues.
   * One deployment per account: live's; dev's, sweeping dev and qa; stage's.
   */
  readonly logTriage?: LogTriageConfig;
  /** Approved feature flags, published to SSM for the application to read. */
  readonly featureFlags: {
    /** Pilot guardrails on: invite-only organizations, no self-serve signup. */
    readonly pilotMode: boolean;
    /** Whether a deal connection may be switched to LIVE mode at all. */
    readonly liveConnectors: boolean;
  };
}

/** CPU units (1024 = 1 vCPU) and memory for one Fargate task, and how many run. */
/** The two shapes of a hibernatable environment's stack (ADR 0063), chosen by `-c pactlab:<env>:power`. */
export const POWER_SHAPES = ['awake', 'hibernated'] as const;
export type PowerShape = (typeof POWER_SHAPES)[number];

export interface TaskSize {
  readonly cpu: 256 | 512 | 1024 | 2048;
  readonly memoryMiB: 512 | 1024 | 2048 | 4096;
  readonly desiredCount: number;
}

export interface ServiceConfig {
  /** The one public host: the web app, with `/v1/*` and `/health` routed to the API. */
  readonly domain: string;
  readonly web: TaskSize;
  readonly api: TaskSize;
  readonly worker: TaskSize;
  /** SES: the verified domain identity, and the sender used for sign-in and invitation email. */
  /**
   * `identityOwner: false`: another environment in the same account already
   * holds the SES identity (an account holds a domain identity once); this one
   * only sends as it.
   */
  readonly email: { readonly identityDomain: string; readonly from: string; readonly identityOwner?: boolean };
  /**
   * `guardduty`: GuardDuty Malware Protection for S3 on the evidence bucket's quarantine prefix (T-103):
   * the protection plan, its role, the scan-result rule and topic. Required on live (the app refuses to
   * start without it). `signature`: the built-in scanner, dev, qa and stage by default; turning GuardDuty on
   * for one of them is this value.
   */
  readonly malwareScanner: 'signature' | 'guardduty';
  /**
   * Bedrock models the task role may call: foundation-model id patterns and
   * the matching cross-Region inference-profile patterns (the app's routes).
   */
  readonly bedrock: {
    readonly foundationModels: readonly string[];
    readonly inferenceProfiles: readonly string[];
    /**
     * Per-alias model overrides (`BEDROCK_MODEL_*`). Absent: the app's Claude
     * routes. An interim stand-in only, while Claude access is pending (ADR 0019).
     */
    readonly modelOverrides?: { readonly balanced: string; readonly deep_review: string; readonly fast: string };
    /**
     * The deployment's default Claude lane (T-132): `bedrock`, or `anthropic` (the direct Anthropic
     * API, its key in Secrets Manager via scripts/ai-key.sh) while Bedrock is unavailable. Absent: bedrock.
     * Switching back is this one value.
     */
    readonly provider?: 'bedrock' | 'anthropic';
  };
  /**
   * `fast` (dev, qa): health checks every 10 seconds, healthy after 2, old
   * tasks drained in 5 seconds, so a release is serving in about a minute.
   * `careful` (default; stage, live): AWS's slower defaults.
   */
  readonly rollout?: 'fast' | 'careful';
  /**
   * Graceful drains (T-205): seconds the load balancer drains a stopped web or API task, and the task's
   * `stopTimeout` after SIGTERM. Absent: 5 (fast) or 15 (careful). Live and stage: CAREFUL_DRAIN_SECONDS.
   */
  readonly drainSeconds?: number;
  /**
   * Signing (T-136, ADR 0036): the adapters Pactlab signing may use (`SIGNING_PROVIDER`), in order of
   * preference. `boldsign` needs its key in Secrets Manager (scripts/signing-key.sh); until it is set,
   * the next listed adapter serves. `fixture` is never listed for live.
   */
  readonly signing: { readonly providers: readonly ('boldsign' | 'fixture')[] };
  /**
   * Company SSO through Auth0 (T-104): the environment may switch it on. Its secret
   * (`pactlab/<env>/auth0/web`: the client secret and the session key) is created holding `unset`;
   * the tenant's domain, client id and audience arrive as deploy context from the GitHub
   * Environment's variables. None of them set: email-code sign-in only.
   */
  readonly companySso?: 'auth0';
  /** Turn on pilot sign-up approval (`SIGNUP_REQUIRES_APPROVAL`). */
  readonly signupRequiresApproval: boolean;
  /** Who is emailed when an organization signs up and waits for approval (`OPERATOR_EMAIL`). */
  readonly operatorEmail?: string;
  /**
   * Marketing (T-088, docs/runbooks/marketing.md): `enabled` takes the website's guide requests
   * (`MARKETING_ENABLED`); `postalAddress` (`MARKETING_POSTAL_ADDRESS`, CAN-SPAM) lets nurture email go out.
   * Omitted: both off (Kumar, 2026-11-29: built, not started).
   */
  readonly marketing?: { readonly enabled: boolean; readonly postalAddress?: string };
  /**
   * Live Buildium (T-201b, docs/runbooks/verified-sources.md): a seller may connect its own Buildium account with a
   * read-only API key (`BUILDIUM_LIVE`). Omitted: off; synthetic Buildium accounts connect either way.
   */
  readonly buildiumLive?: boolean;
}

export interface EnvironmentSiteConfig {
  /** e.g. `dev.pactlab.ai`; the app is at `app.<this domain>`. */
  readonly domain: string;
  /** `none` outside production: noindex header, robots.txt disallows everything. */
  readonly indexing: 'public' | 'none';
}

export interface LogTriageConfig {
  /** Who receives the digest; the Lambda's SES permission is limited to this address. */
  readonly recipient: string;
  /** The repository issues open in (`owner/name`). */
  readonly githubRepo: string;
  /** The Secrets Manager name of the fine-grained token (Issues read/write on `githubRepo` only); scripts/github-triage-key.sh sets it. */
  readonly githubTokenSecretName: string;
  /**
   * The Bedrock inference profile the triage calls (the account's default Claude route). Absent:
   * cluster-only mode (T-157), for an account whose Bedrock access is not enabled yet: no model
   * permission, no model call, every verdict shown as unclassified. Setting it is the whole flip.
   */
  readonly modelId?: string;
  /** Run the queries and the triage, but send, open and store nothing: drafts go to the Lambda's log. */
  readonly dryRun: boolean;
  /** UTC hour of the daily run. */
  readonly hourUtc: number;
  /** At most this many clusters go to Bedrock per run (per environment, for a pre-production deployment). */
  readonly maxClusters: number;
  /**
   * Pre-production (T-157): the environments this account's deployment sweeps, each with its own
   * log group, triage state, issue labels (`env-triage`, `env:<name>`) and digest section. This
   * environment and others on its shared base only (the dev account: dev and qa). Absent: live,
   * as T-150 built it (`live-triage` labels and state).
   */
  readonly environments?: readonly EnvironmentName[];
}
