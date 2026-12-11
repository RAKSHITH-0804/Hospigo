import Link from 'next/link';
import { PublicFrame } from '@/components/shell/public-frame';
import { buttonVariants } from '@/components/ui/button';
import { staffCopy } from '@/config/staff-copy';

/** The page for an address that does not exist: the same frame as the sign-in pages, with one way out. */
export default function NotFound() {
  const copy = staffCopy.notFound;
  return (
    <PublicFrame>
      <div className="section-stack">
        <p className="page-eyebrow">{copy.code}</p>
        <h1 className="type-title">{copy.title}</h1>
        <p className="type-label text-muted-foreground">{copy.description}</p>
        <div>
          <Link href="/" className={buttonVariants({ variant: 'default' })}>
            {copy.action}
          </Link>
        </div>
      </div>
    </PublicFrame>
  );
}
