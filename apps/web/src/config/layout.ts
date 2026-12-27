/**
 * Layout breakpoint used by script (the CSS one is --breakpoint-layout in globals.css: 48rem).
 * From this width the sidebar is fixed (a rail of icons until the RAIL_SCREEN_QUERY width, the full sidebar from there); below it the menu is a drawer.
 */
export const WIDE_SCREEN_QUERY = '(min-width: 48rem)';

/** From this width the sidebar is the full one; between the two widths it is an icon rail. */
export const RAIL_SCREEN_QUERY = '(max-width: 63.999rem)';

/** A phone: the dashboard puts what waits for the person above the numbers. */
export const PHONE_SCREEN_QUERY = '(max-width: 39.999rem)';
