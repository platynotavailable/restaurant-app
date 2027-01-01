# Development Log — RestaurantApp (Forage & Leaf / The Nutcracker Cafe Menu)

> **Living Document Notice:** This file is the chronological engineering record for `platynotavailable/restaurant-app`. All future features, UI/UX updates, backend/database changes, bug fixes, and test runs must be appended as new dated entries without overwriting previous history.

---

## 1. Project Overview

**RestaurantApp** (branded **Forage & Leaf** in the UI) is a mobile-first restaurant/cafe ordering web application featuring an automated welcome splash screen, dine-in/takeaway session setup, searchable and filterable cafe menu browsing, rich dish detail customization (ingredients, required choices, optional paid additions, and special instructions), cart management, order placement, and live order-status tracking.

The project supports three execution modes from the same codebase:
1. **Local Development (`npm run dev`):** Vite dev server (`:5173`) proxying `/api/*` to the Express 5 API server (`:3001`) using an in-memory store (`MemoryStore`) or live Supabase PostgreSQL (`SupabaseStore`).
2. **Full-Stack Production (`npm run build` + `npm start`):** Express 5 serves both the compiled `dist/` React SPA and `/api/*` REST endpoints on a single port, backed by Supabase (`REQUIRE_SUPABASE=true`) or `MemoryStore` for local testing.
3. **Static GitHub Pages Mode (`VITE_STATIC_MODE=true`):** Deployed via GitHub Actions to `https://platynotavailable.github.io/restaurant-app/`, using a browser `localStorage` store (`src/api/staticStore.js`) that shares the same menu catalog and customization validation logic as the server.

---

## 2. Technology Stack, Tooling, Dependencies & Methodology

| Layer | Technology / Package | Version / Notes |
|---|---|---|
| **Frontend UI** | React + React DOM | `^19.3.1` (`src/main.jsx`, `src/App.jsx`) |
| **Build Tooling** | Vite + `@vitejs/plugin-react` | `^8.4.0` / `^6.3.0` (`vite.config.js`) |
| **Styling & Fonts** | Plain CSS + Google Fonts | `Hanken Grotesk`, `Inter`, `Material Symbols Outlined` (`src/index.css`, `src/App.css`) |
| **Backend Server** | Node.js ESM + Express | `express@^5.3.0`, `cors@^2.8.6`, `dotenv@^18.0.10` (`server/`) |
| **Database** | PostgreSQL via `@supabase/supabase-js` | `^2.119.2` (`server/stores/supabaseStore.js`, `supabase/schema.sql`) |
| **Linting** | Oxlint (`oxlint`) | `^1.94.0` (`.oxlintrc.json`, `react` & `oxc` plugins) |
| **Testing** | Node Built-in Test Runner | `node --test tests/*.test.mjs` |
| **CI/CD Hosting** | GitHub Actions → GitHub Pages | `.github/workflows/deploy-pages.yml` |

### 2A. AI Assistant, IDE & Developer Tooling

| Component | Name / Details | Role in Project |
|---|---|---|
| **AI Coding Assistant** | **Antigravity** (Google DeepMind) | Agentic AI assistant used for codebase auditing, feature design, frontend/backend implementation, bug diagnostics, browser E2E verification, and technical documentation |
| **IDE & Execution Environment** | **Antigravity IDE** on Windows (`PowerShell`) | Workspace file editing, code search, multi-step orchestration, and local background server execution |
| **JavaScript Runtime & Package Manager** | Node.js (local `agy-node.cmd`; CI `node-version: 22`) & `npm` (`package-lock.json`) | Executes ESM backend scripts (`server/index.js`), Vite bundler, Oxlint, and `node:test` test runner |
| **Browser Verification Tool** | Built-in Headless / WebView **Browser Subagent** | Automated interactive verification across desktop (`1600×900`, `1440×900`), laptop (`1280×800`), tablet (`768×900`), and mobile (`390×844`) viewports, checking console & network integrity |
| **Version Control & Remote Hosting** | Git for Windows & GitHub (`platynotavailable/restaurant-app`) | Source control (`main` branch), remote synchronization, and static site hosting |
| **CI/CD Pipeline** | GitHub Actions (`.github/workflows/deploy-pages.yml`) | Runs `actions/checkout@v4`, `actions/setup-node@v4`, `npm ci`, `npm run lint`, `npm test`, `npm run build` (`VITE_STATIC_MODE=true`), `actions/configure-pages@v5`, `actions/upload-pages-artifact@v3`, and `actions/deploy-pages@v4` |

### 2B. Complete Libraries & Dependencies Inventory

**Production Dependencies (`package.json` → `dependencies`):**
- `react` (`^19.3.1`) & `react-dom` (`^19.3.1`): Component rendering and state hooks (`useState`, `useEffect`, `useMemo`, `useCallback`, `useRef`) driving the single-page ordering workflow.
- `express` (`^5.3.0`): REST API routing (`/api/menu`, `/api/sessions`, `/api/cart/*`, `/api/orders/*`), JSON parsing, centralized error handling, and production `dist/` static file serving.
- `@supabase/supabase-js` (`^2.119.2`): PostgreSQL client used server-side with the service-role key for normalized tables and the atomic `place_order_from_cart` RPC.
- `cors` (`^2.8.6`): Origin allowlist middleware for `/api/*` routes.
- `dotenv` (`^18.0.10`): Loads environment configuration (`PORT`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `REQUIRE_SUPABASE`, `CORS_ORIGIN`) from `.env`.

**Development & Build Dependencies (`package.json` → `devDependencies`):**
- `vite` (`^8.4.0`) & `@vitejs/plugin-react` (`^6.3.0`): Fast HMR dev server, `/api` dev proxy (`localhost:5173` → `localhost:3001`), CSS minification, and static asset bundling (`import.meta.glob`).
- `oxlint` (`^1.94.0`): Rust-based static linter configured in `.oxlintrc.json` with `react` and `oxc` plugins enforcing `react/rules-of-hooks` and `react/only-export-components`.
- `@types/react` (`^19.3.0`) & `@types/react-dom` (`^19.3.0`): TypeScript declaration packages providing editor type-checking and IntelliSense.

**Zero-Dependency Platform APIs & External Assets:**
- **Node.js Built-ins:** `node:test` and `node:assert/strict` (API & fallback store test suite), `node:crypto` (`randomUUID`), `node:fs`, `node:path`, `node:url`.
- **Browser APIs:** Native `fetch`, `localStorage` (`forage_leaf_session_id`, `forage_leaf_order_id`, `forage_leaf_static_db_v1`), `sessionStorage` (`forage_leaf_ui_state_v1`), CSS Custom Properties, CSS Grid/Flexbox, and `@keyframes` motion with `@media (prefers-reduced-motion: reduce)`.
- **Typography & Icons:** Google Fonts (`Hanken Grotesk`, `Inter`, `Material Symbols Outlined` via `src/index.css`).
- **Menu Photography:** Local verified JPEGs from Wikimedia Commons cataloged with attribution/licenses in `src/assets/IMAGE_SOURCES.md`.

### 2C. End-to-End Engineering Methodology (Sequential Workflow)

1. **Audit-First & Constraint Verification:** Inspect the repository structure, baseline archive, Git history, React components, CSS tokens, Express routes, and SQL schema before writing any code so existing features and visual branding remain intact.
2. **Verified Source Data & Honest Omissions:** Source dishes, descriptions, INR prices, dietary attributes, allergens, and add-on groups strictly from published cafe records (*The Nutcracker*), keeping unverified metrics (`calories`, `prepTime`) as `null` rather than fabricating estimates.
3. **Approval-Gated Planning & Local-First Execution:** Present research, data modeling, and implementation plans before modifying code; implement locally and push to GitHub only after explicit review approval.
4. **Shared Single-Source Business Logic:** Centralize validation, min/max customization enforcement, authoritative price calculation, and multi-term search (`server/validation.js`) across Express (`MemoryStore` + `SupabaseStore`), static GitHub Pages fallback (`src/api/staticStore.js`), and the React frontend (`src/App.jsx`).
5. **Progressive Responsive Scaling Without Visual Drift:** Preserve `< 700px` mobile design parity while extending CSS Grid columns (`1 → 2 → 3 → 4`), container widths (`--container-max`), aligned toolbars, sticky 2-column dish details, and subtle GPU-friendly micro-animations using existing colors and typography.
6. **Multi-Layer Verification & Living Documentation:** After each task, validate via `node --test`, `oxlint` (`0` warnings / `0` errors), `vite build`, and live headless browser testing across desktop and mobile viewports (`0` console/network errors), then immediately log the verified changes in `DEVELOPMENT_LOG.md`.

