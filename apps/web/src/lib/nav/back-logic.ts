import { fallbackParent, hasNoBack, normalizePath } from '@/config/back-routes';

/** The most pages remembered in one visit. Only paths are kept, in memory, never in storage. */
export const MAX_HISTORY = 50;

/**
 * Records a page in the visit history. A normal move pushes the page; a move that was Back (ours) or
 * the browser's Back/Forward truncates the history to that page when it is already in it. The same
 * page twice in a row is one entry.
 */
export function recordPage(stack: readonly string[], path: string, wentBack: boolean): string[] {
  const page = normalizePath(path);
  if (wentBack) {
    const at = stack.lastIndexOf(page);
    if (at >= 0) {
      return stack.slice(0, at + 1);
    }
  }
  if (stack[stack.length - 1] === page) {
    return [...stack];
  }
  return [...stack, page].slice(-MAX_HISTORY);
}

/**
 * Where Back goes from `current`: the last different page opened in this visit, otherwise the parent
 * page of the route, otherwise nowhere (null: no button). Never the page itself, so it cannot loop.
 */
export function backTarget(stack: readonly string[], current: string): string | null {
  const page = normalizePath(current);
  if (hasNoBack(page)) {
    return null;
  }
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    if (stack[i] !== page) {
      return stack[i]!;
    }
  }
  const parent = fallbackParent(page);
  return parent && parent !== page ? parent : null;
}
