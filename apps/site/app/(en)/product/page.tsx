import type { Metadata } from 'next';
import { productMetadata, ProductPage } from '../../../views/product';

export const metadata: Metadata = productMetadata('en');

export default function Page() {
  return <ProductPage locale="en" />;
}
