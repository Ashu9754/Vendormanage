# Design system

The portal uses a light interface in the **TSB Technologies logo** colours (`public/brand/`), the same theme as the sign-in screens: page `#F5F9FF`, white surfaces, dark navy text `#102A56`, secondary text `#526581`, borders `#DCE7F5`, **Primary Orange** `#FF8500` (to `#F36B00`) for actions, **Primary Blue** `#0878E8` for links and info, and **green** `#16A765` for success. Every token lives in `src/app/globals.css`. Components use ordinary Tailwind classes, and the theme redefines the scales those classes read (slate is re-tinted toward navy, brand is the TSB orange, status hues use Tailwind's light palettes), so new screens pick up the theme automatically. The CSS variable names `--navy`, `--coral` and `--pearl` come from the first theme and are kept so components need no changes: read them as *dark ink*, *accent* and *text*.

## Brand assets

| File | Use |
|---|---|
| `public/brand/tsb-mark.webp` | Sun + "TSB" mark, transparent. `<Logo>` in the sidebar |
| `public/brand/tsb-logo.webp` | Full logo with "TECHNOLOGIES". `<FullLogo>`; the sign-in screens use `<BrandLockup>` (the mark plus bold live-text "TECHNOLOGIES") |
| `src/app/icon.png`, `apple-icon.png`, `favicon.ico` | Browser and home-screen icons (mark on charcoal) |

Show the logo only on its charcoal background; never recolour or stretch it.

## How the Tailwind scales are mapped

| Class family | Becomes | Use it for |
|---|---|---|
| `bg-navy` / page background | `#131518` charcoal, with a faint orange and blue light at the top | The page (set on `body`) |
| `bg-white` | `#1C1F24`, the graphite card surface | Cards, inputs, menus, dialogs |
| `ring-line` / `border-line` | `#2B2F36` | All borders and dividers |
| `text-slate-900` / `text-pearl` | `#F3F4F5` | Headings and primary text |
| `text-slate-500` / `600` | muted silver | Secondary text, labels |
| `text-slate-400` | `#8D929B` | Hints and placeholders (minimum 5:1 contrast) |
| `bg-slate-50` / `100` | raised graphite tints | Table headers, chips, segmented-control tracks |
| `brand-*` / `coral` | Sunrise Orange | Primary actions, links, active navigation, focus |
| `electric` | Electric Blue | Secondary brand accent (gradient rules, highlights) |
| `emerald` `amber` `red` `sky` … | desaturated status hues | Status badges and alerts only |

Because of this mapping, `text-white` on an orange or status background renders **dark charcoal text**, which is intentional.

## Rules

- **Orange means "act here".** Use it for the one primary button in a view, links, the active navigation item and focus rings. Don't use it for decoration, headings or icons.
- **Primary buttons use the sunrise gradient** (`bg-sunrise`, set by `<Button>`), with a soft orange glow. Don't use the gradient on anything else that is clickable.
- **Destructive actions are outlined in red** (`<Button variant="danger">`), never solid. Solid red next to orange reads as two primary actions.
- **Status colour only on badges and alerts.** Info alerts are neutral graphite. Warnings are amber. Errors are red.
- **Corner radius encodes hierarchy:** cards use `rounded-[var(--radius-card)]` (10px), buttons and inputs `--radius-control` (6px), badges and code chips `--radius-chip` (4px).
- **Depth, kept quiet.** Cards carry `shadow-[var(--shadow-card)]` (a hairline top highlight and a soft drop shadow). Stat cards have a thin orange-to-blue rule on top (`bg-brand-line`). Glows are allowed only behind the logo on the sign-in screen and on the primary button. No hover lift on cards: hover changes colour or border only.
- **Type:** IBM Plex Sans for everything, and IBM Plex Mono only for permanent IDs (`<Code>`), never for labels. Sentence case everywhere, with no all-caps labels (the logo's "TECHNOLOGIES" wordmark is the one exception).
- **Copy:** use `plural(n, "row")` from `src/lib/format.ts` for every count. Never write "row(s)".
- **Controls:** reuse `control` from `src/components/ui/form.tsx` (or `<Input>`, `<Select>`, `<FilterBar>`), so heights, focus rings and colours line up. Filter rows use `h-9`. Table toolbars use `h-8`.
- **Alignment:** page content and the top bar share `max-w-7xl` and the same gutters (`px-4 sm:px-6 lg:px-8`). Grids of stat cards rely on `StatCard`'s `h-full`, so every row has equal heights.

## Checking a new screen

1. Sign in locally with the design-check account (`npx dotenv -e .env -- npx tsx scripts/qa-design-user.ts <email> <password>`, local databases only; record it in `docs/LOCAL_QA_ACCOUNTS.md`).
2. View the screen at 1280px and at 375px (mobile).
3. Check: no horizontal page scroll; controls in a row share height; buttons don't wrap their labels; text contrast is at least 4.5:1.
