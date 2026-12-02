import { notFound } from 'next/navigation';
import './gallery.css';

/**
 * The UI kit gallery: every shared component in each state. Development only. This file is a page only outside
 * production builds (see pageExtensions in next.config.ts), so a production build has no such
 * route and bundles none of the gallery code. The guard below is a second line of defence. It is not linked from any menu.
 */
export const metadata = { robots: { index: false, follow: false } };

export default async function KitGalleryPage() {
  if (process.env.NODE_ENV === 'production') {
    notFound();
  }
  const { KitGallery } = await import('@/components/dev/kit-gallery');
  return <KitGallery />;
}
