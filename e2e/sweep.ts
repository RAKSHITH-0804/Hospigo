import type { Page } from '@playwright/test';

/** One layout problem found on a page by the sweep. */
export type SweepFinding = { rule: string; detail: string };

/**
 * Runs inside the page. Checks the layout rules of the UI sweep (docs/ui-sweep/PROGRESS.md):
 * sideways scroll, one h1, repeated headings, form rows that are not level, buttons or text outside
 * their card, clipped text. It reads the page only; nothing is changed.
 */
export async function layoutFindings(
  page: Page,
  opts: { print?: boolean } = {},
): Promise<SweepFinding[]> {
  return page.evaluate((o) => {
    const out: { rule: string; detail: string }[] = [];
    const add = (rule: string, detail: string) => out.push({ rule, detail: detail.slice(0, 160) });
    const vis = (el: Element): boolean => {
      const r = (el as HTMLElement).getBoundingClientRect();
      const st = getComputedStyle(el);
      if ((el as HTMLElement).closest('.visually-hidden, .sr-only')) return false; // read by screen readers only
      return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
    };
    const label = (el: Element) =>
      `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''} "${(el.textContent || '').trim().slice(0, 40)}"`;

    // 1 sideways scroll
    const de = document.documentElement;
    if (de.scrollWidth - de.clientWidth > 1) {
      add('overflow-x', `page is ${de.scrollWidth - de.clientWidth}px wider than the window`);
    }

    // 2 headings: exactly one h1 (print layouts may have none), no repeats close together
    const h1s = [...document.querySelectorAll('h1')].filter(vis);
    if (!o.print && h1s.length !== 1) add('h1', `${h1s.length} visible h1`);
    const heads = [...document.querySelectorAll('h1,h2,h3')].filter(vis);
    const norm = (s: string | null) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
    for (let i = 0; i < heads.length; i++) {
      for (let j = i + 1; j < Math.min(heads.length, i + 3); j++) {
        if (
          norm(heads[i]!.textContent) &&
          norm(heads[i]!.textContent) === norm(heads[j]!.textContent)
        ) {
          add('repeated-heading', `"${norm(heads[i]!.textContent)}" twice in a row`);
        }
      }
    }
    // a page title repeated by the text just under it (settings intro sentence style)
    const eyebrow = document.querySelector('.page-eyebrow');
    const h1 = h1s[0];
    if (eyebrow && h1 && norm(eyebrow.textContent) === norm(h1.textContent)) {
      add('repeated-heading', 'eyebrow and h1 say the same');
    }

    // 3 form rows: controls of one grid row share top and height
    for (const grid of document.querySelectorAll('.form-grid')) {
      const cells = [...grid.children].filter(vis);
      const rows = new Map<number, HTMLElement[]>();
      for (const c of cells) {
        const ctl = c.querySelector(
          'input:not([type=checkbox]):not([type=radio]):not([type=hidden]),select,textarea',
        );
        if (!ctl || !vis(ctl) || ctl.tagName === 'TEXTAREA') continue;
        const top = Math.round((c as HTMLElement).getBoundingClientRect().top / 4);
        rows.set(top, [...(rows.get(top) || []), ctl as HTMLElement]);
      }
      for (const ctls of rows.values()) {
        if (ctls.length < 2) continue;
        const r0 = ctls[0]!.getBoundingClientRect();
        for (const c of ctls.slice(1)) {
          const r = c.getBoundingClientRect();
          if (Math.abs(r.top - r0.top) > 2 || Math.abs(r.height - r0.height) > 2) {
            add(
              'form-row',
              `${label(ctls[0]!)} and ${label(c)} differ (top ${Math.round(r.top - r0.top)}, height ${Math.round(r.height - r0.height)})`,
            );
          }
        }
      }
    }

    // 4 buttons and text outside their card
    for (const card of document.querySelectorAll(
      '.form-card, .settings-card, .card, .settings-block',
    )) {
      if (!vis(card)) continue;
      const cr = card.getBoundingClientRect();
      for (const b of card.querySelectorAll('button, a.btn, [role=button]')) {
        if (!vis(b)) continue;
        if (
          b.closest(
            '[role=dialog],[hidden],.sr-only,table,.overflow-x-auto,[data-scroll],.menu,[role=menu]',
          )
        )
          continue;
        const r = b.getBoundingClientRect();
        if (r.right > cr.right + 1 || r.left < cr.left - 1) add('outside-card', label(b));
      }
    }

    // 5 clipped text: a visible text element whose content is wider than its box and it hides the rest
    for (const el of document.querySelectorAll('h1,h2,h3,label,button,th,td,p,span,a,li')) {
      const h = el as HTMLElement;
      if (!vis(h) || h.children.length > 3) continue;
      const st = getComputedStyle(h);
      if (st.overflowX === 'visible' && st.textOverflow !== 'ellipsis') continue;
      if (h.scrollWidth - h.clientWidth > 1 && !h.title && !h.closest('.sr-only')) {
        add('clipped-text', label(h));
      }
    }
    // text running out of the viewport
    for (const el of document.querySelectorAll('h1,h2,h3,label,p')) {
      if (!vis(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.right > window.innerWidth + 1) add('outside-window', label(el));
    }

    // ---- device checks (Part 4): written for 1440, 1024, 768, 390 and 320 ----
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const SCROLLERS = ['auto', 'scroll'];
    /** inside a box that scrolls sideways on purpose (a table container) */
    const inSideScroller = (el: Element): boolean => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (SCROLLERS.includes(getComputedStyle(p).overflowX)) return true;
      }
      return false;
    };
    const inFixedOffscreen = (el: Element): boolean => !!el.closest('[inert],[aria-hidden="true"]');

    // 6 anything wider than the window (the page or the main area clips it, so it is cut off)
    const widths = new Set<string>();
    for (const el of document.querySelectorAll(
      'button,a,input,select,textarea,h1,h2,h3,h4,label,p,th,td,li,img,table,.card,.form-card,.settings-card,[role=tab]',
    )) {
      if (!vis(el) || inSideScroller(el) || inFixedOffscreen(el)) continue;
      if (el.closest('[data-print-only],.print-only')) continue;
      const r = el.getBoundingClientRect();
      if (r.right > vw + 1 || r.left < -1) {
        widths.add(`${label(el)} reaches ${Math.round(r.right)} of ${vw}`);
      }
    }
    for (const w of [...widths].slice(0, 6)) add('wider-than-window', w);

    // 7 tap targets: buttons and row actions are at least 40 px tall on tablets and phones
    if (vw <= 768 && !o.print) {
      const small = new Set<string>();
      for (const el of document.querySelectorAll(
        'button,[role=button],[role=tab],[role=menuitem],a.btn,select,input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file])',
      )) {
        if (!vis(el) || inFixedOffscreen(el) || el.closest('.print-box')) continue; // the paper preview of the print designer
        const r = el.getBoundingClientRect();
        if (r.height < 39.5) small.add(label(el) + ` ${Math.round(r.height)}px`);
      }
      for (const a of document.querySelectorAll('a[href]')) {
        if (!vis(a) || a.classList.contains('btn') || inFixedOffscreen(a)) continue;
        const parentText = (a.parentElement?.textContent || '').replace(/\s+/g, ' ').trim();
        const own = (a.textContent || '').replace(/\s+/g, ' ').trim();
        if (own && parentText !== own) continue; // a link inside a sentence
        const r = a.getBoundingClientRect();
        if (r.height < 39.5) small.add(label(a) + ` ${Math.round(r.height)}px`);
      }
      for (const s of [...small].slice(0, 8)) add('tap-target', s);
      if (small.size > 8) add('tap-target', `...and ${small.size - 8} more`);
    }

    // 8 form rows: a field in a row is not much narrower than its neighbours
    for (const grid of document.querySelectorAll('.form-grid')) {
      const rows = new Map<number, number[]>();
      for (const c of [...grid.children].filter(vis)) {
        if (!c.querySelector('input:not([type=hidden]),select')) continue;
        const r = (c as HTMLElement).getBoundingClientRect();
        const key = Math.round(r.top / 4);
        rows.set(key, [...(rows.get(key) || []), r.width]);
      }
      for (const ws of rows.values()) {
        if (ws.length > 1 && Math.min(...ws) < Math.max(...ws) * 0.6) {
          add(
            'form-width',
            `a field is ${Math.round(Math.min(...ws))}px beside one of ${Math.round(Math.max(...ws))}px`,
          );
        }
      }
    }

    // 9 empty areas: a card much taller than what is in it
    for (const card of document.querySelectorAll(
      '.card, .form-card, .settings-card, .settings-block',
    )) {
      if (!vis(card)) continue;
      const cr = card.getBoundingClientRect();
      if (cr.height < 320) continue;
      let bottom = cr.top;
      for (const ch of card.querySelectorAll('*')) {
        if (!vis(ch) || ch.children.length > 0) continue;
        bottom = Math.max(bottom, ch.getBoundingClientRect().bottom);
      }
      if (bottom - cr.top < cr.height * 0.5) add('empty-area', label(card));
    }

    // 9b a search box is as tall as its input: no blank bands above or below it (a flex-basis inside a column did this)
    for (const box of document.querySelectorAll('.kit-search')) {
      const input = box.querySelector('input');
      if (!vis(box) || !input) continue;
      if (box.getBoundingClientRect().height > input.getBoundingClientRect().height + 4) {
        add('search-band', label(box));
      }
    }

    // 10 buttons covered by something else, or off the screen (scrolls each into view once)
    const covered = new Set<string>();
    let seen = 0;
    for (const b of document.querySelectorAll(
      '.shell-main button,.shell-main a.btn,.shell-main [role=tab],.shell-topbar button,[role=dialog] button',
    )) {
      if (seen >= 70) break;
      if (!vis(b) || inSideScroller(b) || b.closest('table,[role=menu],.menu')) continue;
      seen++;
      (b as HTMLElement).scrollIntoView({ block: 'center', inline: 'center' });
      const r = b.getBoundingClientRect();
      if (r.right > vw + 1 || r.left < -1 || r.bottom > vh + 1 || r.top < -1) {
        covered.add(`${label(b)} outside the screen`);
        continue;
      }
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (
        hit &&
        hit !== b &&
        !b.contains(hit) &&
        !hit.contains(b) &&
        !hit.closest('nextjs-portal')
      ) {
        covered.add(`${label(b)} covered by ${label(hit)}`);
      }
    }
    for (const c of [...covered].slice(0, 6)) add('button-covered', c);

    // 11 a pinned bar (sticky or fixed) must not cover the last content when scrolled to the end
    const scrollers: Element[] = [document.scrollingElement || de];
    const main = document.querySelector('.shell-main');
    if (main) scrollers.push(main);
    for (const sc of scrollers) sc.scrollTop = sc.scrollHeight;
    for (const bar of document.querySelectorAll('*')) {
      const st = getComputedStyle(bar);
      if ((st.position !== 'fixed' && st.position !== 'sticky') || !vis(bar)) continue;
      if (bar.closest('[role=dialog],.shell-topbar,.shell-sidebar,.shell-drawer-root')) continue;
      const br = bar.getBoundingClientRect();
      if (br.width < vw * 0.4 || br.top < vh * 0.4) continue;
      for (const el of document.querySelectorAll(
        'input,select,textarea,button,a,p,h2,h3,label,td',
      )) {
        if (!vis(el) || bar.contains(el) || el.contains(bar)) continue;
        const es = getComputedStyle(el);
        if (es.position === 'fixed' || es.position === 'sticky') continue;
        const r = el.getBoundingClientRect();
        const overlapX = r.left < br.right && r.right > br.left;
        if (overlapX && r.top < br.bottom - 2 && r.bottom > br.top + 2 && r.top >= 0) {
          add('bar-covers-content', `${label(bar)} covers ${label(el)}`);
          break;
        }
      }
    }
    for (const sc of scrollers) sc.scrollTop = 0;
    return out;
  }, opts);
}
