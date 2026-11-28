import type { OutboundEmail } from '../email-login/email-sender';

/**
 * What a requester is told when their feature request changes (T-176). Plain and honest: "approved" means a
 * task exists, never a date; a decline carries the team's reason when there is one; a question can be
 * answered by replying to the team's address (site visitors) or in the app (signed-in people).
 */
export const featureRequestEmails = {
  infoRequested(to: string, title: string, question: string, replyAddress: string | null, appUrl: string | null): OutboundEmail {
    const how = appUrl ? `Answer it in Pactlab: ${appUrl}` : replyAddress ? `Reply to ${replyAddress} with your answer.` : 'Reply to this message with your answer.';
    return {
      to,
      subject: `A question about your Pactlab request: ${title.slice(0, 80)}`,
      text: [`The Pactlab team has a question about your request "${title}":`, '', question, '', how, 'Your answer reopens the request.'].join('\n'),
      content: { heading: 'A question about your request', paragraphs: [`About "${title}":`, question, 'Your answer reopens the request.'], ...(appUrl ? { action: { label: 'Answer in Pactlab', url: appUrl } } : {}) },
    };
  },

  declined(to: string, title: string, reason: string | null): OutboundEmail {
    const line = reason ? `Their reason: ${reason}` : 'They did not add a reason.';
    return {
      to,
      subject: `Your Pactlab request: not planned`,
      text: [`The Pactlab team looked at your request "${title}" and decided not to build it.`, line, 'Thank you for telling us.'].join('\n'),
      content: { heading: 'Your request was declined', paragraphs: [`The team looked at "${title}" and decided not to build it.`, line, 'Thank you for telling us.'] },
    };
  },

  approved(to: string, title: string): OutboundEmail {
    return {
      to,
      subject: `Your Pactlab request was approved`,
      text: [`The Pactlab team approved your request "${title}": a task now exists for it.`, 'That is not a date. We will tell you when it ships.'].join('\n'),
      content: { heading: 'Your request was approved', paragraphs: [`A task now exists for "${title}".`, 'That is not a date. We will tell you when it ships.'] },
    };
  },

  shipped(to: string, title: string, whatsNewUrl: string | null): OutboundEmail {
    return {
      to,
      subject: `Shipped: ${title.slice(0, 80)}`,
      text: [`What you asked for, "${title}", is built and available.`, whatsNewUrl ? `What's new: ${whatsNewUrl}` : ''].filter(Boolean).join('\n'),
      content: { heading: 'It shipped', paragraphs: [`"${title}" is built and available.`], ...(whatsNewUrl ? { action: { label: "See what's new", url: whatsNewUrl } } : {}) },
    };
  },

  /** To the team when a new proposal arrives, so the queue is never silent. */
  teamNotice(to: string, reference: string, title: string, surface: string): OutboundEmail {
    return {
      to,
      subject: `New feature request ${reference}: ${title.slice(0, 80)}`,
      text: [`${reference} (${surface === 'SITE' ? 'pactlab.ai' : 'the app'}): ${title}`, 'Triage it in the operator console.'].join('\n'),
    };
  },
};
