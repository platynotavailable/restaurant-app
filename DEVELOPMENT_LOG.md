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

## 2. Technology Stack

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
- **Status:** Completed locally (not pushed to GitHub; awaiting review/approval).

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
  4. `customer_sessions` (`id` UUID, `customer_name`, `order_type`, `created_at`, `updated_at`, `last_active_at`)
  5. `cart_items` (`id`, `session_id`, `menu_item_id`, `config_key`, `selected_options` JSONB, `special_instructions`, `quantity`, `UNIQUE (session_id, menu_item_id, config_key)`)
  6. `orders` (`id` UUID, `order_number` via `order_number_seq` `FL-1001+`, `session_id`, `customer_name`, `order_type`, `status`, `item_count`, `subtotal`, `total_amount`)
  7. `order_items` (`id`, `order_id`, `menu_item_id`, `item_name`, `unit_price`, `quantity`, `line_total`, `is_vegetarian`, `selected_options` JSONB, `special_instructions`)
- **Database Logic & Security:** `set_updated_at()` triggers on mutable tables, atomic `place_order_from_cart(UUID, TEXT, TEXT)` `SECURITY DEFINER` RPC calculating option deltas directly from `cart_items.selected_options`, and Row Level Security enabled on all 7 tables (public `SELECT` allowed only on menu tables; sessions, carts, and orders locked to server `service_role`).

### REST API Endpoints (`server/app.js`)
| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | Service status, `databaseMode`, `supabaseConfigured` |
| `GET` | `/api/menu` | Categories, subcategories map, and filtered items (`category`, `subcategory`, `search`) |
| `GET` | `/api/menu/:id` | Single menu item with full detail metadata |
| `POST` | `/api/sessions` | Create or update customer session (`Dine-in` / `Takeaway`) |
| `GET` / `PATCH` | `/api/sessions/:sessionId` | Retrieve or update customer session |
| `GET` / `DELETE` | `/api/cart` | Retrieve cart summary or clear all session cart items |
| `POST` | `/api/cart/items` | Add item with optional `selectedOptions` and `specialInstructions` |
| `PATCH` / `DELETE` | `/api/cart/items/:menuItemId` | Update quantity or remove item by `menuItemId` + `configKey` |
| `PATCH` / `DELETE` | `/api/cart/line-items/:cartItemId` | Update quantity or remove specific customized cart row by `id` |
| `PUT` | `/api/cart/line-items/:cartItemId` | Edit customized cart item options, notes, and quantity (merges duplicates cleanly) |
| `POST` / `GET` | `/api/orders` | Place order from cart or list session orders |
| `GET` | `/api/orders/:orderId` | Fetch order (enforces matching `x-session-id` when provided) |
| `PATCH` | `/api/orders/:orderId/status` | Update order fulfillment status |

---

## 9. UI/UX Improvements

- Preserved the existing Forage & Leaf color tokens (`--primary: #003748`, `--surface: #f9f9f8`, `--surface-low: #f3f4f3`, `--surface-high: #e8e8e7`, `--secondary: #944a23`, `--green: #003a17`), `Hanken Grotesk` / `Inter` typography, welcome animation, ordering card, cart/status pages, and `BottomNav`.
- Upgraded Menu browsing (`Screen 1`) with an inline pill search header + `Cancel` button, `FILTERED` counter bar, and full-card tap targets into dish details.
- Upgraded Dish Detail (`Screen 2`) with a floating translucent `<` back button over a full-bleed hero image, overlapping rounded info sheet, scrollable real-photo `Featured Ingredients` tiles, clear `REQUIRED` radio option cards vs. `Optional` checkbox add-on cards with `+₹` prices, a rounded `Special Instructions` input, and a pinned bottom action bar displaying live unit-plus-modifier totals.
- Enhanced Cart rows minimally to list selected options and special instructions beneath item names without altering the existing cart layout.

---

## 10. Bug Fixes and Testing

### Notable Fixes Resolved During Development
- **GitHub Pages Blank Page Resolution (`1850c36` + Settings):** Fixed unbuilt root `index.html` (`/src/main.jsx`) and subpath asset resolution (`/restaurant-app/`) by introducing `VITE_BASE_PATH`, `%BASE_URL%favicon.svg`, `VITE_STATIC_MODE` client store, and switching GitHub Pages source to GitHub Actions.
- **Line-Item Collision Prevention:** Replaced `UNIQUE (session_id, menu_item_id)` with `(session_id, menu_item_id, config_key)` and added `/api/cart/line-items/:cartItemId` (`PATCH`, `PUT`, `DELETE`) so multiple customizations of the same dish coexist in the cart and can be edited without breaking legacy `/api/cart/items/:menuItemId` callers.
- **Screen-Transition Scroll Reset (`src/App.jsx`):** Added `window.scrollTo(0, 0)` on `screen` / `selectedDish?.id` changes so navigating from the Order card to Menu never leaves dietary filter pills occluded beneath the sticky topbar.

### Verification Results Recorded (`2026-12-13` & `2026-12-16`)
- **Automated Tests (`tests/api.test.mjs`):** **5/5 passing** (`0` failed, `0` skipped):
  1. `exports SupabaseStore class cleanly`
  2. `returns health check metadata`
  3. `retrieves menu categories, subcategories, detail metadata, and filtered items`
  4. `validates and persists customer sessions, cart customizations, and order placement` (includes `MISSING_REQUIRED_OPTION`, `MAX_SELECTION_EXCEEDED`, `PUT /api/cart/line-items/:cartItemId`, and order snapshots)
  5. `supports static fallback mode using localStorage for GitHub Pages hosting` (includes `staticUpdateCartLineItem`)
- **Linter (`oxlint`):** **0 warnings, 0 errors** across 14 files.
- **Production Builds (`vite build`):** Both static Pages (`/restaurant-app/`, 76 modules) and standard (`/`, 76 modules) built cleanly.
- **Live Browser Checks:** Verified locally (`http://localhost:3199` on `2026-12-13`, `http://localhost:3198` on `2026-12-16`) across Welcome → Order → Dietary Filters (`Vegan` / `All Diets`) → Menu Search (`"Truffle"`) → *Avocado on Toast* expandable sections & 3/3 `Breakfast Sides` limit → Cart → Edit → `Update Item` (`₹2000`) with 0 console or network errors; verified GitHub Pages deployment (`https://platynotavailable.github.io/restaurant-app/`).

---

## 11. Current Project Status

- **Repository:** `https://github.com/platynotavailable/restaurant-app` (`main` branch remote at `9489b88`; Stage 4 enhancements completed locally and awaiting push approval).
- **Static Live Preview:** Active at `https://platynotavailable.github.io/restaurant-app/` via GitHub Actions (`Deploy to GitHub Pages`).
- **Backend / Database Readiness:** Code and SQL migrations/seeds are complete and tested against `MemoryStore` and `staticStore`; `.env` is intentionally unconfigured locally (`memory-fallback` mode).

---

## 12. Pending Tasks and Future Improvements

- **Live Supabase Provisioning:** Configure `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `REQUIRE_SUPABASE=true` on the target host and apply `supabase/schema.sql` + `supabase/seed.sql` to a live Supabase project (note: `SupabaseStore` has not yet been integration-tested against a live hosted Supabase instance).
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
