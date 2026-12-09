# QueryCart: AI Sales Analyst

QueryCart is a natural-language business intelligence and Text-to-SQL analyst built with Python 3.11+, Streamlit, SQLite, SQLAlchemy, `sqlglot`, Plotly, and `pytest`. Users ask e-commerce questions in plain English and receive validated read-only SQL, tabular results, interactive charts, and data-grounded insights across a synthetic 2-year retail dataset.

## User Review & Critical Decisions

> [!IMPORTANT]
> The plan reflects your confirmed setup choices. Approve to begin building Module 1 step by step, with a confirmation pause and verification steps after each module.

- **Confirmed LLM Strategy**: Swappable provider adapter driven by `.env` supporting Google Gemini (`gemini-4-hydrogen` default), OpenAI, and local Ollama models behind one unified interface.
- **Confirmed Workspace Workflow**: Build all Python modules, tests, and Streamlit views directly in this workspace, one module at a time with complete runnable code, plain-English explanations, and `pytest` / CLI test steps before continuing.
- **Confirmed Visual Style**: Clean light BI analytics workspace with high-contrast slate typography, tabular numeric alignment, and zero-clutter single-elevation layout.

---

## 1. Overview & Core Concept

- **What It Does**: Translates plain-English business questions into safe, single-statement SQLite `SELECT` queries, executes them with strict row/timeout guardrails, auto-retries errors, visualizes results with Plotly, and explains findings strictly from returned data.
- **Target Audience / Persona**: Business analysts, product managers, and founders who need fast answers from transactional retail data without writing multi-table joins manually, plus technical reviewers evaluating production Text-to-SQL engineering.
- **Key Value**: Combines deterministic SQL safety (`sqlglot` AST parsing + read-only SQLite URI mode), semantic grounding (business glossary + selective schema/few-shot retrieval), and measurable accuracy via an automated 50-question evaluation harness.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Ask & Analyze Flow (Core Workbench)**: User types a business question (or picks a sample/favorite question) -> optional ambiguity check asks a quick clarifying question if needed -> QueryCart retrieves relevant tables, business definitions, and similar SQL examples -> generates SQL -> validates AST safety -> executes against read-only SQLite -> displays collapsible SQL, formatted results table, auto-selected Plotly chart, plain-English summary, and thumbs up/down feedback.
2. **Follow-Up & SQL Editing Flow**: User asks a refinement (e.g., *"now only for last month"*) using conversation memory, or edits the generated SQL directly in the editor and re-runs it through the exact same `sqlglot` safety validator.
3. **Explore & Self-Serve Flow**: Dedicated workspace views for the Executive KPI Dashboard (revenue, orders, AOV, return rate), interactive Schema & Relationship Explorer, Query History & Saved Favorites, CSV Upload & Q&A sandbox, and the Evaluation & Telemetry Monitor.
4. **Export Flow**: One-click export of any query result to CSV, formatted Excel workbook, or executive PDF report containing the question, SQL, chart/table summary, and insight.

### Visual Identity & Theme

- **Aesthetic Direction**: Clean light BI analytics workspace inspired by modern analytical notebooks—crisp white surfaces, hairline structural borders, and generous breathing room without heavy drop shadows or decorative clutter.
- **Color Palette & Mood (60-30-10)**:
  - **60% Dominant Neutral Canvas**: Crisp white (`#FFFFFF`) and soft cool alabaster (`#F8FAFC`) workspace background.
  - **30% Structural Surfaces**: Hairline slate borders (`#E2E8F0`), subtle surface panels (`#F1F5F9`), and high-contrast slate text (`#0F172A` primary, `#475569` secondary).
  - **10% Accent Budget**: Deep indigo-blue (`#2563EB`) strictly for primary actions, active navigation states, and key chart series; semantic state colors paired with explicit text labels (`#16A34A` valid/pass, `#D97706` retry/warning, `#DC2626` blocked/error).
