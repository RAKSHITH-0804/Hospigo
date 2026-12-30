'use client';

import { ChevronDown } from 'lucide-react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const ITEM_SELECTOR = [
  '[role="menuitem"]:not([disabled])',
  '[role="menuitemradio"]:not([disabled])',
  '[role="menuitemcheckbox"]:not([disabled])',
].join(',');

/** What a trigger button must spread onto itself so the menu can open, close and be announced. */
export type MenuTriggerProps = {
  ref: Ref<HTMLButtonElement>;
  'aria-haspopup': 'menu';
  'aria-expanded': boolean;
  'aria-controls': string | undefined;
  onClick: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
};

/**
 * The ONE menu of the app (the user menu, the branch switcher and the action menus are built on it).
 * It opens from the trigger (click, or the Down arrow), and while open: the Up and Down arrows, Home
 * and End move between the items (disabled ones are skipped), Escape closes it and returns focus to
 * the trigger, and a click outside closes it. Items are real buttons or links with role menuitem,
 * menuitemradio or menuitemcheckbox. `itemsKey` changes when the items change (for example a list that
 * finishes loading), so the first item can take focus once it exists.
 */
export function Menu({
  trigger,
  label,
  children,
  className,
  panelClassName,
  focusFirst = true,
  itemsKey,
  onOpenChange,
}: {
  trigger: (props: MenuTriggerProps, state: { open: boolean }) => ReactNode;
  label: string;
  children: ReactNode | ((api: { close: () => void }) => ReactNode);
  className?: string;
  panelClassName?: string;
  /** Move focus to the first item when the menu opens (default). */
  focusFirst?: boolean;
  itemsKey?: string;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpenState] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const popupId = useId();

  function setOpen(next: boolean) {
    setOpenState(next);
    onOpenChangeRef.current?.(next);
  }

  const items = () =>
    Array.from(panelRef.current?.querySelectorAll<HTMLElement>(ITEM_SELECTOR) ?? []);

  function focusAt(index: number) {
    const list = items();
    if (list.length === 0) {
      return;
    }
    list[(index + list.length) % list.length]?.focus();
  }

  useEffect(() => {
    if (!open || !focusFirst) {
      return;
    }
    if (panelRef.current && !panelRef.current.contains(document.activeElement)) {
      items()[0]?.focus();
    }
  }, [open, focusFirst, itemsKey]);

  useEffect(() => {
    if (!open) {
      return;
    }
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (typeof event.key !== 'string') return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (
        !panelRef.current?.contains(document.activeElement) &&
        event.target !== triggerRef.current
      ) {
        return;
      }
      const list = items();
      if (list.length === 0) {
        return;
      }
      const at = list.indexOf(document.activeElement as HTMLElement);
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        focusAt(at + 1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        focusAt(at <= 0 ? -1 : at - 1);
      } else if (event.key === 'Home') {
        event.preventDefault();
        focusAt(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        focusAt(-1);
      }
    }
    function onPointerDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [open]);

  const close = () => setOpen(false);

  return (
    <div ref={rootRef} className={className}>
      {trigger(
        {
          ref: triggerRef,
          'aria-haspopup': 'menu',
          'aria-expanded': open,
          'aria-controls': open ? popupId : undefined,
          onClick: () => setOpen(!open),
          onKeyDown: (event) => {
            if (typeof event.key !== 'string') return;
            if (event.key === 'ArrowDown' && !open) {
              event.preventDefault();
              setOpen(true);
            }
          },
        },
        { open },
      )}
      {open ? (
        <div id={popupId} ref={panelRef} role="menu" aria-label={label} className={panelClassName}>
          {typeof children === 'function' ? children({ close }) : children}
        </div>
      ) : null}
    </div>
  );
}

export type MenuAction = {
  id: string;
  label: string;
  /** A small drawing before the words. */
  icon?: ReactNode;
  /** A link (for example a download). */
  href?: string;
  /** Or something to do when chosen. */
  onSelect?: () => void;
};

/**
 * A button that opens a short list of actions (like the Print menu of a word processor). It closes
 * after a choice. Built on Menu, so the keyboard rules are the same everywhere.
 */
export function ActionMenu({
  label,
  actions,
  icon,
  disabled,
  variant,
}: {
  label: string;
  actions: readonly MenuAction[];
  icon?: ReactNode;
  disabled?: boolean;
  variant?: 'outline';
}) {
  return (
    <Menu
      label={label}
      className="action-menu"
      panelClassName="action-menu-popup"
      focusFirst={false}
      trigger={(props) => (
        <Button type="button" variant={variant} disabled={disabled} {...props}>
          {icon}
          {label}
          <ChevronDown aria-hidden="true" />
        </Button>
      )}
    >
      {({ close }) =>
        actions.map((action) => {
          const choose = () => {
            close();
            action.onSelect?.();
          };
          return action.href ? (
            <a
              key={action.id}
              role="menuitem"
              href={action.href}
              className="action-menu-item"
              onClick={choose}
            >
              {action.icon}
              {action.label}
            </a>
          ) : (
            <button
              key={action.id}
              type="button"
              role="menuitem"
              className={cn('action-menu-item')}
              onClick={choose}
            >
              {action.icon}
              {action.label}
            </button>
          );
        })
      }
    </Menu>
  );
}
