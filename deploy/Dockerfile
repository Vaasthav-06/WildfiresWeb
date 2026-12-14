FROM python:3.11-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV PYTHONPATH=/app
# The fire risk heatmap is built by .github/workflows/heatmap.yml and read from here.
ENV HEATMAP_SNAPSHOT_URL=https://raw.githubusercontent.com/Vaasthav-06/WildfiresWeb/heatmap-data/heatmap.json

RUN apt-get update && apt-get install -y --no-install-recommends \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu
RUN pip install --no-cache-dir sentence-transformers faiss-cpu xgboost scikit-learn catboost

ENV HF_HOME=/app/.cache/huggingface
RUN python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('all-MiniLM-L6-v2')"

COPY . .

EXPOSE 8000

RUN addgroup --system --gid 1001 app && adduser --system --uid 1001 app && chown -R app:app /app
USER app

CMD uvicorn backend.main:app --host 0.0.0.0 --port ${PORT:-8000}