- **Typography & Hierarchy**: `Plus Jakarta Sans` for clean headings and navigation labels, paired with `DM Sans` for readable prose/insights and `JetBrains Mono` with `tabular-nums` for SQL code blocks, KPI counters, timestamps, and numeric table columns.
- **Component Styling & Layout**: Fixed left sidebar (`260px`) for navigation, active data source toggle (Retail DB vs. Uploaded CSV), LLM provider indicator, and quick sample questions; single-elevation flat containers (`1px` border, no nested card-within-card stacks); compact tabular result grids with right-aligned numbers.
- **Interactive Feedback**: Clear inline validation banners when unsafe SQL is blocked, step-by-step retry notice when auto-repair triggers, empty-state guidance on first launch, and non-blocking confirmation feedback on save/export/thumbs vote.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: `sqlglot` AST Validation + SQLite Read-Only URI**
  - *Chosen Approach*: Parse every generated or user-edited query with `sqlglot` (SQLite dialect) to verify exactly one `SELECT` / `WITH ... SELECT` AST node, enforce an explicit table allow-list, reject forbidden statements/functions/comments, and inject/cap `LIMIT` before opening SQLite in `?mode=ro` URI mode with a wall-clock timeout.
  - *Why*: Regex blocklists are trivially bypassed by SQL injection or nested subqueries; AST inspection plus OS/driver read-only enforcement provides defense-in-depth.
  - *Alternatives Considered*: Regex filtering alone (unsafe) or separate database user roles (not supported natively in file-based SQLite).

- **Decision 2: Swappable Provider Adapter with Free Local Fallback**
  - *Chosen Approach*: Define an abstract `LLMProvider` interface returning text plus standardized token/latency metadata, implemented for Gemini (`google-genai`, default `gemini-4-hydrogen`), OpenAI, and local Ollama HTTP API, selected purely via `.env`.
  - *Why*: Lets evaluators test with zero API cost locally via Ollama or fast cloud inference via Gemini without changing application logic.
  - *Alternatives Considered*: Hardcoding LangChain wrappers (adds heavy dependency overhead and obscures prompt/token accounting for Phase 4 metrics).

- **Decision 3: Deterministic Seeded Retail Dataset + Sandboxed CSV Uploads**
  - *Chosen Approach*: Generate 1,000 customers, 200 products, and 10,000 orders over 24 months using `Faker` + `random`/`numpy` with a fixed seed, injecting realistic Q4/holiday seasonality, category price bands, and repeat-buyer behavior. User-uploaded CSVs load into an isolated temporary/session SQLite table with dynamic schema inspection rather than mixing into the core retail database.
  - *Why*: Fixed-seed generation ensures the 50 Phase 4 benchmark SQL queries produce stable, reproducible ground-truth results while keeping uploaded CSVs isolated from core tables.
  - *Alternatives Considered*: Live random seeding on every start (breaks benchmark reproducibility) or querying pandas directly with `eval()` (unsafe code execution risk).

- **Decision 4: Mentorship Delivery & Phase Checkpoints**
  - *Chosen Approach*: Build in 4 phases, one self-contained module at a time, explaining each module in plain English with runnable `pytest` / CLI checks and waiting for confirmation before advancing. Each phase concludes with an integrated working Streamlit app and a suggested Git commit message.
  - *Why*: Keeps every layer—database, guardrails, LLM adapter, smart retrieval, UI, and evaluation—testable in isolation before wiring together.

---

## 4. Technical Architecture & Data Strategy

### System Architecture Diagram

```text
┌───────────────────────────────────────────────────────────────────────────┐
│                   Streamlit Light BI Workspace (UI Layer)                 │
│  [Ask Analyst]  [KPI Overview]  [Schema Graph]  [CSV Studio]  [Eval Hub]  │
└─────────┬──────────────────────────────┬─────────────────────────┬────────┘
          │                              │                         │
          ▼                              ▼                         ▼
┌─────────────────────┐      ┌───────────────────────┐   ┌──────────────────┐
│  Conversation &     │      │  Smart Context Engine │   │  Export & State  │
│  Ambiguity Guard    │─────▶│  - Table Retriever    │   │  - History/Favs  │
│  (Memory + Clarify) │      │  - Few-Shot Matcher   │   │  - Thumbs Votes  │
└─────────┬───────────┘      │  - Business Glossary  │   │  - CSV/XLSX/PDF  │
          │                  └───────────┬───────────┘   └──────────────────┘
          ▼                              │
┌────────────────────────────────────────▼──────────────────────────────────┐
│                     Text-to-SQL Orchestrator & Cache                      │
│  Rate Limiter ─▶ Response Cache ─▶ Swappable LLM Adapter (.env)           │
│  Auto-Retry Loop (<= 2 repairs) ◀─ [Gemini | OpenAI | Ollama]             │
└────────────────────────────────────────┬──────────────────────────────────┘
                                         │
                                         ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                    SQL Safety & Execution Sandbox                         │
│  sqlglot AST Guard (1 SELECT, Table Allow-list, Row Limit)                │
│         │                                                                 │
│         ▼                                                                 │
│  SQLAlchemy + SQLite Read-Only URI (?mode=ro) + Query Timeout             │
└─────────┬──────────────────────────────────────────────┬──────────────────┘
          │                                              │
          ▼                                              ▼
┌───────────────────────────┐                ┌──────────────────────────────┐
│  Core Retail SQLite DB    │                │  App Telemetry & Eval Store  │
│  12 Seeded Tables (2 yrs) │                │  Logs, Metrics, 50-Q Suite   │
│  + Isolated CSV Sandbox   │                │  (Accuracy, Latency, Tokens) │
└───────────────────────────┘                └──────────────────────────────┘
```

