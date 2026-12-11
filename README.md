# WILDFIRE_WEB

Web app that shows wildfire risk, deforestation and encroachment for India on a map.

| Part | Folder | Tech |
|---|---|---|
| Website | `frontend/` | Next.js 16, React 19, Tailwind, Leaflet, deck.gl |
| API | `backend/` | FastAPI (`backend/main.py`), PostgreSQL (optional) |
| Prediction engine | `wildfire_engine/` | XGBoost model, weather + feature code |
| Chatbot knowledge | `backend/rag/`, `backend/knowledge/` | FAISS search |
| Data / models | `data/`, `models/` | imagery, boundaries, classifiers |
| Deploy | `deploy/` | Dockerfile, docker-compose, Render config |
| Helper scripts | `scripts/dev`, `scripts/imagery` | local start, satellite imagery download |
| Docs | `docs/` | deployment, design, imagery pipeline, `archive/` |

## Run locally
1. Copy `.env.example` to `.env` and fill in the keys (never commit `.env`).
2. Backend: `powershell scripts\dev\start_backend.ps1` (port 8000)
3. Frontend: `cd frontend; npm install; npm run dev` (port 3000)
4. Docker: `docker compose -f deploy/docker-compose.yml up --build`