### 2D. Prompt Progression & Technical Specification History

1. **Prompt 1 — Initial Codebase Audit & Two-Screen Scope:** Directed a thorough repository vs. baseline-ZIP audit against a two-screen UI reference (`Menu Search & Filter` + `Dish Detail`), enforcing strict preservation of existing palette, typography, welcome/ordering/cart/checkout/order-status views, and backend APIs prior to code edits.
2. **Prompt 2 — Authentic Cafe Menu & Currency Alignment:** Specified standardizing on INR (`₹`), selecting and verifying a real cafe menu (*The Nutcracker*) with published descriptions/prices, sourcing real licensed photography locally, and holding code edits until menu research received explicit approval.
3. **Prompt 3 — Approved Curated Implementation Plan:** Approved implementing 16–18 verified dishes from *The Nutcracker*, saving verified Wikimedia Commons images locally with license records, preserving unrelated screens and backend endpoints, and keeping changes local pending review.
4. **Prompt 4 — GitHub Publishing & Static Pages Resolution:** Instructed pushing approved changes to `platynotavailable/restaurant-app` and resolving the blank GitHub Pages deployment by adding a `localStorage`-backed static fallback (`VITE_STATIC_MODE`), configurable subpath builds (`VITE_BASE_PATH`), and an automated GitHub Actions deployment workflow.
5. **Prompt 5 — Repository Audit & Mandatory Living Documentation Protocol:** Requested a factual, commit-verified project audit and creation of `DEVELOPMENT_LOG.md`, establishing the rule to append a chronological dated entry with files affected, rationale, tests, and status after every subsequent task.
6. **Prompt 6 — Enhanced Dish Depth, Min/Max Customization Engine & Server Pricing:** Directed enriching item detail pages with verified dietary tags, ingredient-derived allergens, spice levels, chef notes, collapsible customization groups with single/multi-select `minSelect`/`maxSelect` constraints, real-time total recalculation, strict server-side pricing validation, and in-cart line-item editing (`PUT /api/cart/line-items/:cartItemId`).
7. **Prompt 7 — Desktop & Laptop Responsive Layout Scaling:** Requested replacing the narrow centered container on large screens with fluid `86–92%` viewport widths, 4-column desktop (`>= 1400px`) / 3-column laptop (`1024px–1399px`) / 2-column tablet (`700px–1023px`) / 1-column mobile dish grids, proportionally scaled cards, aligned filters/search headers, centered floating cart dock, and a sticky 2-column dish detail layout.
8. **Prompt 8 — Menu Interactions, Subtle Motion, Discovery Persistence & Recommendations:** Directed enhancing UX responsiveness without altering visual design: subtle CSS card hover lift, image zoom, category transitions, skeleton menu loaders, quantity/cart badge pulses, smooth detail open/close animations, Menu scroll-position restoration, reload persistence, verified category-based recommendations (`You May Also Like`), and explicit unavailable-item display/enforcement.
9. **Prompt 9 — Engineering Tooling, AI, Dependencies, Methods & Prompt Documentation:** Requested updating `DEVELOPMENT_LOG.md` (with prior outline review) to explicitly document the AI assistant used, IDE/runtime/CI tools, complete package dependencies, sequential engineering methodology, and professional technical summaries of all development prompts.

---

## 3. Project Architecture

```text
restaurant-app/
├── .github/workflows/
│   └── deploy-pages.yml          # CI lint, test, static build, and GitHub Pages deploy
├── public/
│   ├── favicon.svg               # App icon
│   └── icons.svg                 # Template SVG sprite
├── scripts/
│   └── dev.mjs                   # Spawns Express API + Vite dev server concurrently
├── server/
│   ├── app.js                    # Express app factory, CORS, /api/* routes, SPA static fallback, error handler
│   ├── config.js                 # Loads PORT, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CORS_ORIGIN
│   ├── index.js                  # Entrypoint choosing SupabaseStore vs MemoryStore
│   ├── validation.js             # UUID, quantity, orderType, status, specialInstructions & customization validation
│   ├── data/
│   │   └── defaultMenu.js        # Canonical 18-dish Nutcracker cafe menu (INR), ingredients, and option groups
│   └── stores/
│       ├── memoryStore.js        # In-memory store mirroring relational schema & RPC behavior
│       └── supabaseStore.js      # Supabase PostgreSQL repository using service-role key
├── src/
│   ├── api/
│   │   ├── client.js             # Fetch API wrapper; routes to staticStore when VITE_STATIC_MODE=true
│   │   └── staticStore.js        # Browser localStorage store for static GitHub Pages builds
│   ├── assets/
│   │   ├── IMAGE_SOURCES.md      # Attribution & license table for Wikimedia Commons food/ingredient images
│   │   ├── food/                 # Hero images + 18 dish photographs
│   │   └── ingredients/          # 34 real ingredient thumbnails for dish detail view
│   ├── App.css                   # Complete application styles & responsive breakpoints
│   ├── App.jsx                   # Single-component SPA state machine (welcome/order/menu/detail/cart/status)
│   ├── index.css                 # Root fonts and base resets
│   └── main.jsx                  # React 19 StrictMode mount
├── supabase/
│   ├── schema.sql                # PostgreSQL tables, indexes, triggers, RLS policies, place_order_from_cart RPC
│   └── seed.sql                  # Idempotent upsert seed for categories, subcategories, and 18 dishes
├── tests/
│   └── api.test.mjs              # Backend API integration tests + staticStore tests
├── .env.example                  # Environment variable template
├── .gitignore                    # Ignores .env, node_modules, dist, logs
├── .oxlintrc.json                # Oxlint rules
├── index.html                    # SPA HTML shell
├── package.json                  # Scripts & dependencies
└── vite.config.js                # Dynamic base path + /api proxy to localhost:3001
```

### Data & Request Flow
1. **Menu Retrieval:** `App.jsx` fetches `/api/menu` (or `staticFetchMenu()` in static mode) on mount, resolving `imageKey` values via `import.meta.glob('./assets/{food,ingredients}/*.jpg')`.
2. **Session Lifecycle:** `localStorage` keys `forage_leaf_session_id` and `forage_leaf_order_id` restore active sessions, carts, and latest orders on reload (`404` clears stale storage).
3. **Cart & Customizations:** Quick `ADD` sends `{ menuItemId, quantity: 1 }` and auto-defaults required single-select options; Detail `Add to Order` sends explicit `{ selectedOptions, specialInstructions }`. Both `MemoryStore` and `SupabaseStore` validate options and calculate authoritative prices server-side.
4. **Order Placement:** `placeOrder` executes atomically (`place_order_from_cart` RPC in Supabase; in-memory transaction in `MemoryStore`/`staticStore`), clears the cart, snapshots item options/prices into `order_items`, and transitions to the `status` screen (polling every 5 seconds).

---

## 4. Development History

> **Audit Transparency Note:** Prior to `2026-12-13`, the project existed only as an unversioned local directory (`E:\Projects\RestaurantApp\restaurant-app`) and ZIP snapshot (`restaurant-app.zip`, file timestamps `2026-11-27` / `2026-11-28`) with no `.git` history. Therefore, Stage 0 below documents the verified pre-Git baseline snapshot rather than fabricated commit logs, while Stages 1 and 2 are directly verified in Git commit history (`main` branch).