### Data Model & Seeding Strategy

- **12 Core E-Commerce Tables**:
  - *Catalog & Supply*: `categories`, `suppliers`, `products` (200 rows), `inventory` (stock levels & reorder thresholds).
  - *Customers & Growth*: `customers` (1,000 rows with signup cohorts and segments), `coupons` (discount rules & validity windows), `reviews` (ratings tied to purchased products).
  - *Transactions & Fulfillment*: `orders` (10,000 rows spanning 24 months with holiday peaks and repeat buyers), `order_items` (line-level quantity & unit price), `payments` (method & status), `shipments` (carrier, shipped/delivered timestamps), `returns` (reason codes, refund amounts, and dates).
- **Business Glossary Grounding**: Canonical SQL definitions injected into context for key metrics—for example, *Net Revenue* (completed/paid order items minus refunded returns), *Active Customer* (placed at least one non-cancelled order in the window), and *Return Rate* (returned orders or items divided by fulfilled orders/items).

### Interactive Component & Module Build Roadmap

- **Phase 1 — Core Foundation**:
  - Module 1: Project configuration, `.env` schema, structured logging, and swappable LLM adapter (`Gemini`, `OpenAI`, `Ollama`).
  - Module 2: 12-table SQLAlchemy schema and fixed-seed Faker data generator (1,000 customers, 200 products, 10,000 seasonal orders).
  - Module 3: `sqlglot` AST validator (single `SELECT`, table allow-list, row limit, injection defenses) and read-only SQLite executor with timeout.
  - Module 4: Core Text-to-SQL service with schema/example prompting, 2-attempt auto-retry repair loop, and plain-English result explainer.
  - Module 5: Phase 1 working Streamlit app (question input, SQL viewer, result table, explanation) + unit tests + Git commit message.
- **Phase 2 — Smart Analyst Features**:
  - Module 6: Business glossary store and lightweight semantic/TF-IDF retriever selecting only relevant tables and similar few-shot SQL examples per question.
  - Module 7: Conversation memory (resolving follow-ups like *"now only for last month"*) and ambiguity detector (asking concise clarifying questions before running SQL).
  - Module 8: Automatic Plotly chart selector (bar, line, scatter, KPI/pie based on result shape) and strictly data-grounded insight generator + Phase 2 working app + Git commit message.
- **Phase 3 — Product Features**:
  - Module 9: Executive KPI Dashboard (revenue, orders, AOV, return rate) and interactive Schema Explorer with ER relationship diagram.
  - Module 10: Query history, saved favorites, sample questions, thumbs up/down feedback persistence, and re-validated editable SQL workbench.
  - Module 11: Export engine (CSV, styled Excel, PDF report) and isolated CSV Upload Q&A studio + Phase 3 working app + Git commit message.
- **Phase 4 — Professional Quality & Portfolio Polish**:
  - Module 12: 50-question evaluation suite (easy, medium, hard) scoring result-set equivalence against reference SQL, plus telemetry dashboard (accuracy, latency, token usage, failure taxonomy).
  - Module 13: Response caching, rate limiting, adversarial security tests (SQL injection & prompt injection), Dockerfile, GitHub Actions CI, README with architecture/screenshots/limitations, and secret-safe free deployment guide + final Git commit message.
  - Mentorship Finale: 3 resume bullets grounded strictly in measured evaluation/benchmark results and 10 technical interview questions with model answers.
