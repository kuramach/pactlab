import { randomBytes } from 'node:crypto';
import { Global, Module, type DynamicModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { NO_SPEECH_TO_TEXT, NO_TEXT_TO_SPEECH, NotConfiguredClaudeGateway, type SpeechToText, type TextToSpeech } from '@pactlab/ai';
import type { PrismaClient } from '@pactlab/db';
import type { Logger } from '@pactlab/observability';
import { AuditModule } from './audit/audit.module';
import { AuthGuard } from './auth/auth.guard';
import { LivePeriod, LivePeriodGuard } from './deals/live-period';
import { AI_OFF, type AiStatusView, type AiModelsRuntime } from './ai/ai-provider';
import { AiModule } from './ai/ai.module';
import { BalanceSheetModule } from './balance-sheet/balance-sheet.module';
import { PhasesModule } from './phases/phases.module';
import { CloseModule } from './close/close.module';
import { FixtureMarketRentProvider, FixturePhotoProvider, FixturePropertyProvider, FixturePropertyRecordProvider, FixtureSigningProvider, type DocuSignOAuth, type MarketRentProvider, type PropertyDataProvider, type PropertyPhotoProvider, type PropertyRecordProvider, type SigningProvider, type SigningWebhook } from '@pactlab/connectors';
import { VentureModule } from './venture/venture.module';
import { AdminModule } from './admin/admin.module';
import { SourceHealthModule } from './sources/source-health.module';
import { ForesightModule } from './foresight/foresight.module';
import { EngineeringModule } from './engineering/engineering.module';
import { ComparablesModule } from './comparables/comparables.module';
import { CompositeIdentityVerifier, type IdentityVerifier } from './auth/identity';
import { PACTLAB_TOKEN_ISSUER, PactlabTokens } from './auth/pactlab-token';
import { DealsModule } from './deals/deals.module';
import { DocumentsModule, type DocumentsModuleDependencies } from './documents/documents.module';
import { EmailLoginModule } from './email-login/email-login.module';
import { RinseModule } from './rinse/rinse.module';
import { SignupModule } from './signup/signup.module';
import { UnavailableEmailSender, type EmailSender } from './email-login/email-sender';
import type { WebAuthnRelyingParty } from './email-login/passkeys.service';
import { PrismaDocumentsRepository } from './documents/prisma-documents.repository';
import { UnavailableMalwareScanner, UnavailableObjectStore } from './documents/storage-adapters';
import { FindingsModule } from './findings/findings.module';
import { PrismaFindingsRepository } from './findings/prisma-findings.repository';
import { HealthController } from './health/health.controller';
import { ReleaseInfo } from './health/release-info';
import { MeModule } from './me/me.module';
import { OrganizationModule } from './organization/organization.module';
import { ImportsModule, type ImportsModuleDependencies } from './imports/imports.module';
import { UnavailableUploadStore } from './imports/upload-store';
import { MarketRentsModule } from './market-rents/market-rents.module';
import { PropertyProfileModule } from './property-profile/property-profile.module';
import { MetricsModule } from './metrics/metrics.module';
import { PactsModule } from './pacts/pacts.module';
import { PrismaValuationRepository } from './valuation/prisma-valuation.repository';
import { ValuationModule } from './valuation/valuation.module';
import { API_TOKENS, IDENTITY_VERIFIER, LOGGER, PACK_RELEASE, PRISMA } from './tokens';
import { PROVIDER_DEPENDENCIES, providerDependencies, type ProviderSettings } from './connections/provider-dependencies';
import { InlineRepositorySyncQueue, REPOSITORY_SYNC_QUEUE, type RepositorySyncQueue } from './connections/repository-sync-queue';
import type { LensRegistry } from '@pactlab/domain';
import type { PackRegistry } from './findings/pack-rules';
import { FixtureMacroForecastProvider, type MacroForecastProvider } from '@pactlab/connectors';
import { SaleModule } from './sale/sale.module';
import { RegulatoryModule } from './regulatory/regulatory.module';
import { DealDeletionModule } from './deals/deletion/deal-deletion.module';
import { InvitationsModule } from './invitations/invitations.module';
import { FinancingModule } from './financing/financing.module';
import { ReportsModule } from './reports/reports.module';
import { CriticalsModule } from './criticals/criticals.module';
import { DEFAULT_LENS_REGISTRY, LENS_REGISTRY } from './lenses/lens-selection';
import { LensesModule } from './lenses/lenses.module';
import { QoeModule } from './qoe/qoe.module';
import { SyndicationModule } from './syndication/syndication.module';
import { MusicModule } from './music/music.module';
import { EnergyModule } from './energy/energy.module';
import { FintechModule } from './fintech/fintech.module';
import { HealthcareModule } from './healthcare/healthcare.module';
import { ClinicsModule } from './clinics/clinics.module';
import { PharmaModule } from './pharma/pharma.module';
import { EcommerceModule } from './ecommerce/ecommerce.module';
import { ProfessionalServicesModule } from './professional-services/professional-services.module';
import { TelecomModule } from './telecom/telecom.module';
import { SpvModule } from './spv/spv.module';
import { BrandModule } from './brand/brand.module';
import { FeatureCardsModule } from './feature-cards/feature-cards.module';
import { SupportChatModule } from './support-chat/support-chat.module';
import { type FeatureRequestIntake } from './support-chat/feature-request-intake';
import { DatabaseFeatureRequestIntake } from './feature-requests/database-feature-request-intake';
import { FeatureRequestsModule } from './feature-requests/feature-requests.module';
import { EmailEventsModule } from './email-events/email-events.module';
import type { SnsVerifier } from './email-events/sns';
import { HttpsWebFetcher, type WebFetcher } from './common/safe-fetch';
import { IcModule } from './ic/ic.module';
import { ConfirmationModule } from './confirmation/confirmation.module';
import { SellerModule } from './seller/seller.module';
import { StructuringModule } from './structuring/structuring.module';
import { VerifiedSourcesModule } from './verified-sources/verified-sources.module';
import { PactEndModule } from './deals/pact-end';
import type { VerifiedSourceDependencies } from './verified-sources/verified-sources.service';
import { BillingModule } from './billing/billing.module';
import { ResellersModule } from './resellers/resellers.module';
import { LeadsModule } from './leads/leads.module';
import { DemoRequestsModule } from './demo-requests/demo-requests.module';
import { ConnectorStatusModule } from './connector-status/connector-status.module';
import type { PublicConnectorStatus } from '@pactlab/contracts';
import { PactPricingModule } from './pact-pricing/pact-pricing.module';
import { FixtureBillingProvider, FixturePayoutProvider, type BillingProvider, type PayoutProvider, type LineChannel, type SlackApp, type TeamsBot, type TelegramBot, type WebPushSender, type WhatsAppSender } from '@pactlab/connectors';
import type { ExamBank } from '@pactlab/domain';
import { McpModule } from './mcp/mcp.module';
import type { CostSource } from './admin/cost/cost-explorer';
import type { EnvironmentPowerSource } from './admin/cost/environment-power';
import { AgentProposalsModule } from './agent-proposals/agent-proposals.module';
import { ApiAccessTokens, McpAccessTokens } from './oauth/access-tokens';
import { HttpsClientMetadataFetcher, type ClientMetadataFetcher } from './oauth/client-metadata';
import { OAuthModule } from './oauth/oauth.module';
import { NotificationsModule } from './notifications/notifications.module';
import { ChatSender } from './contacts/chat-sender';
import { ContactsModule } from './contacts/contacts.module';
import { LINE_FREE_MONTHLY_MESSAGES } from './contacts/line-allowance';
import type { IdentityEmailSource } from './contacts/auth0-userinfo';
import { DatabaseSuppressionList } from './email-events/email-events.service';

/** Pseudonym key where no server secret is mounted (local runs and tests); deployments derive it from AUTH_TOKEN_SECRET. */
const LOCAL_DISCLOSURE_KEY = 'pactlab-local-disclosure-key-not-a-secret';

export interface AppDependencies {
  /** Pactlab Rinse preparers (T-178b): where invite links point, and per-account AI limits. */
  rinse?: { siteOrigin?: string; limits?: { perTenMinutes: number; perDay: number } };
  /** Real AWS spend for the hosting-cost console: Cost Explorer in the payer account (live only). */
  hostingCost?: { source?: CostSource | null; power?: EnvironmentPowerSource | null; now?: () => Date };
  prisma: PrismaClient;
  identityVerifier: IdentityVerifier;
  logger: Logger;
  /** Which release the services run (T-100); omitted: a local release (APP_VERSION, commit "local"). */
  release?: ReleaseInfo;
  /**
   * Document storage, scanning and model access. Omitted adapters fail
   * closed: uploads are rejected and AI calls report NOT_CONFIGURED.
   */
  documents?: Partial<Omit<DocumentsModuleDependencies, 'repository'>>;
  /** What `GET /v1/ai/status` reports; describes `documents.gateway`. Omitted: AI off. */
  aiStatus?: AiStatusView;
  /** AI models in the admin console (T-131): the route resolver and evaluator; null where AI is off. */
  aiModels?: AiModelsRuntime | null;
  /**
   * Live provider access: credential store, Pactlab's GitHub App, HTTP client.
   * Omitted: no stored credentials and no App, so live connections fail closed.
   */
  providers?: ProviderSettings;
  /**
   * Where a GitHub account's repository syncs run (T-056): the worker's queue,
   * or (omitted) the API process itself, a few repositories at a time.
   */
  repositorySyncQueue?: RepositorySyncQueue;
  /** Billing export storage and scanning. Omitted adapters fail closed: uploads are rejected. */
  uploads?: Partial<ImportsModuleDependencies>;
  /**
   * Email one-time-code sign-in. Omitted: Pactlab-issued tokens are rejected
   * and the /v1/auth endpoints are not mounted. Without a sender, codes are
   * never delivered.
   */
  emailLogin?: { tokenSecret: string; emailSender?: EmailSender; webauthn?: WebAuthnRelyingParty };
  /** Verified sources (T-200): the pseudonym key secret when email login is not mounted, and a test clock. */
  verifiedSources?: { keySecret?: string; now?: () => Date; live?: VerifiedSourceDependencies['live']; netSuite?: VerifiedSourceDependencies['netSuite']; hubSpot?: VerifiedSourceDependencies['hubSpot']; salesforce?: VerifiedSourceDependencies['salesforce']; plaid?: VerifiedSourceDependencies['plaid']; buildium?: VerifiedSourceDependencies['buildium']; xero?: VerifiedSourceDependencies['xero'] };
  /** SES delivery events (T-109): the SNS topic's verifier; absent, the endpoint refuses every message. */
  emailEvents?: { verifier: SnsVerifier | null };
  /**
   * E-signature (T-107). `docusign`: Pactlab's app registration, which organizations connect
   * their own DocuSign accounts to. `fixture`: the fixture provider, outside production only.
   */
  signing?: {
    fixture: boolean;
    docusign: { oauth: DocuSignOAuth; connectHmacKey: string; redirectUri: string } | null;
    /** Pactlab's BoldSign account (T-136): the adapter and, once registered, its webhook. */
    boldsign?: { provider: SigningProvider; webhook: SigningWebhook | null } | null;
    /** What Pactlab signing sends with. Default: BoldSign when configured, else the fixture when on. */
    pactlab?: 'BOLDSIGN' | 'FIXTURE' | null;
    /** Until the production go: the only recipients envelopes may go to (addresses or `@domain`s). */
    testRecipients?: readonly string[] | null;
    /** How often the polling fallback asks about an open envelope (default one minute). */
    pollIntervalMs?: number;
  };
  /** Property data for teaser pages (batch 2): RentCast with a key; the fixture outside production; null hides the lookup. */
  property?: PropertyDataProvider | null;
  /** Market rents for a rent roll (T-158): RentCast with its key; the fixture outside production; null turns the check off. */
  marketRents?: MarketRentProvider | null;
  /** Property profile records (T-188): RentCast with its key; the fixture outside production; null turns population off. */
  propertyRecords?: PropertyRecordProvider | null;
  /** Property photos (T-188): Google Maps Platform with its key; the fixture outside production; null turns the gallery off. */
  propertyPhotos?: PropertyPhotoProvider | null;
  /**
   * Billing (T-087): the provider (Stripe with a key; otherwise the fixture outside production),
   * whether pact creation is gated (BILLING_ENFORCEMENT, default off) and Stripe Tax.
   */
  billing?: { provider?: BillingProvider; enforce?: boolean; automaticTax?: boolean };
  /** The reseller program (T-093): Stripe Connect behind its seam (the fixture until approved), and a test clock. */
  resellers?: { payouts?: PayoutProvider; clock?: () => Date; examBanks?: ReadonlyMap<number, ExamBank> };
  /**
   * Self-serve sign-up (needs `emailLogin` for the hash secret and sender).
   * Defaults: approval required, no operator email.
   */
  signup?: { requiresApproval?: boolean; operatorEmail?: string | null; loginUrl: string };
  /** Shown to operators so they always know which environment the console is looking at. */
  environment?: string;
  /** Whether unreleased packs may be started (default: yes, as in local runs and tests). */
  packPreview?: boolean;
  appVersion?: string;
  /** Foresight voice (Amazon Transcribe and Polly). Omitted: voice is unavailable; typing works. */
  voice?: { speechToText: SpeechToText; textToSpeech: TextToSpeech };
  /** Published macro forecasts for Foresight (T-094 B10). Omitted: invented fixture series (tests). */
  macroForecasts?: MacroForecastProvider;
  /** Live checks the public data it uses (T-137 follow-up); off unless set (tests, fixture data). */
  sourceChecks?: { intervalHours: number; operatorEmail: string | null };
  /** Fetches company websites for brand kits (T-123); tests inject a fixture server. */
  webFetcher?: WebFetcher;
  /** Refresh Foresight forecasts in the background when the tab is opened. Default on. */
  foresightAutoBaseline?: boolean;
  /**
   * The MCP server and its OAuth (T-084): the issuer (the web origin, where the consent page and
   * metadata live) and the MCP server's canonical URI. Omitted: neither is mounted.
   */
  mcp?: { issuer: string; resource: string; clientMetadata?: ClientMetadataFetcher };
  /**
   * Pact activity notifications (T-145): run the email dispatcher on a timer in this process (deployed and
   * local runs). Omitted (tests): the inbox works and nothing is sent until the dispatcher is run directly.
   */
  notifications?: { dispatch: boolean; intervalMs?: number };
  /**
   * Contact details (T-180, ADR 0064): Auth0's `/userinfo` for the verified email claim, the Telegram bot and
   * the WhatsApp sender. Omitted or null: that part is off (Telegram and WhatsApp are off by default).
   */
  contacts?: { identityEmails?: IdentityEmailSource | null; telegram?: TelegramBot | null; whatsapp?: WhatsAppSender | null; slack?: SlackApp | null; teams?: TeamsBot | null; push?: WebPushSender | null; line?: LineChannel | null; lineMonthlyCap?: number };
  /**
   * Product-help chat (T-175): where handed-off questions and confirmed feature requests go. Omitted: no team
   * address, so the panel offers the contact address instead; `featureIntake` defaults to emailing the team.
   */
  supportChat?: { teamEmail: string | null; featureIntake?: FeatureRequestIntake };
  /**
   * Feature-request triage (T-176): `taskRepository` (`owner/repo`) is where the approve link opens the issue the
   * triage-to-task workflow files as a task; `callbackSecret` signs that workflow's callback. Both optional.
   */
  featureRequests?: { taskRepository?: string | null; callbackSecret?: string | null };
  /** Pack and finding-rule registries. Omitted: the domain registries (tests inject a test-only rule). */
  packs?: PackRegistry;
  /** Pack lens registry (T-218). Omitted: the domain registry (tests inject a test-only lens). */
  lenses?: LensRegistry;
  /**
   * Marketing leads and nurture (T-088, docs/runbooks/marketing.md). Omitted: no guide requests are taken and
   * nothing is sent (tests that run the sweep directly pass `scheduled: false`).
   */
  marketing?: { capture: boolean; postalAddress: string | null; siteOrigin: string; apiOrigin?: string; scheduled: boolean; intervalMs?: number };
  /** The website's Book a demo form (T-214g): where Pactlab is told. Omitted: the support team's address (supportChat). */
  demoRequests?: { teamEmail: string | null };
  /** Which connectors this environment's keys make live (T-214j, `publicConnectorStatus`). Omitted: none configured. */
  connectorStatus?: PublicConnectorStatus;
}

/** The passkey relying party for a web origin: its host, unless configured otherwise. */
export function relyingParty(origin: string, rpId?: string): WebAuthnRelyingParty {
  return { rpId: rpId ?? new URL(origin).hostname, rpName: 'Pactlab', origin: new URL(origin).origin };
}

@Global()
@Module({})
class InfrastructureModule {
  static register(deps: AppDependencies, identityVerifier: IdentityVerifier, apiTokens: ApiAccessTokens | null): DynamicModule {
    const providers = providerDependencies({ ...deps.providers, ...(deps.emailLogin?.tokenSecret ? { stateSecret: deps.emailLogin.tokenSecret } : {}) });
    return {
      module: InfrastructureModule,
      providers: [
        { provide: API_TOKENS, useValue: apiTokens },
        { provide: PRISMA, useValue: deps.prisma },
        { provide: IDENTITY_VERIFIER, useValue: identityVerifier },
        { provide: LOGGER, useValue: deps.logger },
        { provide: PACK_RELEASE, useValue: { preview: deps.packPreview ?? true } },
        { provide: LENS_REGISTRY, useValue: deps.lenses ?? DEFAULT_LENS_REGISTRY },
        { provide: PROVIDER_DEPENDENCIES, useValue: providers },
        { provide: REPOSITORY_SYNC_QUEUE, useValue: deps.repositorySyncQueue ?? new InlineRepositorySyncQueue(deps.prisma, { app: providers.githubApp?.auth ?? null, secrets: providers.secrets, fetch: providers.fetch }) },
      ],
      exports: [PRISMA, IDENTITY_VERIFIER, API_TOKENS, LOGGER, PACK_RELEASE, LENS_REGISTRY, PROVIDER_DEPENDENCIES, REPOSITORY_SYNC_QUEUE],
    };
  }
}

@Module({})
export class AppModule {
  static register(deps: AppDependencies): DynamicModule {
    const findings = new PrismaFindingsRepository(deps.prisma);
    const valuation = new PrismaValuationRepository(deps.prisma, deps.lenses ?? DEFAULT_LENS_REGISTRY);
    const tokens = deps.emailLogin ? new PactlabTokens(deps.emailLogin.tokenSecret, deps.prisma) : null;
    // Each token goes to the verifier of its issuer; an organization accepts only its own method.
    const identityVerifier = new CompositeIdentityVerifier({
      auth0: deps.identityVerifier,
      pactlab: tokens,
      pactlabIssuer: PACTLAB_TOKEN_ISSUER,
    });
    const invitations = InvitationsModule.register({
      emailSender: deps.emailLogin?.emailSender ?? new UnavailableEmailSender(),
      appOrigin: deps.signup?.loginUrl ? new URL(deps.signup.loginUrl).origin : 'http://localhost:3000',
    });
    // Built once: the MCP server (T-084) shares these instances with the REST API.
    const foresightModule = ForesightModule.register({
      gateway: deps.documents?.gateway ?? new NotConfiguredClaudeGateway(),
      aiEnabled: deps.aiStatus?.enabled ?? false,
      speechToText: deps.voice?.speechToText ?? NO_SPEECH_TO_TEXT,
      textToSpeech: deps.voice?.textToSpeech ?? NO_TEXT_TO_SPEECH,
      macroForecasts: deps.macroForecasts ?? new FixtureMacroForecastProvider(),
      autoBaseline: deps.foresightAutoBaseline ?? true,
    });
    const documentsModule = DocumentsModule.register({
      repository: new PrismaDocumentsRepository(deps.prisma),
      objectStore: deps.documents?.objectStore ?? new UnavailableObjectStore(),
      malwareScanner: deps.documents?.malwareScanner ?? new UnavailableMalwareScanner(),
      gateway: deps.documents?.gateway ?? new NotConfiguredClaudeGateway(),
      ...(deps.documents?.contextBudgetChars !== undefined ? { contextBudgetChars: deps.documents.contextBudgetChars } : {}),
      // T-103: uploads wait in quarantine for the managed scanner where one is configured.
      ...(deps.documents?.quarantine ? { quarantine: deps.documents.quarantine } : {}),
      ...(deps.documents?.scanSettings ? { scanSettings: deps.documents.scanSettings } : {}),
      ...(deps.documents?.scanEvents ? { scanEvents: deps.documents.scanEvents } : {}),
    });
    const valuationModule = ValuationModule.register({ valuation, findings, pricing: { gateway: deps.documents?.gateway ?? new NotConfiguredClaudeGateway() } });
    // Reports (T-110), shared with the investment committee (T-118): an IC pack is a report.
    // Buyer financing (T-117): shared with reports, which show it as the reader may see it.
    const financingModule = FinancingModule.register({ objectStore: deps.documents?.objectStore ?? new UnavailableObjectStore(), scanner: deps.documents?.malwareScanner ?? new UnavailableMalwareScanner() });
    // Quality of earnings (T-135): its peg goes onto the draft terms; reports carry its section.
    const qoeModule = QoeModule.register({ valuation: valuationModule });
    const reportsModule = ReportsModule.register({ store: deps.documents?.objectStore ?? new UnavailableObjectStore(), shared: [valuationModule, documentsModule, financingModule, qoeModule] });
    // Suggestions from connected AI apps, decided in the app (T-084b).
    const agentProposalsModule = AgentProposalsModule.register({ valuation: valuationModule, documents: documentsModule });
    // Pactlab's OAuth server for the MCP server (T-084) and the REST API (T-128), with Pactlab sign-in only.
    // The API is the MCP server's parent path: `<origin>/v1`.
    const apiTokens = deps.emailLogin && deps.mcp ? new ApiAccessTokens(deps.emailLogin.tokenSecret, deps.mcp.issuer, deps.mcp.resource.replace(/\/mcp$/, '')) : null;
    const oauthModule =
      deps.emailLogin && deps.mcp && apiTokens
        ? OAuthModule.register({
            accessTokens: new McpAccessTokens(deps.emailLogin.tokenSecret, deps.mcp.issuer, deps.mcp.resource),
            apiTokens,
            clientMetadata: deps.mcp.clientMetadata ?? new HttpsClientMetadataFetcher(),
            hashSecret: deps.emailLogin.tokenSecret,
          })
        : null;
    // Billing (T-087): registered globally so pact creation and sign-up can use it.
    const webOrigin = deps.signup?.loginUrl ? new URL(deps.signup.loginUrl).origin : 'http://localhost:3000';
    const billingModule = BillingModule.register({
      provider: deps.billing?.provider ?? new FixtureBillingProvider(randomBytes(24).toString('hex'), `${webOrigin}/billing/fixture-checkout`),
      enforce: deps.billing?.enforce ?? false,
      automaticTax: deps.billing?.automaticTax ?? false,
      appOrigin: webOrigin,
      hashSecret: deps.emailLogin?.tokenSecret ?? randomBytes(32).toString('hex'),
    });
    // Pact pricing storage (T-177a); the same address-hash key as billing's promo checks.
    const pactPricingModule = PactPricingModule.register({ hashSecret: deps.emailLogin?.tokenSecret ?? randomBytes(32).toString('hex') });
    return {
      module: AppModule,
      imports: [
        InfrastructureModule.register(deps, identityVerifier, apiTokens),
        // What must stop when a pact ends: a verified bank feed is removed at Plaid (T-200d).
        PactEndModule,
        ResellersModule.register({
          payouts: deps.resellers?.payouts ?? new FixturePayoutProvider(`${webOrigin}/reseller/connect/fixture`),
          emailSender: deps.emailLogin?.emailSender ?? null,
          appOrigin: webOrigin,
          hashSecret: deps.emailLogin?.tokenSecret ?? randomBytes(32).toString('hex'),
          ...(deps.resellers?.clock ? { clock: deps.resellers.clock } : {}),
          ...(deps.resellers?.examBanks ? { examBanks: deps.resellers.examBanks } : {}),
        }),
        billingModule,
        pactPricingModule,
        DealsModule,
        MeModule,
        MetricsModule,
        // Market rents (T-158); the fixture unless an environment says otherwise.
        MarketRentsModule.register(deps.marketRents === undefined ? new FixtureMarketRentProvider() : deps.marketRents),
        PropertyProfileModule.register({
          record: deps.propertyRecords === undefined ? new FixturePropertyRecordProvider() : deps.propertyRecords,
          photos: deps.propertyPhotos === undefined ? new FixturePhotoProvider() : deps.propertyPhotos,
        }),
        PactsModule,
        BalanceSheetModule,
        PhasesModule,
        CloseModule.register({
          fixtureSigning: deps.signing?.fixture === false ? null : new FixtureSigningProvider(),
          docusign: deps.signing?.docusign ?? null,
          boldsign: deps.signing?.boldsign ?? null,
          pactlabSigning: deps.signing?.pactlab !== undefined ? deps.signing.pactlab : deps.signing?.boldsign ? 'BOLDSIGN' : deps.signing?.fixture === false ? null : 'FIXTURE',
          testRecipients: deps.signing?.testRecipients ?? null,
          appOrigin: webOrigin,
          pollIntervalMs: deps.signing?.pollIntervalMs ?? 60_000,
          secrets: deps.providers?.secrets ?? null,
          stateSecret: deps.emailLogin?.tokenSecret ?? 'signing-state-unconfigured',
          documents: deps.documents?.objectStore ?? new UnavailableObjectStore(),
        }),
        VentureModule,
        foresightModule,
        SourceHealthModule.register({
          macroForecasts: deps.macroForecasts ?? new FixtureMacroForecastProvider(),
          emailSender: deps.emailLogin?.emailSender ?? null,
          operatorEmail: deps.sourceChecks?.operatorEmail ?? null,
          environment: deps.environment ?? 'local',
          scheduled: deps.sourceChecks !== undefined,
          intervalHours: deps.sourceChecks?.intervalHours ?? 6,
        }),
        AdminModule.register({
          emailSender: deps.emailLogin?.emailSender ?? null,
          loginUrl: deps.signup?.loginUrl ?? 'http://localhost:3000/login',
          appVersion: deps.appVersion ?? process.env['npm_package_version'] ?? '0.0.0',
          environment: deps.environment ?? 'local',
          linkSealSecret: deps.emailLogin?.tokenSecret ?? null,
        }, {
          source: deps.hostingCost?.source ?? null,
          power: deps.hostingCost?.power ?? null,
          // The pactlab:environment tag the stacks carry: APP_ENV, except production is "prod".
          environment: deps.environment === 'production' ? 'prod' : (deps.environment ?? 'local'),
          ...(deps.hostingCost?.now ? { now: deps.hostingCost.now } : {}),
        }, deps.aiModels ?? null),
        EngineeringModule,
        AuditModule,
        OrganizationModule,
        AiModule.register(deps.aiStatus ?? AI_OFF, deps.aiModels ?? null),
        ImportsModule.register({
          objectStore: deps.uploads?.objectStore ?? new UnavailableUploadStore(),
          malwareScanner: deps.uploads?.malwareScanner ?? new UnavailableMalwareScanner(),
          importQueue: deps.uploads?.importQueue ?? null,
          // The mapping assistant for files not in the standard template; off, names are matched only.
          gateway: deps.documents?.gateway ?? new NotConfiguredClaudeGateway(),
          documentStore: deps.documents?.objectStore ?? null,
        }),
        FindingsModule.register(findings, deps.packs),
        valuationModule,
        ComparablesModule.register({ valuation, findings }),
        documentsModule,
        // Reports (T-110): the same service instances the app reads through.
        qoeModule,
        // Deal Criticals (T-179): the org's red lines rated on every pact; words and document metrics read by AI.
        // Pack lens selection (T-218): org defaults, pact choices and their overrides.
        LensesModule,
        CriticalsModule.register({ gateway: deps.documents?.gateway ?? new NotConfiguredClaudeGateway() }),
        // Multifamily syndication (T-106): offering extraction runs through the documents module.
        SyndicationModule.register({ documents: documentsModule }),
        // Music rights (T-140): register extraction runs through the documents module.
        MusicModule.register({ documents: documentsModule }),
        // Energy generation & rights (T-142): report extraction runs through the documents module.
        EnergyModule.register({ documents: documentsModule }),
        // Fintech (T-159): the read-only Payments page; its checks run through Findings.
        FintechModule,
        // Healthcare services (T-160): the read-only Practice page; its checks run through Findings.
        HealthcareModule,
        // Small clinics (T-161): the read-only Clinic page; its checks run through Findings.
        ClinicsModule,
        // Pharma & biotech (T-163): the read-only Pipeline page; its checks run through Findings.
        PharmaModule,
        // E-commerce and DTC (T-164): the read-only Channels page; its checks run through Findings.
        EcommerceModule,
        // IT and professional services (T-167): the read-only Practice page; its checks run through Findings.
        ProfessionalServicesModule,
        // Telecom and media (T-168): the read-only Subscribers page; its checks run through Findings.
        TelecomModule,
        // Startup equity SPV (T-141): investors are invited to their seats through the invitations module.
        SpvModule.register(invitations),
        reportsModule,
        IcModule.register({ reports: reportsModule }),
        // Buyer protection at close (T-197): the confirmation pass and the closing checklist.
        ConfirmationModule.register({ documents: documentsModule, qoe: qoeModule, store: deps.documents?.objectStore ?? new UnavailableObjectStore() }),
        // Seller success (T-196): the seller's price guidance, justification pack and sell-fast posture.
        SellerModule.register({ valuation: valuationModule, store: deps.documents?.objectStore ?? new UnavailableObjectStore() }),
        // Seller pre-sale structuring readiness (T-122): the seller's party only; its evidence is stored apart from the document library.
        StructuringModule.register({ objectStore: deps.documents?.objectStore ?? new UnavailableObjectStore(), scanner: deps.documents?.malwareScanner ?? new UnavailableMalwareScanner() }),
        // Verified source extraction (T-200): seller-granted server-to-server pulls, forensics, staged disclosure,
        // the clean team and independent confirmations (T-200h, sent with Pactlab's own email), the bank feed (T-200d), Buildium (T-201), live CRM consent (T-200l) and live Xero consent (T-200j).
        VerifiedSourcesModule.register({ store: deps.documents?.objectStore ?? new UnavailableObjectStore(), keySecret: deps.verifiedSources?.keySecret ?? deps.emailLogin?.tokenSecret ?? LOCAL_DISCLOSURE_KEY, ...(deps.verifiedSources?.now ? { now: deps.verifiedSources.now } : {}), live: deps.verifiedSources?.live ?? null, netSuite: deps.verifiedSources?.netSuite ?? null, hubSpot: deps.verifiedSources?.hubSpot ?? null, salesforce: deps.verifiedSources?.salesforce ?? null, plaid: deps.verifiedSources?.plaid ?? null, xero: deps.verifiedSources?.xero ?? null, buildium: deps.verifiedSources?.buildium ?? null, email: deps.emailLogin?.emailSender ? { sender: deps.emailLogin.emailSender, webOrigin } : null }),
        BrandModule.register({ store: deps.documents?.objectStore ?? new UnavailableObjectStore(), fetcher: deps.webFetcher ?? new HttpsWebFetcher() }),
        FeatureCardsModule,
        SupportChatModule.register({
          gateway: deps.documents?.gateway ?? new NotConfiguredClaudeGateway(),
          emailSender: deps.emailLogin?.emailSender ?? null,
          teamEmail: deps.supportChat?.teamEmail ?? null,
          // Confirmed requests become proposals in the triage queue (T-176); the chat can never create a task.
          featureIntake: deps.supportChat?.featureIntake ?? new DatabaseFeatureRequestIntake(deps.prisma, deps.logger, { sender: deps.emailLogin?.emailSender ?? null, address: deps.supportChat?.teamEmail ?? null }),
        }),
        FeatureRequestsModule.register({
          emailSender: deps.emailLogin?.emailSender ?? null,
          teamEmail: deps.supportChat?.teamEmail ?? null,
          taskRepository: deps.featureRequests?.taskRepository ?? null,
          callbackSecret: deps.featureRequests?.callbackSecret ?? null,
          appUrl: webOrigin,
        }),
        NotificationsModule.register({
          emailSender: deps.emailLogin?.emailSender ?? null,
          suppression: deps.emailLogin?.tokenSecret ? new DatabaseSuppressionList(deps.prisma, deps.emailLogin.tokenSecret) : null,
          appOrigin: webOrigin,
          scheduled: deps.notifications?.dispatch ?? false,
          intervalMs: deps.notifications?.intervalMs ?? 60_000,
          channels: {
            telegram: deps.contacts?.telegram ?? null,
            whatsapp: deps.contacts?.whatsapp ?? null,
            // Slack and Teams (T-181): direct messages from the Pactlab bot, off unless configured.
            chat: new ChatSender(deps.contacts?.slack ?? null, deps.contacts?.teams ?? null, deps.providers?.secrets ?? null),
            // Web push on a person's devices (T-146): VAPID, off unless configured.
            push: deps.contacts?.push ?? null,
            // LINE (T-182): the Pactlab Official Account, off unless configured; stops at the month's allowance.
            line: deps.contacts?.line ?? null,
            lineMonthlyCap: deps.contacts?.lineMonthlyCap ?? LINE_FREE_MONTHLY_MESSAGES,
          },
        }),
        ContactsModule.register({
          emailSender: deps.emailLogin?.emailSender ?? null,
          // Without the token secret (some tests), a per-process key: codes then hold within one process.
          hashSecret: deps.emailLogin?.tokenSecret ?? randomBytes(32).toString('hex'),
          appOrigin: webOrigin,
          identityEmails: deps.contacts?.identityEmails ?? null,
          telegram: deps.contacts?.telegram ?? null,
          whatsapp: deps.contacts?.whatsapp ?? null,
          line: deps.contacts?.line ?? null,
          lineMonthlyCap: deps.contacts?.lineMonthlyCap ?? LINE_FREE_MONTHLY_MESSAGES,
        }, {
          slack: deps.contacts?.slack ?? null,
          teams: deps.contacts?.teams ?? null,
          secrets: deps.providers?.secrets ?? null,
          hashSecret: deps.emailLogin?.tokenSecret ?? randomBytes(32).toString('hex'),
          appOrigin: webOrigin,
        }),
        // Marketing leads (T-088): the website's guide requests, off unless MARKETING_ENABLED; nurture also needs the postal address.
        LeadsModule.register({
          emailSender: deps.emailLogin?.emailSender ?? null,
          suppression: deps.emailLogin?.tokenSecret ? new DatabaseSuppressionList(deps.prisma, deps.emailLogin.tokenSecret) : null,
          hashSecret: deps.emailLogin?.tokenSecret ?? randomBytes(32).toString('hex'),
          appOrigin: webOrigin,
          apiOrigin: deps.marketing?.apiOrigin ?? webOrigin,
          siteOrigin: deps.marketing?.siteOrigin ?? 'https://pactlab.ai',
          capture: deps.marketing?.capture ?? false,
          postalAddress: deps.marketing?.postalAddress ?? null,
          scheduled: deps.marketing?.scheduled ?? false,
          intervalMs: deps.marketing?.intervalMs ?? 600_000,
        }),
        // The public connector status (T-214j): the site's build and the app read what is live from it.
        ConnectorStatusModule.register(deps.connectorStatus ?? { connectors: [], switches: { buildiumLive: false } }),
        // Book a demo (T-214g): the website's form, always on; the team is emailed and the console lists every request.
        DemoRequestsModule.register({
          emailSender: deps.emailLogin?.emailSender ?? null,
          teamEmail: deps.demoRequests?.teamEmail ?? deps.supportChat?.teamEmail ?? null,
          hashSecret: deps.emailLogin?.tokenSecret ?? randomBytes(32).toString('hex'),
          appOrigin: webOrigin,
        }),
        EmailEventsModule.register({ verifier: deps.emailEvents?.verifier ?? null, fetcher: deps.webFetcher ?? new HttpsWebFetcher(), hashSecret: deps.emailLogin?.tokenSecret ?? randomBytes(32).toString('hex') }),
        ...(tokens && deps.emailLogin
          ? [
              EmailLoginModule.register({
                tokens,
                emailSender: deps.emailLogin.emailSender ?? new UnavailableEmailSender(),
                hashSecret: deps.emailLogin.tokenSecret,
                // Passkeys are bound to the web host (T-108); tests and local runs use the sign-in page's origin.
                webauthn: deps.emailLogin.webauthn ?? relyingParty(deps.signup?.loginUrl ? new URL(deps.signup.loginUrl).origin : 'http://localhost:3000'),
              }),
            ]
          : []),
        // Pactlab Rinse preparers (T-178b): prep invites, desktop sign-in and AI rinse jobs, with Pactlab sign-in only.
        ...(tokens && deps.emailLogin
          ? [
              RinseModule.register({
                gateway: deps.documents?.gateway ?? new NotConfiguredClaudeGateway(),
                tokens,
                emailSender: deps.emailLogin.emailSender ?? null,
                hashSecret: deps.emailLogin.tokenSecret,
                siteOrigin: deps.rinse?.siteOrigin ?? 'https://pactlab.ai',
                ...(deps.rinse?.limits ? { limits: deps.rinse.limits } : {}),
              }),
            ]
          : []),
        invitations,
        RegulatoryModule,
        financingModule,
        SaleModule.register(
          invitations,
          {
            objectStore: deps.documents?.objectStore ?? new UnavailableObjectStore(),
            scanner: deps.documents?.malwareScanner ?? new UnavailableMalwareScanner(),
          },
          {
            emailSender: deps.emailLogin?.emailSender ?? new UnavailableEmailSender(),
            appOrigin: deps.signup?.loginUrl ? new URL(deps.signup.loginUrl).origin : 'http://localhost:3000',
            // Without the token secret (some tests), a per-process key: rate limits then hold within one process.
            hashSecret: deps.emailLogin?.tokenSecret ?? randomBytes(32).toString('hex'),
            // Property data for teaser pages (batch 2); the fixture unless an environment says otherwise.
            property: deps.property === undefined ? new FixturePropertyProvider() : deps.property,
          },
        ),
        DealDeletionModule.register({
          documents: deps.documents?.objectStore ?? new UnavailableObjectStore(),
          uploads: deps.uploads?.objectStore ?? new UnavailableUploadStore(),
        }),
        ...(tokens && deps.emailLogin && deps.signup
          ? [
              SignupModule.register({
                emailSender: deps.emailLogin.emailSender ?? new UnavailableEmailSender(),
                hashSecret: deps.emailLogin.tokenSecret,
                requiresApproval: deps.signup.requiresApproval ?? true,
                operatorEmail: deps.signup.operatorEmail ?? null,
                loginUrl: deps.signup.loginUrl,
                tokens,
              }),
            ]
          : []),
        agentProposalsModule,
        ...(oauthModule ? [oauthModule, McpModule.register({ oauth: oauthModule, valuation: valuationModule, foresight: foresightModule, documents: documentsModule, agentProposals: agentProposalsModule })] : []),
      ],
      controllers: [HealthController],
      providers: [
        { provide: APP_GUARD, useClass: AuthGuard },
        // After AuthGuard (guards run in this order): a pact past its live period takes no writes (T-087b).
        LivePeriod,
        { provide: APP_GUARD, useClass: LivePeriodGuard },
        { provide: ReleaseInfo, useValue: deps.release ?? new ReleaseInfo(null) },
      ],
    };
  }
}
