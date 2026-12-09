# QueryCart: AI Sales Analyst

QueryCart is a Text-to-SQL business intelligence workspace for retail e-commerce analytics. Ask plain-English questions over a realistic 12-table SQLite retail database (or upload your own CSV into an isolated sandbox) and get validated read-only SQL, Plotly visualizations, and data-grounded insights.

---

## Architecture

```text
+-------------------------------------------------------------------------+
|                       Streamlit 5-Page SaaS UI                          |
|  [Ask]   [Dashboard]   [Schema Explorer]   [History]   [Evaluation]     |
+------------------------------------+------------------------------------+
                                     |
                                     v
+-------------------------------------------------------------------------+
|                Text-to-SQL Pipeline (src/agent/pipeline.py)             |
|  1. Prompt-Injection Guard & Ambiguity Clarification Check              |
|  2. TTL Response Cache (cache.py) & Sliding-Window Rate Limiter         |
|  3. Context Retriever: Table Pruning + 1-Hop FK Bridges + Glossary      |
|  4. Auto-Retry Repair Loop (up to 2 SQL error feedback turns)           |
+--------------------+---------------------------------+------------------+
                     |                                 |
                     v                                 v
+------------------------------------+   +--------------------------------+
|     Swappable LLM Adapter          |   |   SQL Safety Sandbox           |
|  - Gemini (gemini-4-hydrogen)      |   |  - sqlglot AST Validation      |
|  - OpenAI (gpt-4o-mini)            |   |    (Single SELECT/CTE, Table   |
|  - Ollama (qwen2.5-coder:7b local) |   |     Allow-list, Limit <= 500)  |
+------------------------------------+   |  - SQLite ?mode=ro Connection  |
                                         |  - Progress-Handler Timeout    |
                                         +---------------+----------------+
                                                         |
                                                         v
                                         +--------------------------------+
                                         | Charts & Export Engine         |
                                         |  - Shape-aware Plotly Charts   |
                                         |  - CSV, Excel (.xlsx), PDF     |
                                         +--------------------------------+
```

---

## Features & Pages

1. **Ask**: Plain-English question box, clickable sample prompts, 3-step progress indicator (`Generating SQL` -> `Validating safety` -> `Running query`), conversation follow-up memory, interactive SQL editor (re-validated before execution), CSV upload Q&A sandbox, and CSV / Excel (`.xlsx`) / PDF downloads.
2. **Dashboard**: Real 30d/90d/365d KPI cards (`Net Revenue`, `Orders`, `Avg Order Value`, `Return Rate`) with period-over-period deltas, daily/monthly revenue trend, top categories, and top products queried directly from SQLite.
3. **Schema Explorer**: Live inspection of all 12 tables, column types, primary/foreign keys, 5-row data previews, and an interactive Plotly ER diagram.
4. **History**: Persistent SQLite history (`data/querycart_state.db`), search, favorites filter, helpful/issue feedback, and one-click rerun.
5. **Evaluation**: 50-question easy/medium/hard benchmark scoring mathematical DataFrame equivalence (rather than fragile SQL string matching) with accuracy, latency, token usage, and failure diagnostics.

---

## Quick Start (Local)

```bash
cd querycart
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

cp .env.example .env
# Edit .env and set GEMINI_API_KEY, OPENAI_API_KEY, or LLM_PROVIDER=ollama

streamlit run app.py
```

On first launch, `ensure_database_ready()` deterministically seeds `data/querycart.db` (`seed=42`) with 12 tables and **50,468 total rows** (`1,000` customers, `200` products across `8` categories and `20` suppliers, `10,000` orders, `17,513` order items, `10,000` payments, `9,496` shipments, `649` returns, `1,370` reviews, `200` inventory rows, `12` coupons).

### Demo Walkthrough
1. Open **Dashboard** to inspect real 90-day metrics (`$214,568` net revenue, `1,378` orders, `$160.53` AOV, `6.46%` return rate) and switch dark/light themes from the sidebar.
2. Open **Schema** to inspect foreign-key edges across all 12 tables on the ER diagram.
3. Open **Ask**, click a sample question (or type a follow-up like *"Now break that down by quarter"*), inspect the **Table / SQL / Explanation** tabs, edit the SQL and click **Run Edited SQL**, or download **Excel / PDF**.
4. Expand **Upload a CSV to query your own dataset** to test an isolated CSV session without modifying the core retail database.

---

## Verification & Evaluation

Run the full automated test suite (covers database seeding, LLM factory/adapters, 23 adversarial SQL & prompt injection vectors, TTL cache, sliding-window rate limiter, exporters, CSV sandbox, all 5 Streamlit pages, and execution of all 50 reference SQL queries):

```bash
pytest -v
```

Current measured suite status: **80 / 80 tests passing** (`pytest`), including all **50 / 50** reference benchmark SQL queries (`15 easy`, `20 medium`, `15 hard`) executing cleanly against `data/querycart.db`.

To measure live LLM Text-to-SQL accuracy against the 50-question benchmark using your configured provider:

```bash
python -m src.eval.runner --limit 50
```

*(Note: Live model accuracy, latency, and token metrics depend on your selected provider/model and are recorded strictly from real runs—no synthetic evaluation numbers are hardcoded.)*

---

## Docker Usage

```bash
cd querycart
docker build -t querycart:latest .
docker run --rm -p 8501:8501 --env-file .env querycart:latest
```

---

## Known Limitations
- **SQLite Concurrency & In-Memory State**: Response cache and sliding-window rate limiter run in-memory per process; multi-worker deployments should place Redis in front of the app.
- **Clarification & Glossary Scope**: Built-in retail business glossary and ambiguity prompts apply to the 12-table retail schema; uploaded CSV sandboxes rely on inspected CSV column schemas.
- **SQLite Dialect Only**: The `sqlglot` validator targets `sqlite` syntax and enforces a 500-row cap per query (`MAX_QUERY_ROWS`).

---

## Free Secret-Safe Deployment Guide

Never commit `.env` or API keys to Git (`.gitignore` already excludes `.env` and `*.db`).

1. **Streamlit Community Cloud (Free)**:
   - Push `querycart/` to GitHub.
   - Connect your repo, set main file path to `app.py` (or `querycart/app.py`).
   - Add `LLM_PROVIDER` and `GEMINI_API_KEY` (or `OPENAI_API_KEY`) inside **App Settings -> Secrets** in TOML/env format (`GEMINI_API_KEY = "..."`).
2. **Hugging Face Spaces (Docker SDK, Free CPU Tier)**:
   - Create a Docker Space with `app_port: 8501` in `README.md` metadata and push the `Dockerfile` app.
   - Store `GEMINI_API_KEY` / `OPENAI_API_KEY` under **Settings -> Variables and secrets** as **Secrets** (encrypted at rest, injected at runtime as env vars).
3. **Render (Docker Web Service, Free Tier)**:
   - Point Render to `Dockerfile`, set Health Check Path to `/_stcore/health`, and add API keys inside **Environment -> Secret Files / Environment Variables**.