### Stage 0 — Pre-Git Baseline Snapshot (Observed in `2026-11-27` / `2026-11-28` Archive)
- **Date (Verifiable File Timestamps):** `2026-11-27` – `2026-11-28` (no `.git` commits existed yet).
- **What Existed in Baseline:**
  - Full-stack React 19 + Vite 8 + Express 5 + Supabase scaffold for **Forage & Leaf**.
  - Screens implemented: `welcome` (2.4s splash), `order` (name + `Dine-in`/`Takeaway`), `menu` (collapsible search, category/subcategory chips, 2-image card list), basic `selectedDish` detail screen (image, veg dot, price, description, single `Add to cart` button), `cart`, and `status` (5s polling).
  - Backend API (`server/app.js`, `server/config.js`, `server/index.js`, `server/validation.js`), dual store (`MemoryStore` + `SupabaseStore`), and `supabase/schema.sql` + `supabase/seed.sql` with 12 initial dishes (`Starters`, `Mains` → `Curry`/`Bread`/`Pizza`, `Drinks`, `Dessert`) using `risotto.jpg` and `burrata.jpg`.
  - Initial 4-test API suite in `tests/api.test.mjs`.
- **Current Status:** Preserved intact where outside menu/detail scope (`welcome`, `order`, `cart` layout, `status`, colors, fonts, Express/Supabase architecture).

---

### Stage 1 — The Nutcracker Cafe Menu, Two-Screen Menu & Food Detail Implementation
- **Date:** `2026-12-13 01:26:18 +0530`
- **Git Commit:** `db626a1` (`main`, root commit, 86 files)
- **What Was Done:**
  - Replaced the 12 placeholder items with an **18-dish curated menu** sourced verbatim from The Nutcracker's published cafe menu PDF (`thenutcracker.in/pdf/Cafe_Menu_Bandra_Kalaghoda.pdf`) in INR (`₹`).
  - Added 17 verified dish photographs (`src/assets/food/`) and 34 real ingredient thumbnails (`src/assets/ingredients/`) from Wikimedia Commons under permissive licenses, cataloged in `src/assets/IMAGE_SOURCES.md` (preserving existing `welcome-hero.jpg`, `order-hero.jpg`, `burrata.jpg`, and `risotto.jpg`).
  - Extended database schema (`supabase/schema.sql`), seed (`supabase/seed.sql`), and default menu (`server/data/defaultMenu.js`) with `serving_info`, `detailed_description`, `featured_ingredients`, `customization_groups`, and cart/order line-item customization support (`config_key`, `selected_options`, `special_instructions`).
  - Added server-side customization validation & modifier price computation (`resolveCartCustomization` in `server/validation.js`) and `/api/cart/line-items/:cartItemId` endpoints across `MemoryStore`, `SupabaseStore`, `server/app.js`, and `src/api/client.js`.
  - Redesigned **Screen 1 (Menu / Search & Filter)** and **Screen 2 (Individual Food Detail)** in `src/App.jsx` and `src/App.css` to match the two-screen reference layout while preserving existing palette, typography, welcome/order/status screens, and `BottomNav`.
  - Updated `tests/api.test.mjs` to test detail metadata, `MISSING_REQUIRED_OPTION`, customized line-item pricing, and order snapshots.
- **Files Affected:** `server/data/defaultMenu.js`, `server/validation.js`, `server/app.js`, `server/stores/memoryStore.js`, `server/stores/supabaseStore.js`, `supabase/schema.sql`, `supabase/seed.sql`, `src/api/client.js`, `src/App.jsx`, `src/App.css`, `src/assets/IMAGE_SOURCES.md`, `src/assets/food/*.jpg`, `src/assets/ingredients/*.jpg`, `tests/api.test.mjs`.
- **Why Necessary:** Needed real cafe menu items/prices in INR, real photography, and the two-screen search/filter + rich dish customization workflow without breaking existing ordering, checkout, or backend persistence.
- **Status:** Completed and verified (`4/4` tests passing, `oxlint` 0 errors/0 warnings, `vite build` succeeded, live browser flow verified on `http://localhost:3199`).

---

### Stage 2 — Static GitHub Pages Fallback & Automated CI/CD Deployment
- **Date:** `2026-12-13 01:34:59 +0530`
- **Git Commit:** `1850c36` (`main`, 6 files changed: `+506 / -1`)
- **What Was Done:**
  - Created `src/api/staticStore.js` implementing `localStorage`-backed sessions, menu retrieval, customization validation, cart line-item mutations, and order placement reusing `server/data/defaultMenu.js` and `server/validation.js`.
  - Updated `src/api/client.js` to route requests to `staticStore.js` when `import.meta.env.VITE_STATIC_MODE === 'true'`.
  - Updated `vite.config.js` (`base: process.env.VITE_BASE_PATH || '/'`) and `index.html` (`%BASE_URL%favicon.svg`) for GitHub Pages subpath hosting.
  - Added `.github/workflows/deploy-pages.yml` to run `npm run lint`, `npm test`, build `dist/` with `VITE_BASE_PATH=/restaurant-app/` and `VITE_STATIC_MODE=true`, copy `index.html` to `404.html`, and deploy via `actions/deploy-pages@v4`.
  - Added a 5th test in `tests/api.test.mjs` verifying `staticStore.js` end-to-end with mocked `localStorage`.
- **Files Affected:** `.github/workflows/deploy-pages.yml`, `vite.config.js`, `index.html`, `src/api/staticStore.js`, `src/api/client.js`, `tests/api.test.mjs`.
- **Why Necessary:** GitHub Pages serves static files only and cannot run the Express backend; static mode allows the full UI/ordering flow to run live at `https://platynotavailable.github.io/restaurant-app/`.
- **Status:** Completed and deployed live (`5/5` tests passing, `oxlint` 0 errors/0 warnings, GitHub Actions run `49021158469` succeeded, verified live in browser with 0 console/network errors).

---

### Stage 3 — Development Audit & Initial `DEVELOPMENT_LOG.md` Creation
- **Date:** `2026-12-15`
- **What Was Done:**
  - Audited full repository structure, Git commits (`db626a1`, `1850c36`), branches (`main`, `remotes/origin/main`), frontend, backend, database schema, tests, and asset licensing records.
  - Created `DEVELOPMENT_LOG.md` in repository root and established the mandatory chronological logging workflow for all future tasks.
- **Files Affected:** `DEVELOPMENT_LOG.md` (new file, committed in `9489b88`).
- **Why Necessary:** Establish an accurate, verifiable, ongoing engineering log for the project.
- **Status:** Completed and pushed (`9489b88`).

---

### Stage 4 — Deepened Food Experience, Min/Max Customization Engine & Cart Line-Item Editing
- **Date:** `2026-12-16`
- **What Was Done:**
  - **Enriched Verified Menu Metadata (`server/data/defaultMenu.js`, `supabase/schema.sql`, `supabase/seed.sql`):**
    - Added verified dietary tags (`Vegetarian`, `Vegan`, `Gluten Free`, `Jain Available`, `Contains Nuts`), ingredient-derived `allergens`, `spiceLevel` (where explicitly noted in The Nutcracker PDF, otherwise `null`), `menuBadges` (`Favourite` only on the 4 PDF-starred items; `New` only on the 2 PDF-badged drinks), and `chefNote` without fabricating unavailable `calories` or `prepTime` values (both kept `null` and displayed honestly as `"Not published on The Nutcracker menu"`).
    - Expanded customization groups with verified Nutcracker options: `Breakfast Sides` (`minSelect: 0, maxSelect: 3`) on Breakfast & Eggs dishes, `Dietary Preference` (`Regular` / `Jain` / `Vegan`) where supported by the PDF, `Choice of Pasta` (`Regular Spaghetti` / `Gluten Free Pasta +₹135`), single-select `Choice of Milk` (`+₹150` Oat/Almond Milk), and `Sandwich Add Ons`.
  - **Min/Max Selection Validation & Cart Item Editing (`server/validation.js`, `server/stores/memoryStore.js`, `server/stores/supabaseStore.js`, `server/app.js`, `src/api/client.js`, `src/api/staticStore.js`):**
    - Added `getGroupLimits()` and enforced `minSelect` / `maxSelect` (`MISSING_REQUIRED_OPTION`, `MIN_SELECTION_NOT_MET`, `MAX_SELECTION_EXCEEDED`) server-side and in `staticStore.js`.
    - Added `PUT /api/cart/line-items/:cartItemId` (`updateCartLineItem` / `staticUpdateCartLineItem`) to edit an existing customized cart item's options, special instructions, and quantity with automatic conflict-merging and server-side price recalculation.
  - **Menu & Expandable Food Detail UI (`src/App.jsx`, `src/App.css`):**
    - Added non-intrusive dietary quick-filter pills (`All Diets`, `Veg`, `Vegan`, `Gluten Free`, `Jain Option`), search across ingredients & dietary tags, verified card badges (`★ Favourite`, `New`, `Customizable`), and scroll reset on screen transitions (`window.scrollTo(0, 0)`).
    - Upgraded Individual Food Detail with category/subcategory breadcrumbs, spice/dietary pills, chef notes, expandable `Main Ingredients` and `Dietary, Allergens & Nutrition` sections, expandable data-driven customization groups showing live `X/Y selected` counters and disabling excess options at `maxSelect`, special instructions character counter (`0/300`), modifier price breakdown, and `Edit` → `Update Item` flow from `Your Cart`.
