# Design: AI-DLC for Google Cloud

**Idea: the gate.** The product's promise is that nothing happens until you say yes. The page looks like a
well-set technical document with one recurring sign, an amber gate, wherever a person decides.
Feeling: calm, exact, readable by a beginner. Not based on a survey of other sites.

## Colour

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--bg` | `#F4F7F5` | `#0E1513` | Page |
| `--surface` | `#FFFFFF` | `#16201D` | Panels, tables |
| `--ink` | `#13211C` | `#E8F0EC` | Text and headings |
| `--muted` | `#4C5F57` | `#A3B5AD` | Supporting text |
| `--line` | `#CBD6D0` | `#2C3A35` | Borders and rules |
| `--primary` | `#0A6349` | `#5FD3A8` | Main button, links |
| `--on-primary` | `#FFFFFF` | `#0B1F18` | Text on the main button |
| `--gate` | `#9A4B00` | `#F2B04C` | Approval points only, never decoration |

Google's logo and four brand colours are not used: this is an independent project.

## Typography

IBM Plex Sans for text and headings, IBM Plex Mono for commands and plans. Both are served from this folder.
Weights 400 and 600.

| Token | Size / line height | Use |
| --- | --- | --- |
| `--t-hero` | clamp(2.25rem, 5vw, 3.75rem) / 1.05 | The one h1 |
| `--t-h2` | clamp(1.625rem, 3vw, 2.25rem) / 1.15 | Section headings |
| `--t-h3` | 1.25rem / 1.3 | Sub-headings |
| `--t-lead` | 1.25rem / 1.5 | Hero support line |
| `--t-body` | 1.0625rem / 1.6 | Text, at most 68 characters a line |
| `--t-small` | 0.9375rem / 1.5 | Captions, code |

## Spacing and shape

Steps of 4px: 4, 8, 12, 16, 24, 32, 48, 64, 96. Sections are 96px apart (64px on phones). Content is at most 1120px wide.
Corners 4px. Borders, no shadows.

## Components

- **Button**: primary (filled) and quiet (underlined text). At least 44px high. Hover darkens, focus shows a 3px ring in `--ink`.
- **Command block**: mono, real copyable text, a Copy button that says "Copied".
- **Plan panel**: a Terraform plan ending in an approval question. The hero visual.
- **Gate**: an amber bar with the words "You approve". Always has words, never colour alone.
- **Editor picker**: a list of editors that changes one install command. Works with the keyboard. Without JavaScript, every command shows.

## Layout and imagery

Left-aligned. Sections alternate between text beside a panel, a full-width phase line, and a table. No icon cards, stock photos,
gradients or emoji. Visuals are HTML and SVG, so they stay sharp and load at once. Motion: none beyond hover and focus.
