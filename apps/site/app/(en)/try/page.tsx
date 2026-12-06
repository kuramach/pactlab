import type { Metadata } from 'next';
import { tryMetadata, TryPage } from '../../../views/try';

export const metadata: Metadata = tryMetadata('en');

export default function Page() {
  return <TryPage locale="en" />;
}
