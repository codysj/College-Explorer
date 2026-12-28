"""Cross-device sync without accounts. See docs/decisions.md D10."""

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, JsonValue


class WorkspaceWrite(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Opaque to the server on purpose: it stores and returns it, and never reads inside it.
    data: dict[str, JsonValue]
    base_version: int = Field(ge=0, description="The version this edit started from. 0 when creating.")


class WorkspaceCreated(BaseModel):
    code: str = Field(description="Shown once. Only its hash is stored.")
    version: int
    updated_at: datetime


class WorkspaceSaved(BaseModel):
    version: int
    updated_at: datetime


class WorkspaceRead(BaseModel):
    data: dict[str, JsonValue]
    version: int
    updated_at: datetime
