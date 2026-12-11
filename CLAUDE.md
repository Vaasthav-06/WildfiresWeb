# CLAUDE.md (WILDFIRE_WEB)
Nested git repo inside wildfire_v2. See README.md for the layout.
- Run backend from this folder: `python -m uvicorn backend.main:app` with `PYTHONPATH=.` (imports are `backend.*`, `wildfire_engine.*`).
- Frontend rules: read `frontend/AGENTS.md` first (Next.js 16 differs from older versions).
- DB tables are created in `backend/services/database.py`; app runs without `DATABASE_URL`.
- Model files come from the parent repo's `models/v2/`; do not retrain or overwrite.
- Secrets live only in `.env` (git-ignored). Never hard-code keys.
- Paper/report material is in `docs/archive/`; not part of the app.
