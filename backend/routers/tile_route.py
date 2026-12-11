from fastapi import APIRouter, Response
from backend.routers import heatmap as heatmap_module
from backend.routers.tiles import generate_heatmap_image

router = APIRouter(prefix="/api/v1", tags=["tiles"])


@router.get("/heatmap-image.png")
def heatmap_image():
    points = heatmap_module._heatmap_cache
    max_age = 900
    if not points:
        # The background worker builds the real heatmap (takes minutes, weather is paced);
        # never build it inside a request. Serve a short-lived placeholder meanwhile.
        points = heatmap_module._generate_synthetic_heatmap(resolution=0.5)
        max_age = 60
    png = generate_heatmap_image(points)
    return Response(
        content=png,
        media_type="image/png",
        headers={"Cache-Control": f"public, max-age={max_age}"},
    )
