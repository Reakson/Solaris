import base64
import logging
import os
from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field, field_validator, model_validator
from botocore.exceptions import BotoCoreError, ClientError
from sqlalchemy import delete, func, select

from . import storage
from .db import DeletedObject, Grant, Member, Organization, VaultFile
from .security import Actor, DB, file_manager, now, record, vault_access

router = APIRouter(prefix="/files")
MAX_BYTES = 25 * 1024 * 1024


def decode(value):
    return base64.b64decode(value, validate=True)


class Wrapped(BaseModel):
    wrapped_key: str = Field(min_length=512, max_length=512)
    recovery_public_key: str | None = Field(default=None, max_length=1024)
    recovery_wrapped_key: str | None = Field(default=None, min_length=512, max_length=512)

    @field_validator("wrapped_key", "recovery_wrapped_key")
    @classmethod
    def valid_wrap(cls, value: str):
        if value is not None and len(decode(value)) != 384:
            raise ValueError("Expected an RSA-3072 wrapped key")
        return value

    def check_recipient(self, recipient: Member):
        if (recipient.recovery_public_key != self.recovery_public_key or
                bool(self.recovery_wrapped_key) != bool(recipient.recovery_public_key)):
            raise HTTPException(409, "Recovery settings changed. Reload the page and try again.")


class Upload(Wrapped):
    envelope_version: Literal[1]
    size: int = Field(ge=16, le=MAX_BYTES + 16)
    content_iv: str = Field(min_length=16, max_length=16)
    name_iv: str = Field(min_length=16, max_length=16)
    encrypted_name: str = Field(max_length=1400)

    @model_validator(mode="after")
    def valid_envelope(self):
        content_iv, name_iv = decode(self.content_iv), decode(self.name_iv)
        if len(content_iv) != 12 or len(name_iv) != 12 or content_iv == name_iv:
            raise ValueError("Expected distinct 96-bit IVs")
        if not 16 < len(decode(self.encrypted_name)) <= 1040:
            raise ValueError("Invalid encrypted filename length")
        return self


def owned(db, member, file_id, *, ready=True):
    file_manager(member)
    file = db.scalar(select(VaultFile).where(VaultFile.id == file_id, VaultFile.org_id == member.org_id,
                     VaultFile.owner_id == member.id).with_for_update())
    if not file or (ready and not file.object_version):
        raise HTTPException(404, "File not found.")
    return file


def readable(member):
    vault_access(member)
    return select(VaultFile, Grant).join(Grant, Grant.file_id == VaultFile.id).where(
        VaultFile.org_id == member.org_id, Grant.member_id == member.id, VaultFile.object_version.is_not(None))


@router.post("", status_code=201)
def begin(data: Upload, member: Actor, db: DB):
    file_manager(member)
    # Serialize reservations within one organization so concurrent uploads cannot
    # both consume the same remaining quota. Pending uploads count immediately.
    db.execute(select(Organization.id).where(Organization.id == member.org_id).with_for_update())
    db.refresh(member, with_for_update=True)
    file_manager(member)
    data.check_recipient(member)
    reserved = db.scalar(select(func.coalesce(func.sum(VaultFile.size), 0)).where(VaultFile.org_id == member.org_id))
    if reserved + data.size > int(os.getenv("ORG_QUOTA_BYTES", str(1024**3))):
        raise HTTPException(409, "Organization storage quota exceeded.")
    file = VaultFile(org_id=member.org_id, owner_id=member.id, created=now(),
                     **data.model_dump(exclude={"wrapped_key", "recovery_public_key", "recovery_wrapped_key"}))
    db.add(file)
    db.flush()
    db.add(Grant(file_id=file.id, member_id=member.id, org_id=member.org_id, wrapped_key=data.wrapped_key,
                 recovery_wrapped_key=data.recovery_wrapped_key))
    form = storage.upload_form(file)
    db.commit()
    return {"id": file.id, "upload": form}


@router.post("/{file_id}/complete", status_code=204)
def complete(file_id: str, member: Actor, db: DB):
    file = owned(db, member, file_id, ready=False)
    if not file.object_version:
        file.object_version = storage.uploaded_version(file)
        record(db, member, "file.uploaded", file.id)
        db.commit()


@router.get("")
def listing(member: Actor, db: DB, offset: int = Query(default=0, ge=0)):
    rows = db.execute(readable(member).order_by(VaultFile.created.desc(), VaultFile.id).offset(offset).limit(50))
    return [{"id": f.id, "owner_id": f.owner_id, "created": f.created, "size": f.size,
             "envelope_version": f.envelope_version, "content_iv": f.content_iv, "name_iv": f.name_iv,
             "encrypted_name": f.encrypted_name, "wrapped_key": g.wrapped_key,
             "recovery_wrapped_key": g.recovery_wrapped_key} for f, g in rows]


@router.post("/{file_id}/download")
def download(file_id: str, member: Actor, db: DB, purpose: Literal["preview", "download"] = "download"):
    row = db.execute(readable(member).where(VaultFile.id == file_id)).first()
    if not row:
        raise HTTPException(404, "File not found.")
    url = storage.download_url(row[0])
    record(db, member, f"{purpose}.authorized", file_id)
    db.commit()
    return {"url": url}


@router.get("/{file_id}/grants")
def grants(file_id: str, member: Actor, db: DB):
    owned(db, member, file_id)
    return list(db.scalars(select(Grant.member_id).where(Grant.file_id == file_id)))


@router.delete("/{file_id}", status_code=204)
def delete_file(file_id: str, member: Actor, db: DB):
    file = owned(db, member, file_id)
    # Keep a cleanup record until any previously issued upload form has expired.
    # This also lets maintenance retry if the object store is temporarily down.
    item = DeletedObject(id=file.id, org_id=file.org_id, cleanup_after=max(now(), file.created + 86400))
    db.add(item)
    db.execute(delete(Grant).where(Grant.file_id == file.id))
    db.delete(file)
    record(db, member, "file.deleted", file_id)
    db.commit()
    try:
        storage.purge_versions(item)
    except (ClientError, BotoCoreError):
        logging.getLogger(__name__).warning("Object cleanup deferred for deleted file %s", file_id, exc_info=True)


@router.put("/{file_id}/grants/{member_id}", status_code=204)
def share(file_id: str, member_id: str, data: Wrapped, member: Actor, db: DB):
    owned(db, member, file_id)
    recipient = db.scalar(select(Member).where(Member.id == member_id, Member.org_id == member.org_id)
                          .with_for_update())
    if not recipient:
        raise HTTPException(404, "Recipient not found.")
    if member.id == member_id:
        raise HTTPException(400, "The owner already has access.")
    if recipient.role == "auditor":
        raise HTTPException(403, "Auditors cannot receive files.")
    data.check_recipient(recipient)
    grant = db.get(Grant, (file_id, member_id))
    if not grant:
        db.add(Grant(org_id=member.org_id, member_id=member_id, file_id=file_id, wrapped_key=data.wrapped_key,
                     recovery_wrapped_key=data.recovery_wrapped_key))
        record(db, member, "access.granted", f"{file_id}:{member_id}")
        db.commit()


@router.delete("/{file_id}/grants/{member_id}", status_code=204)
def revoke(file_id: str, member_id: str, member: Actor, db: DB):
    owned(db, member, file_id)
    if member_id == member.id:
        raise HTTPException(400, "The owner's grant cannot be revoked.")
    grant = db.get(Grant, (file_id, member_id))
    if grant:
        db.delete(grant)
        record(db, member, "access.revoked", f"{file_id}:{member_id}")
        db.commit()