- **Files Affected:** `server/data/defaultMenu.js`, `server/validation.js`, `server/stores/memoryStore.js`, `server/stores/supabaseStore.js`, `server/app.js`, `supabase/schema.sql`, `supabase/seed.sql`, `src/api/client.js`, `src/api/staticStore.js`, `src/App.jsx`, `src/App.css`, `tests/api.test.mjs`, `DEVELOPMENT_LOG.md`.
- **Why Necessary:** Transform the food detail and menu experience into a rich, accurate, fully customizable ordering flow with end-to-end cart editing and strict backend enforcement.
- **Tests & Verification:**
  - `node --test tests/api.test.mjs`: **5/5 passing** (covering `MAX_SELECTION_EXCEEDED`, `MISSING_REQUIRED_OPTION`, `PUT /api/cart/line-items/:cartItemId` editing, and `staticUpdateCartLineItem`).
  - `oxlint`: **0 warnings, 0 errors** across 14 files.
  - `vite build`: Both standard (`/`) and static Pages (`/restaurant-app/`) builds succeeded.
  - Live browser check (`http://localhost:3198`): Verified dietary filtering, expandable nutrition/allergen drawer, 3/3 `Breakfast Sides` limit disabling remaining options, `Add to Order`, and `Cart → Edit → Update Item` with 0 console/network errors.
- **Status:** Completed and pushed (`6027ea7`).

---

### Stage 5 — Desktop UI Scaling & Responsive Layout Improvement
- **Date:** `2026-12-16`
- **What Was Done:**
  - **Responsive Container & Grid Architecture (`src/App.css`):**
    - Removed the fixed `850px` `@media (min-width: 700px)` cap that caused `.menu-page`, `.detail-page`, `.cart-page`, `.bottom-nav`, and `.detail-bottom-bar` to render like a narrow centered column on large monitors.
    - Introduced a fluid `--container-max` custom property scaling across breakpoints:
      - Mobile (`< 700px`): full width with mobile bottom dock and `1`-column `.dish-list`.
      - Tablet (`700px–1023px`): `92vw` container with `2`-column `.dish-list`.
      - Laptop (`1024px–1399px`): `min(88vw, 1320px)` container with `3`-column `.dish-list` and `2`-column sticky Food Detail layout.
      - Desktop (`>= 1400px`): `min(86vw, 1920px)` container with `4`-column `.dish-list` (`22px` gap) and `2`-column sticky Food Detail layout (`580px–600px` sticky hero/metadata column + spacious customization column).
    - Upgraded `.dish-card` to equal-height rows (`align-items: stretch`) with taller proportional photography, clearer typography (`dish-name`, `dish-price`, `dish-desc`), and larger `ADD` / stepper controls while retaining Forage & Leaf colors, rounded corners, and elevation.
    - Centered `.bottom-nav` and `.detail-bottom-bar` as rounded floating docks on desktop/tablet (`>= 700px`) scaled cleanly with the container so cards are never obscured.
  - **Aligned Header, Toolbar & Detail Layout Wrappers (`src/App.jsx`):**
    - Wrapped `.topbar` contents in `.topbar-inner` across Menu, Detail, Cart, and Status views so headers align strictly with `--container-max`.
    - Added `.desktop-search-pill` (inline desktop search input + clear button) and `.topbar-brand` / `.topbar-subtitle` (`The Nutcracker · Forage & Leaf`) on wide viewports while keeping `.mobile-search-trigger` on `< 700px` mobile screens; shortened placeholder copy to `"Search dishes or ingredients..."` so tablet widths avoid text truncation.
    - Wrapped category pills and dietary filters in `.menu-toolbar` for unified single-row alignment on laptop/desktop.
    - Structured Individual Food Detail into `.detail-layout` (`.detail-left` + `.detail-right`) for side-by-side browsing on `>= 1024px`.
- **Files Affected:** `src/App.jsx`, `src/App.css`, `DEVELOPMENT_LOG.md`.
- **Why Necessary:** Eliminate excessive horizontal whitespace on 1080p/1440p desktop displays and laptops while delivering an authentic multi-column restaurant ordering layout and preserving the existing mobile experience and visual identity.
- **Tests & Verification:**
  - **Multi-Viewport Browser Verification (`http://localhost:3197`, run prior to shortening the search placeholder string in `src/App.jsx`):**
    - `1600×900` (Desktop): `1376px` container (`86%` viewport), **4 cards/row** (`323px` card width, equal row heights), `1280×76` floating bottom cart dock, 2-column Food Detail (`599.4px` left + `732.6px` right), `0` horizontal overflow.
    - `1280×800` (Laptop): `1126.4px` container (`88%` viewport), **3 cards/row** (`359.5px` card width, 6 full rows), `1080×76` floating bottom cart dock, `0` horizontal overflow.
    - `768×900` (Tablet): `706.55px` container (`92%` viewport), **2 cards/row** (`343.28px` card width), `0` horizontal overflow (noted minor search placeholder clipping, subsequently shortened in `src/App.jsx`).
    - `390×844` (Mobile): **1 card/row** (`350.4px`), preserved mobile search trigger and `390×84` bottom navigation, `0` horizontal overflow.
  - **Final Post-Edit Checks (run after final `src/App.jsx` placeholder edit):**
    - `agy-node.cmd --test tests\api.test.mjs`: **5/5 passing** (`0` failed, `0` skipped).
    - `oxlint`: **0 warnings, 0 errors** across 14 files.
    - `vite build`: Succeeded cleanly (`76 modules transformed` in `447ms`; `index-B4ZGsnHX.css`, `index-l_R3PIfL.js`).
- **Status:** Completed locally (later updated alongside Stage 6).

---

### Stage 6 — Menu Animations, Interactions, Discovery Persistence & Related Recommendations
- **Date:** `2026-12-24`
- **What Was Done:**
  - **Subtle Animations & Loading Placeholders (`src/App.css`, `src/App.jsx`):**
    - Preserved the existing Forage & Leaf colors, typography, card sizes, and spacing while adding lightweight CSS cubic-bezier card hover elevation, subtle image zoom (`scale(1.04)`), smooth category/filter switch transitions (`.dish-list-animated`), tactile stepper/quantity micro-pop (`.qty-pop`), animated cart count badge & dock pulse (`.cart-count-badge`, `.cart-pulse`), and smooth detail open/close transitions (`.detail-page.closing`, `.detail-bottom-bar.closing` + `Escape` key closing).
    - Replaced `"Loading menu..."` plain text with 6 skeleton `.dish-card.skeleton-card` shimmer placeholders matching exact menu card proportions, and added a non-intrusive floating `.cart-toast` pill above the bottom dock for Add/Update confirmation, plus `@media (prefers-reduced-motion: reduce)` fallbacks.
  - **Menu Discovery, Scroll Preservation & Refresh Persistence (`src/App.jsx`, `server/validation.js`):**
    - Added shared `matchesMenuSearch()` helper supporting multi-term, trimmed queries across names, descriptions, categories, subcategories, ingredients, dietary tags, allergens, spice level, and chef notes.
    - Preserved `menuScrollYRef` when opening Dish Detail from Menu and restored exact scroll position on Back navigation.
    - Persisted active navigation state (`menu` / `cart` / `status`), category/sub-category/dietary/search filters, and in-progress detail drafts in `sessionStorage` so browser reloads restore the active view and server/static cart cleanly instead of resetting through the welcome splash.
    - Added `You May Also Like` related food recommendations in `.detail-right` derived strictly from verified menu categories, subcategories, dietary compatibility, and badges.
  - **Unavailable Item & Quantity Safety (`server/stores/memoryStore.js`, `server/stores/supabaseStore.js`, `src/api/staticStore.js`, `src/App.jsx`, `tests/api.test.mjs`):**
    - Returned unavailable menu items in `getMenu()` with `available: false` so the frontend renders them clearly as `Unavailable` with disabled actions, while backend stores and `staticStore.js` reject cart/order mutations with `409 ITEM_UNAVAILABLE`.
    - Guarded frontend `add`, `remove`, and `updateLineItem` calls against rapid concurrent clicks (`pendingItemIds`) and enforced `1..99` quantity stepper bounds plus smooth scroll-to-missing required customization groups.
