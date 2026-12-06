import type { Metadata } from 'next';
import { pricingMetadata, PricingPage } from '../../../views/pricing';

export const metadata: Metadata = pricingMetadata('en');

export default function Page() {
  return <PricingPage locale="en" />;
}
