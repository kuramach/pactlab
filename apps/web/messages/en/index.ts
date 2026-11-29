import { admin } from './admin';
import { appHome } from './appHome';
import { appSettings } from './appSettings';
import { appShell } from './appShell';
import { audit } from './audit';
import { comparables } from './comparables';
import { dealsHub } from './dealsHub';
import { designSystem } from './designSystem';
import { developers } from './developers';
import { notificationsInbox } from './notificationsInbox';
import { pactWizard } from './pactWizard';
import { reports } from './reports';
import { valuation } from './valuation';
import { sources } from './sources';
import { finances } from './finances';
import { qoe } from './qoe';
import { claims } from './claims';
import { criticals } from './criticals';
import { screening } from './screening';
import { regulatory } from './regulatory';
import { foresight } from './foresight';
import { engineering } from './engineering';
import { documents } from './documents';
import { spv } from './spv';
import { energy } from './energy';
import { healthcare } from './healthcare';
import { catalog } from './catalog';
import { ecommerce } from './ecommerce';
import { telecom } from './telecom';
import { syndication } from './syndication';
import { pharma } from './pharma';
import { common } from './common';
import { consolePricing } from './consolePricing';
import { featureRequests } from './featureRequests';
import { findings } from './findings';
import { home } from './home';
import { notices } from './notices';
import { pact } from './pact';
import { profile } from './profile';
import { reseller } from './reseller';
import { settings } from './settings';
import { shell } from './shell';

/**
 * The English source catalog (T-172). Every user-facing string the app has moved out of its screens lives here;
 * the no-literal check (`lib/i18n/no-literals.test.ts`) keeps new strings from being written inline. A translation
 * is a `Localized<Messages>` overlay, so a renamed or missing key fails typecheck.
 */
export const en = { admin, appHome, appSettings, appShell, audit, comparables, dealsHub, designSystem, developers, notificationsInbox, pactWizard, reports, valuation, sources, finances, qoe, documents, engineering, spv, energy, healthcare, catalog, ecommerce, telecom, syndication, pharma, foresight, regulatory, screening, criticals, claims, featureRequests, common, pact, home, findings, settings, profile, shell, notices, consolePricing, reseller };
export type Messages = typeof en;