- **Files Affected:** `server/validation.js`, `server/stores/memoryStore.js`, `server/stores/supabaseStore.js`, `src/api/staticStore.js`, `src/App.jsx`, `src/App.css`, `tests/api.test.mjs`, `DEVELOPMENT_LOG.md`.
- **Why Necessary:** Elevate responsiveness, interaction feedback, state persistence, and discovery depth without altering the client-approved visual design.
- **Tests & Verification:**
  - `agy-node.cmd --test tests\api.test.mjs`: **5/5 passing** (`0` failed, `0` skipped), including multi-term dietary+ingredient search and `409 ITEM_UNAVAILABLE` verification on unavailable dishes.
  - `oxlint`: **0 warnings, 0 errors** across 14 files.
  - `vite build`: Succeeded cleanly (`76 modules transformed` in `426ms`; `index-DWeG-SII.css`, `index-CJKXkybQ.js`).
  - Live browser E2E verification (`http://localhost:3195` on desktop `1440×900` and mobile `390×844`): Verified Welcome → Order → all 4 category pills + 3 Mains subcategories → `Vegan` + `"avocado "` combined search → Menu scroll restoration (`scrollY = 1542.4` preserved on Back) → *Avocado on Toast* customization & quantity stepper (`₹915` → `₹1830` ×2) → `Added Avocado on Toast to order` toast & live cart badge → `"You May Also Like"` detail navigation → `Your Cart` reload persistence (`page.reload()` stayed on Cart with `₹1830`) → Mobile 1-column layout, mobile search, and `0` horizontal overflow with `0` console errors and `0` failed requests across 50 network calls.
- **Status:** Completed locally (`483950c` on `feature/order-tracking-cancellation`).

---

### Stage 8 — Order Summary Pricing, Live Tracking, Cancellation Flows & Ready for Table
- **Date:** `2027-01-01`
- **Branch:** `feature/order-tracking-cancellation` (with `main` preserved untouched at `6027ea7` and pre-branch backup at `E:\Projects\RestaurantApp\restaurant-app-backup-pre-order-tracking`)
- **What Was Done:**
  - **1. Order Summary Pricing Breakdown (`67fa301`):**
    - Added centralized promo validation & 5% GST tax calculations (`TAX_RATE = 0.05`, `PROMO_CODES`: `HARVEST15` 15% off, `FORAGE10` 10% off) in `server/validation.js` (`normalizePromoCode`, `calculateOrderPricing`).
    - Added `POST /api/cart/promo` and `DELETE /api/cart/promo` endpoints across `MemoryStore`, `SupabaseStore`, `server/app.js`, `src/api/client.js`, and `src/api/staticStore.js`, plus additive columns on `customer_sessions` / `orders` and updated `place_order_from_cart` RPC in `supabase/schema.sql`.
    - Upgraded `Your Order` (`cart`) screen in `src/App.jsx` & `src/App.css` with editable Order Name, Promo code apply/remove cards, `Subtotal`, `Promo Discount`, `GST (5%)`, `Total`, and savings badge.
  - **2. Live Order Tracking (`776f56a`):**
    - Extended order & order-item models with `itemStatus` (`queued`, `preparing`, `ready`, `cancelled`), `tableNumber`, `estimatedPrepMinutes`, `kitchenDelay`, `serverNotified`, and stage timestamps (`receivedAt`, `preparingAt`, `readyAt`, `cancelledAt`) plus `PATCH /api/orders/:orderId/kitchen` across all stores.
    - Upgraded `Tracking` (`status`) view in `src/App.jsx` with chef preparation visual, dynamic ETA, 3-step vertical progress tracker (`Order Received` → `Preparing` → `Ready for Table`), optional Extended Prep notice, itemized kitchen status badges, `Contact Server`, and collapsible `Kitchen Status Controls (Live Demo)`.
  - **3. Order Cancellation — Full Cancellation (`7f5435b`):**
    - Added `POST /api/orders/:orderId/cancel` and interactive confirmation modal → `"Requesting cancellation..."` state → `Order Cancelled` summary & calculated refund breakdown (explicitly labeled as calculated refund summary pending staff settlement, with no payment gateway execution claims).
  - **4. Partial Cancellation (`dc3c3f7`):**
    - Added shared `evaluatePartialOrFullCancellation()` helper in `server/validation.js` to cancel remaining `queued` items while keeping `preparing` items, recalculating remaining `subtotal`, `discountAmount`, `taxAmount`, `totalAmount`, and accumulated `refundAmount` across `MemoryStore`, `SupabaseStore`, and `staticStore.js`.
    - Added `Partial Cancellation Update` modal showing cancelled vs. preparing items, original total, calculated refund, and updated remaining total.
  - **5. Cancellation Unavailable (`5079c61`):**
    - Handled Scenario C cleanly when all active items are already in preparation (`outcome: 'unavailable'`), displaying `Cancellation Unavailable`, in-preparation item badges, optional server-assistance action, and `Back to Order Tracking`.
  - **6. Ready for Table Functionality (`e2c6403`):**
    - Added prominent `READY FOR TABLE` confirmation banner displaying Order number, table/counter assignment, `Confirm Received at Table` completion button, toast alert on 5s poll transition, and cancellation lock (`409 CANCELLATION_UNAVAILABLE` on backend + hidden `Cancel Order` button on frontend).
- **Files Affected:** `server/validation.js`, `server/app.js`, `server/stores/memoryStore.js`, `server/stores/supabaseStore.js`, `supabase/schema.sql`, `src/api/client.js`, `src/api/staticStore.js`, `src/App.jsx`, `src/App.css`, `tests/api.test.mjs`, `DEVELOPMENT_LOG.md`.
- **Why Necessary:** Deliver a complete, synchronized restaurant ordering lifecycle covering promo/GST checkout math, live kitchen tracking, realistic item-level cancellation outcomes, and Ready for Table notifications while preserving Forage & Leaf styling.
- **Tests & Verification:**
  - `agy-node.cmd --test tests\api.test.mjs`: **5/5 passing** (`0` failed, `0` skipped), covering promo codes, 5% GST, kitchen progression, Scenario A full cancel, Scenario B partial cancel recalculation, Scenario C unavailable cancel, `Ready for Table` `409` cancellation lock, and `staticStore` parity.
  - `oxlint`: **0 warnings, 0 errors** across 14 files.
  - `vite build`: Succeeded cleanly (`76 modules transformed` in `702ms`).
  - Live E2E Browser Verification (`http://localhost:3194` on desktop `1440×900` & mobile `390×844`): Verified Subtotal/Promo/GST breakdown (`HARVEST15` `₹896.96`), `Place Order` → Tracking, Full Cancellation + reload persistence (`Order FL-1001`), Partial Cancellation (`Order FL-1002` recalculated from `₹1055.25` to `₹435.75`, refund `₹619.50`), Cancellation Unavailable → `Back to Order Tracking`, `Ready for Table` confirmation & disabled cancellation, and mobile `390×844` layout with `0` horizontal overflow, `0` console errors, and `0` failed requests across 50 network calls.
- **Status:** Completed locally on branch `feature/order-tracking-cancellation` (not pushed to GitHub; `main` untouched at `6027ea7`).

---

