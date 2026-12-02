import { SECURITY } from './content';
import { absolute } from './seo';

/** The security facts as plain text, as the copy button writes them: absolute links, so they still work in a questionnaire. */
export const securityFactsText = () =>
  SECURITY.facts.map((fact) => `${fact.label}: ${fact.value}${'link' in fact ? ` ${fact.link.label}: ${absolute(fact.link.href)}` : ''}`).join('\n');
