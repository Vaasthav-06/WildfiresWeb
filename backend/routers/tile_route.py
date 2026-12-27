from fastapi import APIRouter, Response
from backend.routers import heatmap as heatmap_module
from backend.routers.tiles import generate_heatmap_image, invalidate_cache

router = APIRouter(prefix="/api/v1", tags=["tiles"])


@router.get("/heatmap-image.png")
def heatmap_image():
    # The background worker builds the heatmap; with none yet the image is empty (no placeholder data).
    points = heatmap_module.current_points()[0]
    max_age = 900 if points else 60
    if not points:  # none yet, or too old to be shown: do not hand out the picture of the old map
        invalidate_cache()
    png = generate_heatmap_image(points)
    return Response(
        content=png,
        media_type="image/png",
        headers={"Cache-Control": f"public, max-age={max_age}"},
    )