### Stage 7 — AI Tooling, Dependencies, Methodology & Prompt History Documentation
- **Date:** `2027-01-01`
- **What Was Done:**
  - Expanded Section 2 (`Technology Stack, Tooling, Dependencies & Methodology`) with dedicated subsections covering:
    - **2A:** AI assistant (**Antigravity** by Google DeepMind), **Antigravity IDE**, Windows PowerShell terminal, Node.js/npm runtime, headless Browser Subagent verification, Git/GitHub, and GitHub Actions → GitHub Pages CI/CD steps.
    - **2B:** Full package inventory from `package.json` (`dependencies`, `devDependencies`) plus Node/browser built-in APIs, Google Fonts, and Wikimedia Commons attribution records.
    - **2C:** Sequential 6-step engineering methodology practiced across the project.
    - **2D:** Technical, chronological summary of all user/engineering prompts from initial audit through documentation expansion (without verbatim copy-pasting).
- **Files Affected:** `DEVELOPMENT_LOG.md`.
- **Why Necessary:** Provide transparent, management-ready engineering documentation detailing AI usage, development tools, dependencies, workflow methods, and prompt evolution alongside implementation records.
- **Tests & Verification:** Documentation-only update; no application code modified (previous code verified via `5/5` tests passing, `0` oxlint warnings/errors, and Vite build).
- **Status:** Completed locally (`483950c` on `feature/order-tracking-cancellation`).

---

### Stage 8 — Order Summary Pricing, Live Tracking, Cancellation Flows & Ready for Table
- **Date:** `2027-01-01`
- **Branch:** `feature/order-tracking-cancellation` (with `main` preserved untouched at `6027ea7` and pre-branch backup at `E:\Projects\RestaurantApp\restaurant-app-backup-pre-order-tracking`)
- **What Was Done:**
  - **1. Order Summary Pricing Breakdown (`67fa301`):**
    - Added centralized promo validation & 5% GST tax calculations (`TAX_RATE = 0.05`, `PROMO_CODES`: `HARVEST15` 15% off, `FORAGE10` 10% off) in `server/validation.js` (`normalizePromoCode`, `calculateOrderPricing`).
    - Added `POST /api/cart/promo` and `DELETE /api/cart/promo` endpoints across `MemoryStore`, `SupabaseStore`, `server/app.js`, `src/api/client.js`, and `src/api/staticStore.js`, plus additive columns on `customer_sessions` / `orders` and updated `place_order_from_cart` RPC in `supabase/schema.sql`.
    - Upgraded `Your Order` (`cart`) screen in `src/App.jsx` & `src/App.css` with editable Order Name, Promo code apply/remove cards, `Subtotal`, `Promo Discount`, `GST (5%)`, `Total`, and savings badge.
  - **2. Live Order Tracking (`776f56a`):**
    - Extended order & order-item models with `itemStatus` (`queued`, `preparing`, `ready`, `cancelled`), `tableNumber`, `estimatedPrepMinutes`, `kitchenDelay`, `serverNotified`, and stage timestamps (`receivedAt`, `preparingAt`, `readyAt`, `cancelledAt`) plus `PATCH /api/orders/:orderId/kitchen` across all stores.
    - Upgraded `Tracking` (`status`) view in `src/App.jsx` with chef preparation visual, dynamic ETA, 3-step vertical progress tracker (`Order Received` → `Preparing` → `Ready for Table`), optional Extended Prep notice, itemized kitchen status badges, `Contact Server`, and collapsible `Kitchen Status Controls (Live Demo)`.
  - **3. Order Cancellation — Full Cancellation (`7f5435b`):**
    - Added `POST /api/orders/:orderId/cancel` and interactive confirmation modal → `"Requesting cancellation..."` state → `Order Cancelled` summary & calculated refund breakdown (explicitly labeled as calculated refund summary pending staff settlement, with no payment gateway execution claims).
  - **4. Partial Cancellation (`dc3c3f7`):**
    - Added shared `evaluatePartialOrFullCancellation()` helper in `server/validation.js` to cancel remaining `queued` items while keeping `preparing` items, recalculating remaining `subtotal`, `discountAmount`, `taxAmount`, `totalAmount`, and accumulated `refundAmount` across `MemoryStore`, `SupabaseStore`, and `staticStore.js`.
    - Added `Partial Cancellation Update` modal showing cancelled vs. preparing items, original total, calculated refund, and updated remaining total.
  - **5. Cancellation Unavailable (`5079c61`):**
    - Handled Scenario C cleanly when all active items are already in preparation (`outcome: 'unavailable'`), displaying `Cancellation Unavailable`, in-preparation item badges, optional server-assistance action, and `Back to Order Tracking`.
  - **6. Ready for Table Functionality (`e2c6403`):**
    - Added prominent `READY FOR TABLE` confirmation banner displaying Order number, table/counter assignment, `Confirm Received at Table` completion button, toast alert on 5s poll transition, and cancellation lock (`409 CANCELLATION_UNAVAILABLE` on backend + hidden `Cancel Order` button on frontend).
- **Files Affected:** `server/validation.js`, `server/app.js`, `server/stores/memoryStore.js`, `server/stores/supabaseStore.js`, `supabase/schema.sql`, `src/api/client.js`, `src/api/staticStore.js`, `src/App.jsx`, `src/App.css`, `tests/api.test.mjs`, `DEVELOPMENT_LOG.md`.
- **Why Necessary:** Deliver a complete, synchronized restaurant ordering lifecycle covering promo/GST checkout math, live kitchen tracking, realistic item-level cancellation outcomes, and Ready for Table notifications while preserving Forage & Leaf styling.
- **Tests & Verification:**
  - `agy-node.cmd --test tests\api.test.mjs`: **5/5 passing** (`0` failed, `0` skipped), covering promo codes, 5% GST, kitchen progression, Scenario A full cancel, Scenario B partial cancel recalculation, Scenario C unavailable cancel, `Ready for Table` `409` cancellation lock, and `staticStore` parity.
  - `oxlint`: **0 warnings, 0 errors** across 14 files.
  - `vite build`: Succeeded cleanly (`76 modules transformed` in `702ms`).
  - Live E2E Browser Verification (`http://localhost:3194` on desktop `1440×900` & mobile `390×844`): Verified Subtotal/Promo/GST breakdown (`HARVEST15` `₹896.96`), `Place Order` → Tracking, Full Cancellation + reload persistence (`Order FL-1001`), Partial Cancellation (`Order FL-1002` recalculated from `₹1055.25` to `₹435.75`, refund `₹619.50`), Cancellation Unavailable → `Back to Order Tracking`, `Ready for Table` confirmation & disabled cancellation, and mobile `390×844` layout with `0` horizontal overflow, `0` console errors, and `0` failed requests across 50 network calls.
- **Status:** Completed locally on branch `feature/order-tracking-cancellation` (not pushed to GitHub; `main` untouched at `6027ea7`).

---

## 5. Completed Features

- **Automated Splash & Session Setup:** 2.4s `welcome` screen → `order` screen capturing optional customer name and `Dine-in` / `Takeaway` mode, persisted to server/localStorage (`forage_leaf_session_id`).
- **Curated 18-Dish Cafe Menu (INR `₹`):**
  - **Starters (3):** *Hummus* (`₹415`), *Za'atar Labneh with Smoky Jalapeno Relish* (`₹415`), *Truffle Fries* (`₹590`).
  - **Mains (9):**
    - *Breakfast & Eggs (5):* *Turkish Eggs* (`₹580`, Non-Veg), *Shakshouka Eggs* (`₹670`, Non-Veg), *Emmenthal Truffle Scrambled Eggs* (`₹670`, Non-Veg), *Avocado on Toast* (`₹730`), *Bagel and Cream Cheese* (`₹505`).
    - *Sandwiches & Burgers (3):* *Truffle Burrata Sandwich* (`₹740`), *Warm Lebanese Sandwich* (`₹590`), *Black Bean Burger* (`₹645`).
    - *Pasta & Bowls (1):* *Spaghetti Pangrattato with Burrata* (`₹875`).
  - **Drinks (3):** *Coconut Iced Latte* (`₹350`), *Matcha Latte* (`₹405`), *The Daily Green Smoothie* (`₹515`).
  - **Dessert (3):** *Warm Gooey Chocolate Cake* (`₹540`), *Drunken Tiramisu* (`₹535`), *Burnt Basque Cheesecake* (`₹385`).
