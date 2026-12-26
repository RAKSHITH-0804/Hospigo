# Hospigo design system

The one visual standard of the web app (approved design v1.0, 26 December 2026).

- [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md): layout, components and behaviour.
- [design-tokens.json](design-tokens.json): the approved values. In code they live as semantic tokens in
  `apps/web/src/app/tokens.css`, written in oklch; components never carry their own colours or sizes.

## Where the app differs from the reference values, and why

| Token                | Reference | In the app                | Reason                                                  |
| -------------------- | --------- | ------------------------- | ------------------------------------------------------- |
| Input border (light) | `#a5b0bc` | darker slate              | 3:1 contrast on white                                   |
| Amber ink            | `#ac6808` | darker amber              | 4.5:1 on its tint                                       |
| Teal tone            | teal      | blue-grey                 | existing palette test keeps green hues for success only |
| Control height       | 2.55rem   | 2.25rem, 2.75rem on touch | existing touch-target test                              |

## Every future module

All future screens, including IPD Phases 5, 6 and 8, must use this design system: the shared shell, page
header, tokens, tables that stack on narrow screens, light and dark themes. Do not add another style system.
