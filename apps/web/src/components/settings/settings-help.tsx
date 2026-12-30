'use client';

import { createContext, useContext, useState } from 'react';
import { Button } from '@/components/ui/button';
import { PageIcon } from '@/components/ui/page-icon';
import { WorkspaceEyebrow } from '@/components/ui/workspace-eyebrow';
import { staffCopy } from '@/config/staff-copy';

const copy = staffCopy.settings.help;

/** The id of a help that the page around already tells in its own block: that block is not repeated. */
export const HelpToldContext = createContext<string | undefined>(undefined);

/**
 * The "About this page" block of a settings page: what the page is, how to set it, an example and
 * what is good to know, in plain words. It is CLOSED when the page opens (only people with a doubt
 * need it); "Show help" opens it and "Hide" closes it. Nothing is stored.
 */
export type HelpPage = {
  what: string;
  steps: readonly string[];
  example: string;
  good: readonly string[];
};

/** `page` lets a module bring its own help text (from its own copy file); the labels stay shared. */
export function SettingsHelp({
  pageId,
  page: own,
  heading,
  description,
}: {
  pageId: string;
  page?: HelpPage;
  /** The page title (the one h1 of a Settings page) with the help button beside it. */
  heading?: string;
  /** With a heading: the muted line under the title. */
  description?: string;
}) {
  const page = own ?? copy.pages[pageId];
  const [open, setOpen] = useState(false);
  const told = useContext(HelpToldContext);

  const toggle = page ? (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="settings-help-toggle"
      aria-expanded={open}
      onClick={() => setOpen((v) => !v)}
    >
      <span aria-hidden="true">ⓘ</span>{' '}
      <span className="settings-help-label">{open ? copy.hide : copy.show}</span>
    </Button>
  ) : null;

  if (heading) {
    return (
      <>
        <header className="page-header settings-page-head">
          <PageIcon />
          <div className="page-header-main">
            <WorkspaceEyebrow title={heading} />
            <h1 className="type-title text-foreground">{heading}</h1>
            {description ? (
              <p className="page-header-text text-muted-foreground">{description}</p>
            ) : null}
          </div>
          <div className="page-header-actions" data-settings-actions="">
            {toggle}
          </div>
        </header>
        {page && open ? <HelpBody page={page} /> : null}
      </>
    );
  }

  if (!page || told === pageId) {
    return null;
  }

  if (!open) {
    return <div className="settings-help-closed">{toggle}</div>;
  }

  return <HelpBody page={page} onHide={() => setOpen(false)} />;
}

function HelpBody({ page, onHide }: { page: HelpPage; onHide?: () => void }) {
  return (
    <section className="settings-help" aria-label={copy.aboutTitle}>
      <div className="settings-help-head">
        <h2 className="type-label-strong">
          <span aria-hidden="true">ⓘ</span> {copy.aboutTitle}
        </h2>
        {onHide ? (
          <Button type="button" variant="outline" size="sm" onClick={onHide}>
            {copy.hide}
          </Button>
        ) : null}
      </div>
      <p className="type-label">
        <strong>{copy.what}:</strong> {page.what}
      </p>
      <div>
        <p className="type-label-strong">{copy.how}</p>
        <ol className="settings-help-list settings-help-steps">
          {page.steps.map((step) => (
            <li key={step} className="type-label">
              {step}
            </li>
          ))}
        </ol>
      </div>
      <p className="type-label">
        <strong>{copy.example}:</strong> {page.example}
      </p>
      <div>
        <p className="type-label-strong">{copy.good}</p>
        <ul className="settings-help-list settings-help-points">
          {page.good.map((item) => (
            <li key={item} className="type-label">
              {item}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