- **Menu Search & Multi-Level Filtering (Screen 1):**
  - Search pill topbar with live query filtering, clear (`×`), and `Cancel` button.
  - Sticky category strip (`All`, `Starters`, `Mains`, `Drinks`, `Dessert`) + dynamic `Mains` subcategory pills.
  - Results status row (`X dishes found for "..."` + `FILTERED` badge).
  - Quick `ADD` / `Stepper` controls right on dish cards.
- **Individual Food Detail & Customizations (Screen 2):**
  - Hero image with overlaid circular `<` back button and `Menu` + search topbar.
  - Overlapping rounded info card with `VEGETARIAN` / `NON-VEGETARIAN` badge, price (`₹`) + `Serves 1`, and detailed description.
  - Horizontal `Featured Ingredients` thumbnail strip (real ingredient photography).
  - `REQUIRED` single-select radio choice cards (auto-defaulting first option, enforcing selection).
  - `Optional` multi-select checkbox add-on cards with `+₹` deltas.
  - `Special Instructions` textarea (up to 300 chars).
  - Fixed bottom bar with quantity stepper (`1`–`99`) and `Add to Order` button showing live total (`(base + modifiers) × qty`).
- **Cart, Checkout & Order Status:**
  - Per-line-item customized summary (`selectedOptions` + `specialInstructions`) and independent quantity controls (`/api/cart/line-items/:cartItemId`).
  - Transactional order placement (`FL-1001+`) with snapshot preservation and 5-second status polling (`received`, `preparing`, `ready`, `completed`, `cancelled`).
- **Automated GitHub Pages Deployment:** CI linting, testing, static bundling, and deployment to `https://platynotavailable.github.io/restaurant-app/`.

---

## 6. Frontend Development

- **Component Architecture (`src/App.jsx`):** Uses React hooks (`useState`, `useEffect`, `useMemo`, `useCallback`) managing screens (`welcome`, `order`, `menu`, `cart`, `status`, plus `selectedDish` detail view), session restoration, menu loading/retry, and optimistic/server-synced cart actions.
- **Dynamic Asset Bundling:** `import.meta.glob('./assets/food/*.jpg', { eager: true, import: 'default' })` and `./assets/ingredients/*.jpg` automatically resolve `imageKey` values in Vite builds without manual per-image import lists.
- **Formatting & Utilities:** `formatInr()` formats integer amounts cleanly (`₹730`) and decimals to 2 places; `buildDefaultSelections()` pre-populates required single-choice options upon opening dish detail.
- **API Abstraction (`src/api/client.js` & `src/api/staticStore.js`):** Clean `ApiError` class and unified interface supporting both HTTP `fetch` and `localStorage` fallback seamlessly.

---

## 7. Backend Development

- **Server Entry & Configuration (`server/index.js`, `server/config.js`):** Reads `.env` via `dotenv`, enforces paired `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` and `REQUIRE_SUPABASE=true` guard, and falls back to `MemoryStore` for local testing when Supabase credentials are absent.
- **Express App (`server/app.js`):**
  - Dynamic CORS policy on `/api` supporting self-origin and `CORS_ORIGIN` whitelist.
  - `64kb` JSON body parser, `asyncHandler` wrapper, structured JSON `404` on unknown `/api/*` routes, production static serving when `dist/index.html` exists, and centralized error handler translating `HttpError` and malformed JSON (`INVALID_JSON`).
- **Validation Layer (`server/validation.js`):** Strict checks for UUIDs, positive integer IDs (`menuItemId`, `cartItemId`), `customerName` (max 80 chars), `orderType` (`Dine-in` / `Takeaway`), `quantity` (`1..99`, optional `0`), `status`, `specialInstructions` (max 300 chars), and `resolveCartCustomization()` (rejects unknown groups/options, enforces required choices, computes authoritative price deltas, and generates canonical `configKey`).

---

## 8. Database and API Implementations

### PostgreSQL / Supabase Schema (`supabase/schema.sql`)
- **Tables:**
  1. `menu_categories` (`id`, `name`, `slug`, `display_order`, `is_active`, `created_at`)
  2. `menu_subcategories` (`id`, `category_id`, `name`, `slug`, `display_order`, `is_active`, `created_at`)
  3. `menu_items` (`id`, `category_id`, `subcategory_id`, `name`, `description`, `detailed_description`, `serving_info`, `price`, `image_key`, `is_vegetarian`, `is_available`, `display_order`, `dietary_tags` JSONB, `allergens` JSONB, `spice_level`, `prep_time`, `calories`, `menu_badges` JSONB, `chef_note`, `featured_ingredients` JSONB, `customization_groups` JSONB)
  4. `customer_sessions` (`id` UUID, `customer_name`, `order_type`, `promo_code`, `created_at`, `updated_at`, `last_active_at`)
  5. `cart_items` (`id`, `session_id`, `menu_item_id`, `config_key`, `selected_options` JSONB, `special_instructions`, `quantity`, `UNIQUE (session_id, menu_item_id, config_key)`)
  6. `orders` (`id` UUID, `order_number` via `order_number_seq` `FL-1001+`, `session_id`, `customer_name`, `order_type`, `status`, `item_count`, `subtotal`, `promo_code`, `discount_amount`, `tax_rate`, `tax_amount`, `total_amount`, `table_number`, `estimated_prep_minutes`, `kitchen_delay`, `server_notified`, `cancellation_outcome`, `refund_amount`, `received_at`, `preparing_at`, `ready_at`, `cancelled_at`)
  7. `order_items` (`id`, `order_id`, `menu_item_id`, `item_name`, `unit_price`, `quantity`, `line_total`, `is_vegetarian`, `item_status`, `selected_options` JSONB, `special_instructions`)
- **Database Logic & Security:** `set_updated_at()` triggers on mutable tables, atomic `place_order_from_cart(UUID, TEXT, TEXT)` `SECURITY DEFINER` RPC calculating option deltas, promo discounts (`HARVEST15`, `FORAGE10`), and 5% GST directly in PostgreSQL, and Row Level Security enabled on all 7 tables (public `SELECT` allowed only on menu tables; sessions, carts, and orders locked to server `service_role`).

### REST API Endpoints (`server/app.js`)
| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | Service status, `databaseMode`, `supabaseConfigured` |
| `GET` | `/api/menu` | Categories, subcategories map, and filtered items (`category`, `subcategory`, `search`) |
| `GET` | `/api/menu/:id` | Single menu item with full detail metadata |
| `POST` | `/api/sessions` | Create or update customer session (`Dine-in` / `Takeaway`) |
| `GET` / `PATCH` | `/api/sessions/:sessionId` | Retrieve or update customer session |
| `GET` / `DELETE` | `/api/cart` | Retrieve cart pricing breakdown & items, or clear cart |
| `POST` / `DELETE` | `/api/cart/promo` | Apply or remove promo code (`HARVEST15`, `FORAGE10`) with server discount & GST recalculation |
| `POST` | `/api/cart/items` | Add item with optional `selectedOptions` and `specialInstructions` |
| `PATCH` / `DELETE` | `/api/cart/items/:menuItemId` | Update quantity or remove item by `menuItemId` + `configKey` |
| `PATCH` / `DELETE` | `/api/cart/line-items/:cartItemId` | Update quantity or remove specific customized cart row by `id` |
| `PUT` | `/api/cart/line-items/:cartItemId` | Edit customized cart item options, notes, and quantity (merges duplicates cleanly) |
| `POST` / `GET` | `/api/orders` | Place order from cart or list session orders |
| `GET` | `/api/orders/:orderId` | Fetch order (enforces matching `x-session-id` when provided) |
| `PATCH` | `/api/orders/:orderId/status` | Update order fulfillment status |
| `PATCH` | `/api/orders/:orderId/kitchen` | Kitchen progression (`start_item`, `start_all`, `toggle_delay`, `mark_ready`, `notify_server`) |
| `POST` | `/api/orders/:orderId/cancel` | Evaluate and apply Full, Partial, or Unavailable order cancellation |

---

## 9. UI/UX Improvements

