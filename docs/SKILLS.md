# Claude Code skills

This repo vendors the Claude Code skills from Fahad's personal setup
(`ifahad-react/my-setup`, file `skills.txt`) under `.claude/skills/`, so every
Claude session that opens this repo (local or cloud) has them without running
any installer. `skills-lock.json` pins the exact source commit of each skill.

## Installed skills

| Skill                          | Source                   | Use it for                                                                                                                                                                                                                                                           |
| ------------------------------ | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `design-taste-frontend`        | Leonxlnx/taste-skill     | Distinctive, non-generic page design with a browser checker. Aimed at marketing/landing pages.                                                                                                                                                                       |
| `emil-design-eng`              | emilkowalski/skills      | Interaction polish: hover/press states, menus, tooltips, motion.                                                                                                                                                                                                     |
| `build-awwwards-quality-sites` | MengTo/Skills            | High-end layout and motion for showcase pages.                                                                                                                                                                                                                       |
| `vercel-react-best-practices`  | vercel-labs/agent-skills | React / Next.js performance rules applied while writing or reviewing code.                                                                                                                                                                                           |
| `frontend-design`              | anthropics/skills        | Clear visual identity (color, type, direction) instead of default AI look.                                                                                                                                                                                           |
| `seo` + 30 `seo-*` sub-skills  | AgriciDaniel/claude-seo  | Technical SEO, schema, sitemap, hreflang, local SEO, GEO/AI search audits.                                                                                                                                                                                           |
| `shadcn`                       | shadcn-ui/ui             | Adding, editing and fixing shadcn/ui components correctly.                                                                                                                                                                                                           |
| `webapp-testing`               | anthropics/skills        | Driving the running app in a real browser (Playwright): clicks, screenshots, console errors.                                                                                                                                                                         |
| `skill-creator`                | anthropics/skills        | Writing, testing and improving new skills.                                                                                                                                                                                                                           |
| `k6`                           | grafana/skills           | Load and performance tests for the API with k6.                                                                                                                                                                                                                      |
| `21st-*` (7 skills)            | 21st-dev/skill           | 21st.dev catalog via the `21st` CLI: search/install React + shadcn components (`21st-cli-use`), build/explore/review UI (`21st-ui-build`, `21st-ui-explore`, `21st-ui-review`), generate UI with 21st AI (`21st-ai`), publish (`21st-registry`, `21st-design-sync`). |

## Project-rule notes (read before relying on a skill)

Project rules in `docs/TECH_STACK.md` win over any skill.

- **`webapp-testing` uses Python Playwright scripts.** Use it only for ad-hoc
  browser checks during development. Committed end-to-end tests stay in
  TypeScript Playwright, and committed unit tests in Vitest.
- **`claude-seo` Python helper scripts are not included.** The `skills` CLI
  installs only the instructions, so steps that call
  `scripts/claude-seo run ...` are unavailable; the checklists still work.
  SEO only matters for public pages (marketing site, QR digital menu,
  online ordering), not the dashboard or POS.
- **`design-taste-frontend` targets marketing websites** and ships a Stop hook
  (`scripts/gate.mjs`, needs Node 22+ and Chromium) that runs while the skill
  is active. Do not apply its "one section per screen" landing-page rules to
  the dashboard, POS or KDS. It must still be built in Next.js + Tailwind +
  shadcn/ui, never as standalone static HTML.
- **`skill-creator` scripts are Python.** They are dev tooling only and never
  part of the product.
- **21st.dev needs a 21st API key** (`21st login`, or the `TWENTY_FIRST_API_KEY`
  you already use for the 21st MCP in my-setup). Components pulled from 21st are
  a starting point: adapt them to our tokens, RTL, i18n and accessibility before
  committing. `21st-registry` and `21st-design-sync` publish to the public
  21st.dev site, so never run them without Fahad's explicit OK.
- Every UI skill must respect full Arabic RTL / English LTR support.

Not carried over from `my-setup` on purpose: VS Code settings, personal Claude
settings, and MCP servers (those are per-machine). The Microsoft Learn MCP is
for .NET, which this project does not use.

## Updating

```bash
npx skills update -p -y          # pull latest versions of all project skills
npx skills add <owner/repo>@<skill> -a claude-code -y --copy   # add a new one
```

Commit the changed `.claude/skills/` folders and `skills-lock.json`. If the
skills CLI creates a `.agents/` folder, delete it; only `.claude/skills/` is used.
