# Design system

**Idea: ballpoint and highlighter.** A student working through a college guide marks it up: blue
ink for what they chose, yellow highlighter for what matters. The interface is the printed guide
(white, dense, precise) and color is reserved for the student's own marks.

The audience is a 17-year-old on a phone and a parent reading over their shoulder. It should feel
sharp and trustworthy, neither a government form nor a game.

## Rules

- **Blue ink is the student or an action.** Primary buttons, selected state, their score on a
  range, their income bracket. Never decoration.
- **Yellow highlighter marks the one thing to notice** in a view, as a marker stroke behind text
  or a filled cell. At most one or two per screen. Never text color.
- **Bands have fixed colors everywhere**: likely green, target blue-grey, reach coral, unknown
  grey. Always with the word, never color alone.
- **Hairlines, not boxes.** Group with space and 1px rules. A card is only for something
  clickable or movable as a unit. No drop shadows except on floating layers. No gradients.
- **Numbers are the content.** Large, tabular, with a plain-language label and context ("national
  median 64%"). A year or source sits next to them in small type.
- **Unknown is a normal value.** Show "Not published" in muted text. Never 0, a dash alone, or a
  hidden row.
- **Plain words.** "What you'd pay", not "net price". Explain a term where it appears.
- No emoji, no exclamation marks, no stock photos, no "AI-powered" language, no eyebrow labels
  above headings, no icon-in-a-circle feature grids.

## Tokens

CSS variables in `app/globals.css`, exposed through Tailwind. Light and dark are both designed;
dark follows the system and can be toggled.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `paper` | `#FFFFFF` | `#11131A` | page |
| `wash` | `#F4F5F8` | `#191C26` | quiet panels, table stripes |
| `ink` | `#14161F` | `#ECEEF5` | text |
| `ink-soft` | `#565B6E` | `#A3A9BD` | secondary text (4.5:1 minimum on both surfaces) |
| `rule` | `#DDE0E8` | `#2C3040` | hairlines, empty part of a bar |
| `line` | `#868CA1` | `#6C7389` | borders of controls (3:1), neutral bars |
| `pen` | `#2438D6` | `#93A1FF` | actions, the student's own data |
| `on-pen` | `#FFFFFF` | `#11131A` | text on `pen` |
| `pen-tint` | `#ECEEFD` | `#20264A` | selected chips and rows |
| `marker` | `#FFE65C` | `#F5D547` | highlighter |
| `on-marker` | `#14161F` | `#14161F` | text on `marker`, in both themes |
| `likely` / `-tint` | `#17693F` / `#DFF2E6` | `#74D3A0` / `#143122` | band |
| `target` / `-tint` | `#3A587C` / `#E3EBF5` | `#A6C1E3` / `#1E2C40` | band |
| `reach` / `-tint` | `#B0361F` / `#FDE7E1` | `#FF9F8C` / `#40201A` | band, and errors |

Every text pair is at least 5.2:1 and every control border at least 3:1, on both `paper` and
`wash`. The marker stays yellow in the dark theme: a dimmed one reads as olive and stops being the
thing you notice first. These replace Tailwind's palette, so a color outside this table does not
compile, and opacity modifiers (`bg-pen/10`) do not work; use the tints.

Type: **Bricolage Grotesque** (600-700) for headings and big numbers, tight tracking at display
sizes. **Public Sans** for everything else: it was drawn for US federal services, which is where
the data comes from. Both through `next/font`. Body 16px, small 14px, nothing under 13px. Tabular
figures on every number that can be compared.

Sizes in px: 13, 14, 16, 18, 22, 28, 34, 44, 56 (`text-xs` to `text-5xl`). `h1` to `h3` are styled
in the base layer, so a plain heading is already right.

Radius 6px on controls, 10px on cards and sheets. 4px spacing grid. Touch targets 44px.

## Signature elements

- **Fit mark.** The score, then one column per category in a fixed order. A column is as wide as
  the category matters to the student and as tall as the school does on it, so the inked area is
  the score. Hatching means nothing is published. On a school's page it lies on its side with labels.
- **Pen loop.** A ballpoint circle around the one number the student picked, and the shape of the
  logo. Only for a choice the student made.
- **Marker stroke** (`.mark`). A degree off level, behind the one thing to notice.
- **Questions on the left, answers on the right.** Long pages are a column of the student's
  questions beside the data that answers them, split by hairlines.

## Motion

150-200ms ease-out, on transform and opacity only, and only when something changes because of the
user: a sheet opens, a school joins the list, results reorder. Nothing animates on scroll.
Everything honors `prefers-reduced-motion`.

## Layout

Phone first. One column with a bottom tab bar (Explore, My list, Compare, Offers) under 768px;
top navigation above it. Content maxes at 1200px. Tables scroll inside their own container and
the page never scrolls sideways at 360px.