- Preserved the existing Forage & Leaf color tokens (`--primary: #003748`, `--surface: #f9f9f8`, `--surface-low: #f3f4f3`, `--surface-high: #e8e8e7`, `--secondary: #944a23`, `--green: #003a17`), `Hanken Grotesk` / `Inter` typography, welcome animation, ordering card, cart/status pages, and `BottomNav`.
- Upgraded Menu browsing (`Screen 1`) with an inline pill search header + `Cancel` button, `FILTERED` counter bar, and full-card tap targets into dish details.
- Upgraded Dish Detail (`Screen 2`) with a floating translucent `<` back button over a full-bleed hero image, overlapping rounded info sheet, scrollable real-photo `Featured Ingredients` tiles, clear `REQUIRED` radio option cards vs. `Optional` checkbox add-on cards with `+₹` prices, a rounded `Special Instructions` input, and a pinned bottom action bar displaying live unit-plus-modifier totals.
- Enhanced Cart rows minimally to list selected options and special instructions beneath item names without altering the existing cart layout.
- Scaled the desktop and laptop experience via `--container-max` breakpoints (`min(86vw, 1920px)` on `>= 1400px` desktop, `min(88vw, 1320px)` on `1024px–1399px` laptop, `92vw` on `700px–1023px` tablet), upgrading `.dish-list` to 4 / 3 / 2 / 1 equal-height columns, aligning `.topbar-inner` + inline `.desktop-search-pill` + `.menu-toolbar`, centering the floating `.bottom-nav` / `.detail-bottom-bar` dock, and adding a sticky 2-column `.detail-layout` on wide viewports while keeping mobile intact.
- Added design-preserving motion & UX polish (`2026-12-24`): smooth card hover lift & image zoom, category filter fade transitions, 6-card skeleton menu loader, quantity pop & cart badge pulse animations, floating add/update toast, smooth detail open/close animations, Menu scroll-position restoration, reload persistence via `sessionStorage`, `You May Also Like` recommendations, and clear `Unavailable` state handling.
- Added Order Summary, Live Tracking, Cancellation Scenarios & Ready for Table UX (`2027-01-01`): `Your Order` promo/GST breakdown cards, 3-step live kitchen tracker with ETA & chef visual, confirmation/requesting/result bottom sheets for Full/Partial/Unavailable cancellations, calculated refund breakdown summaries, and prominent green `Ready for Table` banner matching Forage & Leaf tokens.

---

## 10. Bug Fixes and Testing

### Notable Fixes Resolved During Development
- **GitHub Pages Blank Page Resolution (`1850c36` + Settings):** Fixed unbuilt root `index.html` (`/src/main.jsx`) and subpath asset resolution (`/restaurant-app/`) by introducing `VITE_BASE_PATH`, `%BASE_URL%favicon.svg`, `VITE_STATIC_MODE` client store, and switching GitHub Pages source to GitHub Actions.
- **Line-Item Collision Prevention:** Replaced `UNIQUE (session_id, menu_item_id)` with `(session_id, menu_item_id, config_key)` and added `/api/cart/line-items/:cartItemId` (`PATCH`, `PUT`, `DELETE`) so multiple customizations of the same dish coexist in the cart and can be edited without breaking legacy `/api/cart/items/:menuItemId` callers.
- **Screen-Transition Scroll & Reload Handling (`src/App.jsx`):** Initially reset `window.scrollTo(0, 0)` on every transition (`9489b88`), then upgraded (`2026-12-24`) to preserve and restore Menu scroll offset (`menuScrollYRef`) when returning from Dish Detail while resetting to `(0, 0)` on all other screen changes, plus saving active view/filters/draft detail in `sessionStorage` to survive page refreshes without restarting at the Welcome splash.

### Verification Results Recorded (`2026-12-13`, `2026-12-16`, `2026-12-24` & `2027-01-01`)
- **Automated Tests (`tests/api.test.mjs`):** **5/5 passing** (`0` failed, `0` skipped):
  1. `exports SupabaseStore class cleanly`
  2. `returns health check metadata`
  3. `retrieves menu categories, subcategories, detail metadata, and filtered items` (includes multi-term dietary/ingredient search & `409 ITEM_UNAVAILABLE` check on unavailable items)
  4. `validates and persists customer sessions, cart customizations, and order placement` (includes promo discounts, 5% GST, kitchen item progression, Full/Partial/Unavailable cancellations, `Ready for Table` `409` cancellation lock, `MISSING_REQUIRED_OPTION`, `MAX_SELECTION_EXCEEDED`, `PUT /api/cart/line-items/:cartItemId`, and order snapshots)
  5. `supports static fallback mode using localStorage for GitHub Pages hosting` (includes `staticUpdateCartLineItem`, promo codes, partial/unavailable cancel, and `mark_ready`)
- **Linter (`oxlint`):** **0 warnings, 0 errors** across 14 files.
- **Production Builds (`vite build`):** Built cleanly (76 modules).
- **Live Browser Checks:** Verified locally across `http://localhost:3199` (`2026-12-13`), `http://localhost:3198` (`2026-12-16`), `http://localhost:3197` (multi-viewport desktop/laptop/tablet/mobile layout check), `http://localhost:3195` (`2026-12-24`), and `http://localhost:3194` (`2027-01-01`: `Your Order` promo/GST pricing, Live Order Tracking, Scenario A Full Cancel + reload persistence, Scenario B Partial Cancel recalculation, Scenario C Unavailable Cancel -> Back to Tracking, `Ready for Table` confirmation & disabled cancel button, and mobile `390×844` layout with `0` console errors across 50 requests); verified GitHub Pages deployment (`https://platynotavailable.github.io/restaurant-app/`).

---

## 11. Current Project Status

- **Repository:** `https://github.com/platynotavailable/restaurant-app` (`main` untouched at `6027ea7`; `feature/order-tracking-cancellation` contains Stages 5–8 across clean incremental commits awaiting push/merge approval).
- **Static Live Preview:** Active at `https://platynotavailable.github.io/restaurant-app/` via GitHub Actions (`Deploy to GitHub Pages`, currently serving `main` at `6027ea7`).
- **Backend / Database Readiness:** Code and SQL migrations/seeds (`supabase/schema.sql`) are complete and verified against `MemoryStore` and `staticStore`; `.env` is intentionally unconfigured locally (`memory-fallback` mode).

---

## 12. Pending Tasks and Future Improvements

- **Live Supabase Provisioning & Schema Migration:** Apply the additive columns and updated `place_order_from_cart` RPC in `supabase/schema.sql` + `supabase/seed.sql` to a live Supabase project and configure `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `REQUIRE_SUPABASE=true` (note: `SupabaseStore` has not yet been integration-tested against a live hosted Supabase instance).
- **Real Payment & Refund Gateway Integration:** Refund amounts in cancellation flows are calculated transparently from order pricing data; integrate a real payment provider (e.g., Razorpay/Stripe) before triggering automated bank/card refunds.
- **Public Full-Stack Backend Hosting:** Deploy the Express server (`npm run build && npm start`) to a Node host (e.g., Render, Railway, or Fly.io) if real server-side sessions and shared multi-device order persistence are required in production.
- **Kitchen / Staff Order Management UI:** `PATCH /api/orders/:orderId/status` is implemented on the backend, but no staff/admin interface exists yet to transition orders (`received` → `preparing` → `ready` → `completed`).
- **Automated Frontend UI / E2E Tests:** Add automated browser/component tests (e.g., Vitest + Testing Library or Playwright) to CI alongside `tests/api.test.mjs`.
- **Image Asset Optimization:** Convert/compress high-resolution JPEGs in `src/assets/food/` (e.g., `welcome-hero.jpg` ~904 KB, `order-hero.jpg` ~699 KB, `truffle-eggs-bagel.jpg` ~488 KB) to WebP/optimized sizes for faster mobile loading.
- **Branding Alignment Review:** Confirm whether existing `Forage & Leaf` copy (`index.html`, welcome screen, order screen) should remain as-is or be updated when moving from cafe menu integration to final client handoff.

---

## Maintenance & Logging Protocol (For All Future Updates)

For every future feature, component change, bug fix, or configuration update in this repository:
1. Append a **new dated entry** under **Section 4 (Development History)**—never overwrite prior entries.
2. Document: **Date**, **Summary of changes**, **Exact files modified/created**, **Purpose / rationale**, **Tests & checks run (with pass/fail results)**, and **Status / any pending or incomplete items**.
3. Update **Sections 5–12** as needed so current status and pending tasks always reflect reality.
4. Never mark an incomplete or unverified feature as completed.
