import { loadConfig, messagingEnvSchema } from '@pactlab/config';
import { BotFrameworkTeamsBot, FixtureLine, FixtureSlackApp, LineApi, type LineChannel, FixtureTeamsBot, FixtureTelegramBot, FixtureWebPush, FixtureWhatsAppSender, SlackWebApi, TelegramBotApi, VapidWebPush, WhatsAppCloudApi, type SlackApp, type TeamsBot, type TelegramBot, type WebPushSender, type WhatsAppSender } from '@pactlab/connectors';
import { channelMessage } from '@pactlab/domain';
import { z } from 'zod';
import { LINE_FREE_MONTHLY_MESSAGES } from './line-allowance';

/**
 * Message-channel and web-push adapters (T-180, T-181, T-146). The variables are validated by
 * `messagingEnvSchema` in @pactlab/config: every channel is off by default, and a partly set group
 * fails at startup, so a half-configured bot never runs. Values are secrets: never logged.
 */

export interface ChannelAdapters {
  readonly telegram: TelegramBot | null;
  readonly whatsapp: WhatsAppSender | null;
  readonly slack: SlackApp | null;
  readonly teams: TeamsBot | null;
  /** Web push on a person's devices (T-146): VAPID, no third-party service. */
  readonly push: WebPushSender | null;
  /** LINE (T-182): the Pactlab Official Account; off unless configured. */
  readonly line: LineChannel | null;
  /** The most LINE messages Pactlab sends a month: the free allowance unless a paid plan is approved. */
  readonly lineMonthlyCap: number;
}

const lineSecret = z.preprocess((value) => (typeof value === 'string' && (value.trim() === '' || value === 'unset') ? undefined : value), z.string().min(1).optional());

/**
 * LINE (T-182): read here until it moves into `messagingEnvSchema` with the other channels (packages/config
 * is outside T-182's paths). All five or none; the cap above the free allowance only with an approved plan.
 */
const lineEnvSchema = z
  .object({
    LINE_CHANNEL_ACCESS_TOKEN: lineSecret,
    LINE_CHANNEL_SECRET: lineSecret,
    LINE_LOGIN_CHANNEL_ID: lineSecret,
    LINE_LOGIN_CHANNEL_SECRET: lineSecret,
    LINE_BASIC_ID: lineSecret,
    LINE_MONTHLY_MESSAGE_CAP: z.preprocess((value) => (value === undefined || value === '' ? undefined : Number(value)), z.number().int().min(0).max(1_000_000).default(LINE_FREE_MONTHLY_MESSAGES)),
  })
  .superRefine((value, context) => {
    const keys = ['LINE_CHANNEL_ACCESS_TOKEN', 'LINE_CHANNEL_SECRET', 'LINE_LOGIN_CHANNEL_ID', 'LINE_LOGIN_CHANNEL_SECRET', 'LINE_BASIC_ID'] as const;
    const set = keys.filter((key) => value[key] !== undefined);
    if (set.length > 0 && set.length < keys.length) for (const key of keys.filter((k) => value[k] === undefined)) context.addIssue({ code: 'custom', path: [key], message: 'set every LINE_* value or none' });
  });

export function lineAdapter(env: NodeJS.ProcessEnv): { line: LineChannel | null; lineMonthlyCap: number } {
  const parsed = lineEnvSchema.safeParse(env);
  if (!parsed.success) throw new Error(`LINE configuration: ${parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`);
  const value = parsed.data;
  const line =
    value.LINE_CHANNEL_ACCESS_TOKEN && value.LINE_CHANNEL_SECRET && value.LINE_LOGIN_CHANNEL_ID && value.LINE_LOGIN_CHANNEL_SECRET && value.LINE_BASIC_ID
      ? new LineApi({ channelAccessToken: value.LINE_CHANNEL_ACCESS_TOKEN, channelSecret: value.LINE_CHANNEL_SECRET, loginChannelId: value.LINE_LOGIN_CHANNEL_ID, loginChannelSecret: value.LINE_LOGIN_CHANNEL_SECRET, basicId: value.LINE_BASIC_ID })
      : null;
  return { line, lineMonthlyCap: value.LINE_MONTHLY_MESSAGE_CAP };
}

/** The fixture WhatsApp renders the shared words, so what a test reads is what a person would read. */
export function fixtureWhatsApp(): FixtureWhatsAppSender {
  return new FixtureWhatsAppSender(undefined, undefined, (template, link) => channelMessage(template, { link }));
}

export function channelAdapters(env: NodeJS.ProcessEnv, appEnv: string): ChannelAdapters {
  const value = loadConfig(messagingEnvSchema, { ...env, APP_ENV: appEnv });
  if (value.CONTACT_CHANNELS === 'fixture') {
    return { telegram: new FixtureTelegramBot(), whatsapp: fixtureWhatsApp(), slack: new FixtureSlackApp(), teams: new FixtureTeamsBot(), push: new FixtureWebPush(), line: new FixtureLine(), lineMonthlyCap: LINE_FREE_MONTHLY_MESSAGES };
  }
  const telegram =
    value.TELEGRAM_BOT_TOKEN && value.TELEGRAM_BOT_USERNAME && value.TELEGRAM_WEBHOOK_SECRET
      ? new TelegramBotApi({ token: value.TELEGRAM_BOT_TOKEN, username: value.TELEGRAM_BOT_USERNAME, webhookSecret: value.TELEGRAM_WEBHOOK_SECRET })
      : null;
  let whatsapp: WhatsAppSender | null = null;
  if (value.WHATSAPP_ENABLED === 'true') {
    if (!value.WHATSAPP_ACCESS_TOKEN || !value.WHATSAPP_PHONE_NUMBER_ID || !value.WHATSAPP_APP_SECRET || !value.WHATSAPP_VERIFY_TOKEN) throw new Error('unreachable: messagingEnvSchema requires them');
    whatsapp = new WhatsAppCloudApi({
      accessToken: value.WHATSAPP_ACCESS_TOKEN,
      phoneNumberId: value.WHATSAPP_PHONE_NUMBER_ID,
      appSecret: value.WHATSAPP_APP_SECRET,
      verifyToken: value.WHATSAPP_VERIFY_TOKEN,
      apiVersion: value.WHATSAPP_API_VERSION,
    });
  }
  const slack =
    value.SLACK_CLIENT_ID && value.SLACK_CLIENT_SECRET && value.SLACK_SIGNING_SECRET
      ? new SlackWebApi({ clientId: value.SLACK_CLIENT_ID, clientSecret: value.SLACK_CLIENT_SECRET, signingSecret: value.SLACK_SIGNING_SECRET })
      : null;
  const teams =
    value.TEAMS_BOT_APP_ID && value.TEAMS_BOT_APP_PASSWORD
      ? new BotFrameworkTeamsBot({ appId: value.TEAMS_BOT_APP_ID, appPassword: value.TEAMS_BOT_APP_PASSWORD, ...(value.TEAMS_BOT_TOKEN_TENANT ? { tokenTenant: value.TEAMS_BOT_TOKEN_TENANT } : {}) })
      : null;
  const push =
    value.VAPID_PUBLIC_KEY && value.VAPID_PRIVATE_KEY && value.VAPID_SUBJECT
      ? new VapidWebPush({ publicKey: value.VAPID_PUBLIC_KEY, privateKey: value.VAPID_PRIVATE_KEY, subject: value.VAPID_SUBJECT })
      : null;
  return { telegram, whatsapp, slack, teams, push, ...lineAdapter(env) };
}
