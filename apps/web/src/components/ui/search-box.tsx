import { Search } from 'lucide-react';
import { useId, type InputHTMLAttributes } from 'react';
import { staffCopy } from '@/config/staff-copy';
import { cn } from '@/lib/utils';

/** A search input with an icon. The label is for screen readers (the placeholder is only a hint). */
export function SearchBox({
  label = staffCopy.kit.searchLabel,
  className,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label?: string }) {
  const id = useId();
  return (
    <div className={cn('kit-search', className)}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Search aria-hidden="true" className="kit-search-icon size-4" />
      <input id={id} type="search" className="kit-search-input" {...props} />
    </div>
  );
}
