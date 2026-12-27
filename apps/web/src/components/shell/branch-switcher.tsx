'use client';

import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Menu } from '@/components/ui/menu';
import { SkeletonBlock } from '@/components/states/skeletons';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import {
  branchErrorMessageFor,
  fetchSwitchableBranches,
  switchBranchOnce,
  type SwitchableBranch,
} from '@/lib/auth/client-session';
import { reloadPage } from '@/lib/auth/navigate';
import { cn } from '@/lib/utils';

type ListState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; branches: SwitchableBranch[] }
  | { status: 'error'; message: string };

/**
 * Top-bar branch control for hospital-wide users only (the shell renders the read-only
 * BranchChip for everyone else). The list and the switch go through Next route handlers;
 * no token is ever visible here. After a successful switch the page reloads so every
 * server-fetched screen, the sidebar and the permissions are rebuilt for the new branch.
 */
export function BranchSwitcher({
  activeBranchName,
  hospitalName,
  card,
}: {
  activeBranchName: string;
  /** With it, the button shows the hospital over the branch, and the list is headed by both. */
  hospitalName?: string;
  /** The same list opened from the hospital card at the foot of the sidebar. */
  card?: { collapsed: boolean; content: ReactNode };
}) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<ListState>({ status: 'idle' });
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = switchingId !== null;

  useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    setList({ status: 'loading' });
    setError(null);
    void fetchSwitchableBranches().then((result) => {
      if (cancelled) {
        return;
      }
      setList(
        result.ok
          ? { status: 'ready', branches: result.branches }
          : { status: 'error', message: branchErrorMessageFor(result.code) },
      );
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  async function choose(branch: SwitchableBranch) {
    if (busy || branch.isCurrent) {
      return;
    }
    setError(null);
    setSwitchingId(branch.id);
    const result = await switchBranchOnce(branch.id);
    if (result.ok) {
      // Stay in the "switching" state: the reload replaces this screen.
      reloadPage();
      return;
    }
    setSwitchingId(null);
    setError(branchErrorMessageFor(result.code));
  }

  return (
    <Menu
      label={staffCopy.shell.branchSwitcherListAria}
      className={card ? 'shell-workspace-switcher' : 'shell-branch-switcher'}
      panelClassName={cn('shell-branch-switcher-panel', card && 'shell-branch-switcher-panel-up')}
      itemsKey={list.status}
      onOpenChange={setOpen}
      trigger={(props) =>
        card ? (
          <button
            type="button"
            className={cn(
              'shell-workspace',
              'shell-workspace-button',
              card.collapsed && 'is-collapsed',
            )}
            aria-label={fill(staffCopy.shell.changeBranchCard, {
              hospital: hospitalName ?? '',
              branch: activeBranchName,
            })}
            aria-busy={busy}
            {...props}
          >
            {card.content}
            {card.collapsed ? null : (
              <ChevronDown aria-hidden="true" className="shell-workspace-chevron" />
            )}
          </button>
        ) : (
          <button
            type="button"
            className="shell-branch-switcher-trigger"
            aria-label={staffCopy.shell.branchSwitcherAria}
            aria-busy={busy}
            title={activeBranchName}
            {...props}
          >
            <span className="shell-context-text">
              {hospitalName ? (
                <span className="shell-context-hospital" title={hospitalName}>
                  {hospitalName}
                </span>
              ) : null}
              <span className="shell-branch-chip-text" title={activeBranchName}>
                {activeBranchName}
              </span>
            </span>
            <ChevronDown aria-hidden="true" className="shell-branch-chip-icon" />
          </button>
        )
      }
    >
      {hospitalName ? (
        <>
          <div className="shell-menu-head">
            <span className="shell-menu-head-title">{hospitalName}</span>
            <span className="shell-menu-head-line">{activeBranchName}</span>
          </div>
          <p className="shell-menu-label">{staffCopy.shell.assignedBranches}</p>
        </>
      ) : null}
      {list.status === 'loading' || list.status === 'idle' ? (
        <div
          role="status"
          aria-busy="true"
          aria-label={staffCopy.shell.branchSwitcherLoading}
          className="shell-branch-switcher-skeleton"
        >
          <SkeletonBlock className="skeleton-control" />
          <SkeletonBlock className="skeleton-control" />
        </div>
      ) : null}
      {list.status === 'error' ? (
        <p role="alert" className="shell-branch-switcher-message">
          {list.message}
        </p>
      ) : null}
      {list.status === 'ready' && list.branches.length === 0 ? (
        <p className="shell-branch-switcher-message">{staffCopy.shell.branchSwitcherEmpty}</p>
      ) : null}
      {list.status === 'ready'
        ? list.branches.map((branch) => (
            <button
              key={branch.id}
              type="button"
              role="menuitemradio"
              aria-checked={branch.isCurrent}
              data-menu-item
              className={cn(
                'shell-branch-switcher-item',
                branch.isCurrent && 'is-current',
                switchingId === branch.id && 'is-switching',
              )}
              disabled={busy || branch.isCurrent}
              title={branch.isCurrent ? staffCopy.shell.branchSwitcherCurrent : branch.name}
              onClick={() => void choose(branch)}
            >
              <span className="shell-branch-switcher-item-name">{branch.name}</span>
              {branch.isCurrent ? (
                <Check aria-hidden="true" className="shell-branch-chip-icon" />
              ) : null}
            </button>
          ))
        : null}
      {busy ? (
        <p role="status" className="shell-branch-switcher-message">
          {staffCopy.shell.branchSwitcherSwitching}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="shell-branch-switcher-message is-error">
          {error}
        </p>
      ) : null}
    </Menu>
  );
}
