from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

Role = Literal["admin", "analyst", "viewer"]
MAX_ZONE_VERTICES = 50_000


def check_zone_geojson(geojson: dict | None) -> dict | None:
    """A zone outline must be a valid Polygon or MultiPolygon in longitude/latitude (EPSG:4326)."""
    if geojson is None:
        return None
    from shapely.geometry import shape
    from shapely.validation import explain_validity
    if geojson.get("type") not in ("Polygon", "MultiPolygon"):
        raise ValueError("geojson must be a Polygon or MultiPolygon geometry")
    try:
        geom = shape(geojson)
    except Exception as e:
        raise ValueError(f"geojson is not a readable geometry: {e}") from None
    if geom.is_empty:
        raise ValueError("geojson is empty")
    minx, miny, maxx, maxy = geom.bounds
    if not (-180 <= minx <= maxx <= 180 and -90 <= miny <= maxy <= 90):
        raise ValueError("coordinates must be longitude, latitude in degrees (EPSG:4326)")
    parts = list(getattr(geom, "geoms", [geom]))
    vertices = sum(len(p.exterior.coords) + sum(len(i.coords) for i in p.interiors) for p in parts)
    if vertices > MAX_ZONE_VERTICES:
        raise ValueError(f"geojson has {vertices} points; simplify it to at most {MAX_ZONE_VERTICES}")
    if not geom.is_valid:
        raise ValueError(f"geojson is not a valid shape: {explain_validity(geom)}")
    return geojson


_EMAIL = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


class LoginRequest(BaseModel):
    email: str = Field(max_length=255)
    password: str = Field(max_length=128)


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: "UserOut"


class RefreshRequest(BaseModel):
    refresh_token: str = Field(max_length=2048)


class UserCreate(BaseModel):
    email: str = Field(max_length=255, pattern=_EMAIL)
    password: str = Field(min_length=8, max_length=128)
    full_name: Optional[str] = Field(None, max_length=255)
    role: Role = "viewer"


class UserUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Optional[Role] = None
    full_name: Optional[str] = Field(None, max_length=255)
    is_active: Optional[bool] = None


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    email: str
    role: str
    full_name: Optional[str]
    is_active: bool
    created_at: datetime
    last_login: Optional[datetime]


class ZoneCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    type: str = Field(min_length=1, max_length=50)
    state: Optional[str] = Field(None, max_length=100)
    district: Optional[str] = Field(None, max_length=100)
    area_ha: Optional[float] = Field(None, ge=0)
    metadata: dict = Field(default_factory=dict)
    geojson: Optional[dict] = None

    @field_validator("geojson")
    @classmethod
    def _check_geojson(cls, v: dict | None) -> dict | None:
        return check_zone_geojson(v)


class ZoneUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Optional[str] = Field(None, min_length=1, max_length=255)
    type: Optional[str] = Field(None, min_length=1, max_length=50)
    state: Optional[str] = Field(None, max_length=100)
    district: Optional[str] = Field(None, max_length=100)
    area_ha: Optional[float] = Field(None, ge=0)
    metadata: Optional[dict] = None


class ZoneOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    type: str
    state: Optional[str]
    district: Optional[str]
    area_ha: Optional[float]
    metadata: dict
    created_at: datetime


TokenResponse.model_rebuild()
