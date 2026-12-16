"""Build the chatbot's FAISS index from backend/knowledge/*.json (entries that have a "content" field).

Run from WILDFIRE_WEB:  venv\\Scripts\\python.exe -m backend.rag.build_index
Writes rag/index/faiss.index and rag/index/metadata.json (both tracked in git, so deployments have them).
"""
import json
from pathlib import Path

import faiss
import numpy as np
from sentence_transformers import SentenceTransformer

KNOWLEDGE_DIR = Path(__file__).parent.parent / "knowledge"
INDEX_DIR = Path(__file__).parent / "index"
MODEL_NAME = "all-MiniLM-L6-v2"


def load_documents():
    docs = []
    for f in sorted(KNOWLEDGE_DIR.glob("*.json")):
        with open(f, encoding="utf-8") as fp:
            data = json.load(fp)
        for d in data if isinstance(data, list) else [data]:
            if isinstance(d, dict) and d.get("content"):  # india_locations.json (place lookup) has none
                docs.append(d)
    return docs


def build_index():
    docs = load_documents()
    texts = [d["content"] for d in docs]

    model = SentenceTransformer(MODEL_NAME)
    embeddings = model.encode(texts, show_progress_bar=True, normalize_embeddings=True)
    embeddings = np.array(embeddings).astype("float32")

    dim = embeddings.shape[1]
    index = faiss.IndexFlatIP(dim)
    index.add(embeddings)

    INDEX_DIR.mkdir(parents=True, exist_ok=True)
    faiss.write_index(index, str(INDEX_DIR / "faiss.index"))
    (INDEX_DIR / "metadata.json").write_text(json.dumps(docs, ensure_ascii=False, indent=1), encoding="utf-8")

    print(f"Index built: {len(docs)} documents, dim={dim}")


if __name__ == "__main__":
    build_index()
