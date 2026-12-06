/**
 * Pack lenses (T-218): the words around a lens. A lens's own help (what it checks, when it applies, an example, the
 * evidence it asks for, what changes when it is on) is written once in the lens registry
 * (`packages/domain/src/packs/lenses.ts`) and rendered as it is wherever the selection can change.
 */
export const lenses = {
  help: { appliesWhen: 'Applies when', example: 'For example', evidenceAsked: 'Asks for', whenOn: 'When it is on', version: 'Version {version}' },
  on: 'On',
  off: 'Off',
  sources: {
    PLATFORM_DEFAULT: 'Pactlab’s default',
    ORG_DEFAULT: 'Your organization’s default',
    PACT_CREATION: 'Chosen when the pact was started',
    PACT_OVERRIDE: 'Overridden on this pact',
  },
  pact: {
    title: 'Lenses',
    description: 'Optional analyses for deal shapes this pact may have. A lens that is off checks nothing and asks for nothing; your organization’s standards set the defaults.',
    defaultIs: 'Default: {state}',
    setBy: '{name} on {date}',
    reason: 'Reason: {reason}',
    reasonLabel: 'Why are you changing it? (recorded with your name)',
    switchOn: 'Switch on for this pact',
    switchOff: 'Switch off for this pact',
    readOnly: 'Only people who can edit the pact change a lens.',
    someone: 'Someone',
  },
  org: {
    title: 'Pack lenses',
    description: 'Which lenses are on by default for your organization’s new pacts of each kind of company. A pact can still change one, with a reason.',
    adminOnly: 'Only an organization owner or admin changes these defaults.',
    turnOn: 'On by default',
    turnOff: 'Off by default',
    empty: 'No kind of company has lenses to choose yet.',
  },
  wizard: {
    intro: 'Each lens is an optional set of checks for one deal shape. Your organization’s defaults are selected; you can change any of them later on the pact’s Sources page.',
    keepDefaults: 'Not sure — keep the defaults',
    defaultIs: 'Default: {state}',
    review: 'Lenses',
    reviewNone: 'No lenses on: the pack’s core checks only.',
  },
  run: {
    title: 'Lenses this run ran under',
    none: 'No lenses: the pack’s core checks only.',
    before: 'Run before lenses were recorded.',
  },
  ic: {
    title: 'Active lenses',
    description: 'The optional analyses this pact runs, and why any differs from your organization’s standard.',
    none: 'None on: the pack’s core checks only.',
  },
};
