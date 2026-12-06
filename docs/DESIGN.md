# Design system

The portal is a dark interface built on three brand colours: **Ink Navy** `#141B2D`, **Pearl White** `#F4F1EA` and **Electric Coral** `#FF5A4E`. Every token lives in `src/app/globals.css`. Components use ordinary Tailwind classes, and the theme redefines the scales those classes read, so new screens pick up the theme automatically.

## How the Tailwind scales are mapped

| Class family | Becomes | Use it for |
|---|---|---|
| `bg-navy` / page background | `#141B2D` | The page (set on `body`) |
| `bg-white` | `#1B2337`, the card surface | Cards, inputs, menus, dialogs |
| `ring-line` / `border-line` | `#2A3349` | All borders and dividers |
| `text-slate-900` / `text-pearl` | `#F4F1EA` | Headings and primary text |
| `text-slate-500` / `600` | muted pearl-grey | Secondary text, labels |
| `text-slate-400` | `#8C92A4` | Hints and placeholders (minimum 5:1 contrast) |
| `bg-slate-50` / `100` | raised navy tints | Table headers, chips, segmented-control tracks |
| `brand-*` / `coral` | Electric Coral | Primary actions, links, active navigation, focus |
| `emerald` `amber` `red` `sky` … | desaturated status hues | Status badges and alerts only |

Because of this mapping, `text-white` on a coral or status background renders **dark navy text**, which is intentional.

## Rules

- **Coral means "act here".** Use it for the one primary button in a view, links, the active navigation item and focus rings. Don't use it for decoration, headings or icons.
- **Destructive actions are outlined in red** (`<Button variant="danger">`), never solid. Solid red next to coral reads as two primary actions.
- **Status colour only on badges and alerts.** Info alerts are neutral navy. Warnings are amber. Errors are red.
- **Corner radius encodes hierarchy:** cards use `rounded-[var(--radius-card)]` (10px), buttons and inputs `--radius-control` (6px), badges and code chips `--radius-chip` (4px).
- **Flat surfaces.** No gradients, glows, blur or glass effects, and no hover lift on cards. Hover changes colour or border only.
- **Type:** IBM Plex Sans for everything, and IBM Plex Mono only for permanent IDs (`<Code>`), never for labels. Sentence case everywhere, with no all-caps labels.
- **Copy:** use `plural(n, "row")` from `src/lib/format.ts` for every count. Never write "row(s)".
- **Controls:** reuse `control` from `src/components/ui/form.tsx` (or `<Input>`, `<Select>`, `<FilterBar>`), so heights, focus rings and colours line up. Filter rows use `h-9`. Table toolbars use `h-8`.
- **Alignment:** page content and the top bar share `max-w-7xl` and the same gutters (`px-4 sm:px-6 lg:px-8`). Grids of stat cards rely on `StatCard`'s `h-full`, so every row has equal heights.

## Checking a new screen

1. Sign in locally with the design-check account (`npx dotenv -e .env -- npx tsx scripts/qa-design-user.ts <email> <password>`, local databases only; record it in `docs/LOCAL_QA_ACCOUNTS.md`).
2. View the screen at 1280px and at 375px (mobile).
3. Check: no horizontal page scroll; controls in a row share height; buttons don't wrap their labels; text contrast is at least 4.5:1.
