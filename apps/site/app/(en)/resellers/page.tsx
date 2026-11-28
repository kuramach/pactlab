import type { Metadata } from 'next';
import { resellersMetadata, ResellersPage } from '../../../views/resellers';

export const metadata: Metadata = resellersMetadata('en');

export default function Page() {
  return <ResellersPage locale="en" />;
}
