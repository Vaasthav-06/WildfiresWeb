from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from backend import settings
from backend.middleware.rate_limit import rate_limit

router = APIRouter(prefix="/api/v1", tags=["chat"])
_limit = rate_limit("chat", settings.RATE_CHAT_PER_MIN, 60, "chat messages")


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=1000)
    context: dict | None = None


@router.post("/chat", dependencies=[Depends(_limit)])
def chat(req: ChatRequest):
    from backend.rag import retriever

    if not settings.RAG_ENABLED:
        retriever_ready = False
    else:
        retriever._load()  # no-op once loaded (startup preloads it in the background)
        retriever_ready = retriever.is_ready()
    if not retriever_ready:
        return {
            "answer": (
                "The chat assistant is not available on this server right now.\n\n"
                "You can still use the fire risk map, point predictions and the other pages."
            ),
            "sources": [],
            "confidence": 0.0,
            "intent": "System",
        }

    results = retriever.retrieve(req.message, top_k=5)
    from backend.rag.response_builder import build_response
    return build_response(req.message, results, req.context)
