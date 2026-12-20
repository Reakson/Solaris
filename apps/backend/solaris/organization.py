import logging

from argon2.exceptions import VerifyMismatchError
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import APIRouter, BackgroundTasks, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select

from . import storage
from .db import AuditEvent, DeletedObject, Grant, Invitation, LoginSession, Member, Organization, VaultFile
from .identity import hasher
from .security import Actor, COOKIE, DB, audit_access, now, record

router = APIRouter(prefix="/organization")


class OwnerAction(BaseModel):
    password: str = Field(min_length=1, max_length=256)


class Transfer(OwnerAction):
    member_id: str = Field(min_length=1, max_length=36)


class DeleteOrganization(OwnerAction):
    name: str = Field(min_length=1, max_length=100)


def verified_owner(db, member, password):
    if member.role != "owner":
        raise HTTPException(403, "Only the organization owner can do this.")
    org = db.scalar(select(Organization).where(Organization.id == member.org_id).with_for_update())
    if not org:
        raise HTTPException(404, "Organization not found.")
    db.refresh(member)
    if member.role != "owner":
        raise HTTPException(403, "Ownership has changed.")
    try:
        hasher.verify(member.password_hash, password)
    except VerifyMismatchError:
        raise HTTPException(403, "Check your password and try again.") from None
    return org


@router.post("/transfer", status_code=204)
def transfer(data: Transfer, member: Actor, db: DB):
    org = verified_owner(db, member, data.password)
    target = db.scalar(select(Member).where(Member.id == data.member_id, Member.org_id == org.id))
    if not target or target.role != "admin":
        raise HTTPException(409, "Choose a current admin of this organization.")
    member.role = "admin"
    db.flush()  # Free the unique owner slot within this transaction.
    target.role = "owner"
    record(db, member, "organization.transferred", target.email)
    db.commit()


def purge_objects(objects):
    for item in objects:
        try:
            storage.purge_versions(item)
        except (ClientError, BotoCoreError):
            logging.getLogger(__name__).warning("Organization cleanup deferred for %s", item.id, exc_info=True)


@router.delete("", status_code=204)
def remove(data: DeleteOrganization, member: Actor, db: DB, response: Response, tasks: BackgroundTasks):
    org = verified_owner(db, member, data.password)
    if data.name != org.name:
        raise HTTPException(409, "Enter the exact organization name to confirm deletion.")
    # Keep cleanup records outside the deleted tenant for retries and late signed uploads.
    files = db.scalars(select(VaultFile).where(VaultFile.org_id == org.id).with_for_update()).all()
    objects = [DeletedObject(id=f.id, org_id=org.id, cleanup_after=max(now(), f.created + 86400)) for f in files]
    db.add_all(objects)
    db.execute(delete(LoginSession).where(LoginSession.member_id.in_(
        select(Member.id).where(Member.org_id == org.id))))
    for model in (Grant, VaultFile, Invitation, AuditEvent, Member):
        db.execute(delete(model).where(model.org_id == org.id))
    db.delete(org)
    db.commit()
    response.delete_cookie(COOKIE, path="/api")
    tasks.add_task(purge_objects, objects)


@router.get("/security")
def security_report(member: Actor, db: DB):
    audit_access(member)
    start = now() - 30 * 86400
    totals = dict(db.execute(select(AuditEvent.action, func.count()).where(
        AuditEvent.org_id == member.org_id, AuditEvent.created >= start
    ).group_by(AuditEvent.action)).all())
    return {
        "granted": totals.get("access.granted", 0),
        "revoked": totals.get("access.revoked", 0),
        "role_changes": sum(n for action, n in totals.items()
                            if action.startswith("member.role.") or action == "organization.transferred"),
        "downloads": totals.get("download.authorized", 0),
        "previews": totals.get("preview.authorized", 0),
        "recovery_changes": totals.get("recovery.enabled", 0),
    }
