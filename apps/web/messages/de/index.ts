import type { Localized } from '@pactlab/ui';
import type { Messages } from '../en';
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
export const de: Localized<Messages> = { featureRequests, common, pact, home, findings, settings, profile, shell, notices, consolePricing, reseller };
