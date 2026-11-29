import type { Localized } from '@pactlab/ui';
import type { Messages } from '../en';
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

/** German (T-172 pilot): machine-made, awaiting a native speaker's review (docs/runbooks/app-translations.md). */
export const de: Localized<Messages> = { admin, appHome, appSettings, appShell, audit, comparables, dealsHub, designSystem, developers, notificationsInbox, pactWizard, reports, featureRequests, common, pact, home, findings, settings, profile, shell, notices, consolePricing, reseller };
