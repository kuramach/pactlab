/** The audit log screen (T-172d). The action names themselves stay as recorded. */
export const audit = {
  home: 'Home',
  title: 'Audit log',
  description: 'Every sensitive read, change, approval and denial in your organization, in a hash-chained trail. Times are shown in your time zone.',
  adminsOnly: 'Administrators only',
  adminsOnlyDescription: 'Ask an organization owner or administrator for access to the audit log.',
  backHome: 'Back to Home',
  emptyTitle: 'Nothing recorded yet',
  emptyDescription: 'Events appear here as your team works.',
  columns: { when: 'When', who: 'Who', what: 'What', deal: 'Pact', outcome: 'Outcome' },
  system: 'System',
  organization: 'Organization',
  outcomes: { SUCCEEDED: 'succeeded', ALLOWED: 'allowed', DENIED: 'denied', FAILED: 'failed' },
  newest: 'Newest',
  older: 'Older',
};
