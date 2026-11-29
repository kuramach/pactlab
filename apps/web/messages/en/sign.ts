/** Embedded signing screens (T-172i): the signing session and its return. */
export const sign = {
  reasons: {
    conflict: 'This envelope is no longer open for signing, or it isn’t your turn yet (the buyer signs first).',
    forbidden: 'Only the signatory named for your side signs this envelope.',
    unavailable: 'The signing service isn’t reachable just now. Nothing was lost: try again in a few minutes.',
  },
  notFound: { title: 'Not found', description: 'Open signing from the pact.' },
  failed: {
    title: 'Signing could not open',
    fallback: 'Something went wrong opening the signing session. Nothing was signed; go back and try again.',
    loi: 'Letter of intent',
    closing: 'Closing',
  },
  intro: 'Sign below. When you finish, you come back to the pact; the signed document and its certificate are stored there.',
  leave: 'Leave without signing',
  frameTitle: 'Signing session',
  returning: 'Returning to the pact…',
  continue: 'Continue',
};
