# Plan: the platform UI — a theme, mobile-first apps, languages, maps and the new primitives

| | |
|---|---|
| **Basis** | [Roadmap](https://github.com/reasonr-lang/reasonr-compiler/blob/main/docs/roadmap.md), §1; its remaining parts are [plan 0053](https://github.com/reasonr-lang/reasonr-compiler/blob/main/docs/plans/0053-apps.md) (§2 item 6). The author's requirements of 2026-11-29 for the pilot (Fareline): the UI of ReasonR is weak; the pilot's apps must look good:<ul><li>an office for staff;</li><li>a driver app and a rider app on phones;</li><li>a business portal.</li></ul>English by default with a German translation; money in dollars and cents |
| **Status** | Approved 2026-11-29; [progress](0033-platform-ui-progress.md) |
| **Branch** | `pilot-features` |

---

## 1. A theme and a design system

1. **Design tokens** as CSS custom properties (`--rr-color-*`, `--rr-space-*`, `--rr-radius-*`, `--rr-font-*`, `--rr-shadow-*`):
   - a light and a dark theme, chosen by the user or the system;
   - a density per app: `compact` for an office, `comfortable` for phones.
2. **A theme per tenant.** The app API returns the tenant's colors, logo and name from `engine.yaml` (`ui.themes`), and the runtime applies them over the tokens.
3. **The restyling.** Every primitive of the standard catalog is restyled on the tokens once, before the new primitives, with no external component library: plain React and CSS modules. Accessibility: focus rings, contrast AA, keyboard navigation in tables and forms.
4. **The app shell**: a sidebar on desktop and a tab bar on phones, with a header, the user menu and the language switch.

## 2. Mobile-first apps (PWA)

- Layouts are responsive at 360 px and up.
- `@platforms(web)` apps get a web app manifest and a service worker that caches the shell. An app is installable on phones.
- Web Push for notifications to an actor who is not connected, through the engine's push setting, is optional. Background positions from a PWA are not reliable; native apps are roadmap item 17.

## 3. Languages

1. English is the default (`@language(en)`). Translations come from `texts.<lang>.rr` (RFC §22.11). The standard catalog carries its own texts in English and German.
2. **Formats** follow the language: dates, times, numbers, money and plural forms, through `Intl`. Money is `$1,234.50` in English and `1.234,50 $` in German.
3. The language is the user's choice, kept in the session, or the browser's.

## 4. Maps

`Map` in the standard catalog uses MapLibre GL with OpenStreetMap tiles (the tile URL is in `engine.yaml` `ui.map.tiles`). It shows:

- markers from a query's rows with a position;
- routes as lines;
- polygons;
- live positions from a live query (plan 0027);
- clusters;
- H3 cell layers (plan 0030), as a heat map by a value.

`PolygonEditor` draws and edits a polygon, bound to a command parameter of type `list<GeoPoint>`.

## 5. New primitives

| Primitive | What | Plan |
|---|---|---|
| `SuggestInput` | An input bound to a query or an external query | 0026 |
| `Table` (live, totals, row tone) | Live binding, tabs with totals, a row tone by a value | 0026, 0027 |
| `Timeline` | An aggregate's history | 0028 |
| `DateTime` with a zone | A timestamp in a zone | 0028 |
| `FileInput`, `Gallery`, `AudioPlayer` | Files | 0028 |
| `StateBadge`, `Stepper` | A state, and the path of a machine | 0031 |
| `Countdown` | A ring or a bar to a timestamp | 0031 |
| `PhoneInput`, `MoneyInput`, `WeekScheduleInput` | Typed inputs | — |
| `Chart`, `KpiTile` | Reports from counters | 0032 |
| `PermissionTree` | Editing a role's permissions | 0029 |
| `Map`, `PolygonEditor` | §4 | 0030 |
| `TabBar`, `BottomSheet`, `Toast` | Mobile navigation, role notifications | 0027 |

Each primitive is declared in the compiler's `std/ui.rr` and implemented here. Each has unit tests with Testing Library and a place in the UI tests of the examples.

## 6. Stages

| Stage | Content | Done when |
|---|---|---|
| W1 | Tokens, themes, the restyled catalog, the app shell, responsive layouts, PWA, `Intl` formats, German texts | The taxi example's apps on a phone and a desktop; UI tests pass |
| W2 | The new primitives with their plans | Unit tests; the taxi example uses them |
| W3 | Maps | A map with live positions in the taxi example |
