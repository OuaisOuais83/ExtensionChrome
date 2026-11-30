# Third-party design skills (vendored, markdown only, no scripts)

Source: https://github.com/nexu-io/open-design @ 556ccc524a803e5d914883d888ee7e15c46b42ce (2026-11-29)
Reviewed before install: markdown only, no executable scripts, no network calls required.

| Folder | Upstream path | License | Use in this project |
|---|---|---|---|
| hallmark/ | plugins/community/hallmark | MIT | Anti-AI-slop rules for product pages (structure, tokens, states, copy) |
| emil-design-eng/ | skills/emil-design-eng | MIT | Polish layer: spacing rhythm, motion, component details |
| critique/ | design-templates/critique | Apache-2.0 (repo) | 5-dimension scored review of HTML pages before shipping |
| design-taste-frontend/ | skills/taste-skill ("Anti-Slop Frontend") | MIT | Landing pages / marketing site only, NOT product pages (conflicts with Hallmark/UI-UX Pro Max on app UI) |

Project constraint that overrides any skill advice: pages are served with CSP default-src 'none' and must not load
third-party assets (no Google Fonts, Fontshare, Picsum, Unsplash, CDNs). Self-host fonts and images.
