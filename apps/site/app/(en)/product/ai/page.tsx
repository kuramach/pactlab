import type { Metadata } from 'next';
import { aiRoutingMetadata, AiRoutingPage } from '../../../../views/ai-routing';

export const metadata: Metadata = aiRoutingMetadata('en');

export default function Page() {
  return <AiRoutingPage locale="en" />;
}
