"""Cross-device sync without accounts. See docs/decisions.md D10."""

import json
import re
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, JsonValue, field_validator


class WorkspaceWrite(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Opaque to the server on purpose: it stores and returns it, and never reads inside it.
    data: dict[str, JsonValue]
    base_version: int = Field(ge=0, le=2**31 - 1, description="The version this edit started from. 0 when creating.")

    @field_validator("data")
    @classmethod
    def storable(cls, data: dict[str, JsonValue]) -> dict[str, JsonValue]:
        """Python reads some JSON that Postgres refuses: NaN, NUL characters, unpaired surrogates."""
        try:
            text = json.dumps(data, allow_nan=False, ensure_ascii=False)
            text.encode("utf-8")
        except (ValueError, UnicodeEncodeError) as error:
            raise ValueError("contains a number or character that cannot be stored") from error
        if re.search(r"(?<!\\)(?:\\\\)*\\u0000", text):
            raise ValueError("contains a character that cannot be stored")
        return data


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
