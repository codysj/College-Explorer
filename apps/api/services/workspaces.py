"""Sync without accounts (docs/decisions.md D10). The code is the only credential."""

import hashlib
import json
import secrets
from datetime import timedelta

from repositories.workspaces import WorkspaceRepository
from schemas.workspaces import WorkspaceCreated, WorkspaceRead, WorkspaceSaved, WorkspaceWrite

MAX_BYTES = 64 * 1024
KEEP_FOR = timedelta(days=365)

# Crockford base32: no I, L, O, or U, so a code survives being copied by hand.
ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
CODE_LENGTH = 26  # 128 bits, rounded up to whole characters
_LOOKALIKES = str.maketrans({"O": "0", "I": "1", "L": "1"})


class VersionConflict(Exception): ...


class WorkspaceTooLarge(Exception): ...


def new_code() -> str:
    number = secrets.randbits(128)
    letters = "".join(ALPHABET[(number >> (5 * place)) & 31] for place in reversed(range(CODE_LENGTH)))
    return "-".join(letters[i : i + 4] for i in range(0, CODE_LENGTH, 4))


def hash_code(code: str) -> str:
    """Case, spaces, hyphens, and look-alike letters do not matter. No salt: the code is already random."""
    canonical = "".join(ch for ch in code.upper() if ch.isalnum()).translate(_LOOKALIKES)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


class WorkspaceService:
    def __init__(self, repository: WorkspaceRepository) -> None:
        self.repository = repository

    def create(self, body: WorkspaceWrite) -> WorkspaceCreated:
        _check_size(body)
        # Cleanup rides along with creation, which is rare, rather than needing a scheduler.
        self.repository.delete_untouched_for(KEEP_FOR)
        code = new_code()
        version, updated_at = self.repository.create(hash_code(code), body.data)
        return WorkspaceCreated(code=code, version=version, updated_at=updated_at)

    def read(self, code: str) -> WorkspaceRead | None:
        row = self.repository.read(hash_code(code))
        return None if row is None else WorkspaceRead(data=row.data, version=row.version, updated_at=row.updated_at)

    def save(self, code: str, body: WorkspaceWrite) -> WorkspaceSaved | None:
        _check_size(body)
        code_hash = hash_code(code)
        saved = self.repository.save(code_hash, body.base_version, body.data)
        if saved is None:
            if self.repository.exists(code_hash):
                raise VersionConflict
            return None
        return WorkspaceSaved(version=saved[0], updated_at=saved[1])

    def delete(self, code: str) -> bool:
        return self.repository.delete(hash_code(code))


def _check_size(body: WorkspaceWrite) -> None:
    if len(json.dumps(body.data, separators=(",", ":"), ensure_ascii=False).encode("utf-8")) > MAX_BYTES:
        raise WorkspaceTooLarge("A synced list can hold up to 64 KB.")
