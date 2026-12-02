import type { Metadata } from 'next';
import { securityMetadata, SecurityPage } from '../../../views/security';

export const metadata: Metadata = securityMetadata('en');

export default function Page() {
  return <SecurityPage locale="en" />;
}
