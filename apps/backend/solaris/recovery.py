"""Opt-in secondary decryption keys. The API never receives the recovery code."""
import base64
import hmac
import json
import secrets

from argon2.exceptions import VerifyMismatchError
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.serialization import load_der_public_key
from fastapi import APIRouter, HTTPException, Request
from pydantic import Field, field_validator
from sqlalchemy import select

from .db import Grant, LoginSession
from .identity import Backup, UnlockSettings, hasher
from .security import Actor, COOKIE, DB, digest, now, record, vault_access

router = APIRouter(prefix="/recovery")
MAX_GRANTS = 1000


class Upgrade(UnlockSettings):
    current_password: str = Field(min_length=1, max_length=256)
    login_secret: str = Field(min_length=44, max_length=44)


class Commit(Backup):
    upgrade: Upgrade | None = None
    proof: str = Field(pattern=r"^[0-9a-f]{64}$")
    grants: dict[str, str] = Field(max_length=MAX_GRANTS)

    @field_validator("grants")
    @classmethod
    def valid_keys(cls, grants):
        for value in grants.values():
            if len(value) != 512 or len(base64.b64decode(value, validate=True)) != 384:
                raise ValueError("Invalid wrapped file key")
        return grants


def session_for(db, request, member):
    session = db.get(LoginSession, digest(request.cookies[COOKIE]), with_for_update=True)
    if not session or session.member_id != member.id or session.expires <= now():
        raise HTTPException(401, "Sign in again to set up recovery.")
    return session


def snapshot(db, member, *, lock=False):
    # Include pending uploads and grants received from other members, beyond the first listing page.
    query = select(Grant).where(Grant.member_id == member.id).order_by(Grant.file_id).limit(MAX_GRANTS + 1)
    grants = db.scalars(query.with_for_update() if lock else query).all()
    if len(grants) > MAX_GRANTS:
        raise HTTPException(409, "This pilot supports recovery setup for up to 1,000 files.")
    return grants


def commitment(proof, data, member, grants):
    return digest(json.dumps([proof, member.id, member.recovery_public_key, data.public_key, data.backup,
                              [(g.file_id, g.wrapped_key) for g in grants]]))


@router.get("")
def backup(member: Actor):
    vault_access(member)
    if not member.recovery_backup:
        raise HTTPException(404, "Set up recovery in your original browser first.")
    return {"backup": member.recovery_backup, "public_key": member.recovery_public_key}


@router.post("/prepare")
def prepare(data: Backup, request: Request, member: Actor, db: DB):
    vault_access(member)
    if member.unlock_salt:
        raise HTTPException(409, "Sign-in already unlocks this vault.")
    if data.public_key in (member.public_key, member.recovery_public_key):
        raise HTTPException(400, "Generate a fresh recovery key.")
    session = session_for(db, request, member)
    grants = snapshot(db, member)
    # A password/session alone must not be enough to enroll another decryption key.
    # A distinct OAEP label separates these challenges from file key envelopes.
    secret = secrets.token_bytes(32)
    device = load_der_public_key(base64.b64decode(member.public_key))
    challenge = device.encrypt(secret, padding.OAEP(
        mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=b"solaris:recovery:v1"))
    proof = hmac.digest(secret, data.public_key.encode("ascii"), "sha256").hex()
    session.recovery_proof = commitment(proof, data, member, grants)
    session.recovery_expires = now() + 600
    result = {"challenge": base64.b64encode(challenge).decode(),
              "grants": {g.file_id: g.wrapped_key for g in grants}}
    db.commit()
    return result


@router.put("", status_code=204)
def enable(data: Commit, request: Request, member: Actor, db: DB):
    session = session_for(db, request, member)
    # Uploads and shares also lock this recipient before inserting a grant.
    db.refresh(member, with_for_update=True)
    vault_access(member)
    grants = snapshot(db, member, lock=True)
    if (member.unlock_salt or not session.recovery_proof or not session.recovery_expires or session.recovery_expires <= now()
            or not hmac.compare_digest(session.recovery_proof, commitment(data.proof, data, member, grants))
            or data.grants.keys() != {g.file_id for g in grants}):
        raise HTTPException(409, "Setup expired or vault access changed. Start recovery setup again.")
    if data.upgrade:
        try:
            hasher.verify(member.password_hash, data.upgrade.current_password)
        except VerifyMismatchError:
            raise HTTPException(403, "Check your current password and try again.") from None
        member.password_hash = hasher.hash(data.upgrade.login_secret)
        member.unlock_salt = data.upgrade.salt
    for grant in grants:
        grant.recovery_wrapped_key = data.grants[grant.file_id]
    member.recovery_public_key = data.public_key
    member.recovery_backup = data.backup
    session.recovery_proof = session.recovery_expires = None
    record(db, member, "recovery.enabled", member.id)
    db.commit()
