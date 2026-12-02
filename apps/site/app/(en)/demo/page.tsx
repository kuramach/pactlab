import type { Metadata } from 'next';
import { demoMetadata, DemoPage } from '../../../views/demo';

export const metadata: Metadata = demoMetadata('en');

export default function Page() {
  return <DemoPage locale="en" />;
}
