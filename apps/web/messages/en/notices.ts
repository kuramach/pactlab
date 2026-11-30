/** Notices around the app (T-172c): the shared-demo banner, the email and brand asks, What's new, and the billing banners (T-087b). */
export const notices = {
  demo: {
    label: 'Shared demo',
    title: 'Shared demo.',
    body: 'Explore freely: every pact and figure is synthetic, and the demo is reset when the share ends. Sending invitations, e-signature, billing and connecting outside systems are switched off here.',
    blocked: 'That action reaches outside Pactlab, so it is not available in a shared demo.',
  },
  email: {
    label: 'Add your email',
    ask: 'Add your email so Pactlab can tell you when a pact needs you.',
    link: 'Add your email',
  },
  brand: {
    label: 'Brand your Pactlab',
    ask: 'Add your company website and Pactlab suggests your logo, colors and font, for your team and your own sign-in page. You review it first.',
    add: 'Add website',
    skip: 'Not now',
  },
  livePeriod: {
    label: 'Live period ended',
    title: 'This pact’s live period ended on {date}.',
    body: 'It is read-only now: everything can still be read and exported, but nothing can change.',
  },
  newVersion: {
    label: 'A new version of Pactlab',
    ready: 'A new version of Pactlab is ready.',
    updated: 'Pactlab was updated while this page was open, so that action could not run. Refresh, then try it again.',
    refresh: 'Refresh',
    note: 'Nothing reloads by itself: finish what you are typing first.',
  },
  pastDue: {
    label: 'Payment past due',
    title: 'Your Pactlab payment is past due.',
    body: 'Existing pacts stay open, but new pacts can’t start until it is paid.',
    link: 'Update billing',
  },
  featureCards: {
    title: 'What’s new',
    titleUnread: 'What’s new, {count} unread',
    position: 'What’s new · {index} of {total}',
    back: 'Back',
    next: 'Next',
    dismissLabel: 'Dismiss: {title}',
    dismissHint: 'Dismiss. You can find it again behind the What’s new icon.',
    learnMore: 'Learn more',
  },
};
