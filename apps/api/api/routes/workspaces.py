"""Sync without accounts: possession of the code is the only credential (docs/decisions.md D10)."""

from fastapi import APIRouter, Depends, Header, HTTPException, status
from sqlalchemy.orm import Session

from api.deps import get_db
from core.rate_limit import RateLimit
from repositories.workspaces import WorkspaceRepository
from schemas.workspaces import WorkspaceCreated, WorkspaceRead, WorkspaceSaved, WorkspaceWrite
from services.workspaces import VersionConflict, WorkspaceService, WorkspaceTooLarge

router = APIRouter(prefix="/workspace", tags=["sync"], dependencies=[Depends(RateLimit("workspace"))])


def get_service(db: Session = Depends(get_db)) -> WorkspaceService:
    return WorkspaceService(WorkspaceRepository(db))


def sync_code(x_sync_code: str = Header(min_length=20, max_length=64)) -> str:
    # A header, not the path: URLs end up in access logs and browser history.
    return x_sync_code


# Creating is the one call that adds rows without holding a code, so it has a tighter limit of its own.
@router.post(
    "", response_model=WorkspaceCreated, status_code=status.HTTP_201_CREATED, summary="Start syncing",
    dependencies=[Depends(RateLimit("workspace_create", limit=30))],
)
def create_workspace(body: WorkspaceWrite, service: WorkspaceService = Depends(get_service)) -> WorkspaceCreated:
    try:
        return service.create(body)
    except WorkspaceTooLarge as error:
        raise HTTPException(status_code=413, detail=str(error)) from error


@router.get("", response_model=WorkspaceRead, summary="Load a synced list")
def read_workspace(code: str = Depends(sync_code), service: WorkspaceService = Depends(get_service)) -> WorkspaceRead:
    workspace = service.read(code)
    if workspace is None:
        raise HTTPException(status_code=404, detail="No list matches that code.")
    return workspace


@router.put("", response_model=WorkspaceSaved, summary="Save, unless another device saved first (409)")
def save_workspace(
    body: WorkspaceWrite, code: str = Depends(sync_code), service: WorkspaceService = Depends(get_service)
) -> WorkspaceSaved:
    try:
        saved = service.save(code, body)
    except VersionConflict as error:
        raise HTTPException(status_code=409, detail="This list was changed on another device.") from error
    except WorkspaceTooLarge as error:
        raise HTTPException(status_code=413, detail=str(error)) from error
    if saved is None:
        raise HTTPException(status_code=404, detail="No list matches that code.")
    return saved


@router.delete("", status_code=status.HTTP_204_NO_CONTENT, summary="Delete the synced copy")
def delete_workspace(code: str = Depends(sync_code), service: WorkspaceService = Depends(get_service)) -> None:
    if not service.delete(code):
        raise HTTPException(status_code=404, detail="No list matches that code.")
