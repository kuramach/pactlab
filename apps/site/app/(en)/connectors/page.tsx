import type { Metadata } from 'next';
import { connectorsMetadata, ConnectorsPage } from '../../../views/connectors';

export const metadata: Metadata = connectorsMetadata('en');

export default function Page() {
  return <ConnectorsPage locale="en" />;
}
