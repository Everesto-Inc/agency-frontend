# Design system

A calm writing desk: warm ivory page, quiet sidebar, one centred conversation, answers as serif text, a clay accent.
Inspired by modern AI-chat apps — the *language* only, never another product's name, logo, icons or fonts.

## Tokens (src/index.css)

| Token | Light | Dark | Used for |
|---|---|---|---|
| `surface` | `#faf9f5` | `#262624` | page |
| `sidebar` | `#f4f2eb` | `#1f1e1d` | sidebar |
| `panel` | `#ffffff` | `#30302e` | cards, composer |
| `bubble` | `#efece3` | `#141413` | the user's turn |
| `line` | `#e6e2d6` | `#3d3c38` | hairline borders |
| `ink` / `muted` | `#1f1e1b` / `#75726a` | `#f2f0e8` / `#a3a097` | text |
| `brand` | `#c6613f` (clay) | `#d97757` | send button, New chat, links, focus, charts |
| `ok` / `danger` | green / red | lighter | savings, errors |

Use the token classes (`bg-panel`, `text-muted`, `border-line`, `bg-brand`…) — never raw hex in components, so
dark mode keeps working. Fonts: system sans for UI; system **serif** (`font-serif`) for answers, titles, big numbers.

## Building blocks (src/components/ui.tsx)

| Component | Use |
|---|---|
| `Button` (`primary` · `subtle` · `light` · `danger`) | actions; `busy` shows a spinner and disables |
| `Input` | labelled field with optional hint (`aria-describedby`) |
| `Card` · `List` · `Board` | grouped content; boards stack on phones, sit side by side from `md` |
| `Label` | small coloured tag (plan, role, status) |
| `Metric` | a number tile |
| `Alert` · `Spinner` | errors / info · loading |
| `BoardHeader` | screen title (serif) + subtitle + action |

## Rules

- Mobile first: touch targets ≥ 40 px, inputs 16 px on phones (no iOS zoom), sidebar becomes a drawer.
- `prefers-reduced-motion` turns animations off.
- Every icon-only button has `aria-label` and `title`.
- Don't: gradients, heavy shadows, saturated colours, emoji-heavy copy, stock illustrations.
