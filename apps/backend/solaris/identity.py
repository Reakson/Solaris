import base64
import binascii
import os
import secrets
from typing import Literal

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPublicKey
from cryptography.hazmat.primitives.serialization import load_der_public_key, Encoding, PublicFormat
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError

from .db import AuditEvent, Invitation, LoginSession, Member, Organization
from .security import Actor, COOKIE, DB, admin, audit_access, digest, now, record, start_session, vault_access
from .onboarding import invitation_for

router = APIRouter()
hasher = PasswordHasher()
dummy_hash = hasher.hash(secrets.token_urlsafe(32))


class LoginAddress(BaseModel):
    email: EmailStr


class Login(LoginAddress):
    password: str = Field(min_length=1, max_length=256)


class PublicKey(BaseModel):
    public_key: str = Field(max_length=1024)

    @field_validator("public_key")
    @classmethod
    def valid_key(cls, value: str):
        try:
            key = load_der_public_key(base64.b64decode(value, validate=True))
        except (ValueError, UnsupportedAlgorithm, binascii.Error) as error:
            raise ValueError("Expected a base64 DER public key") from error
        if not isinstance(key, RSAPublicKey) or key.key_size != 3072 or key.public_numbers().e != 65537:
            raise ValueError("Expected a 3072-bit RSA public key with exponent 65537")
        return base64.b64encode(key.public_bytes(Encoding.DER, PublicFormat.SubjectPublicKeyInfo)).decode()


class Backup(PublicKey):
    backup: str = Field(min_length=2048, max_length=4096)

    @field_validator("backup")
    @classmethod
    def valid_backup(cls, value: str):
        base64.b64decode(value, validate=True)
        return value


class UnlockSettings(BaseModel):
    salt: str = Field(min_length=24, max_length=24)

    @field_validator("salt")
    @classmethod
    def valid_salt(cls, value: str):
        if len(base64.b64decode(value, validate=True)) != 16:
            raise ValueError("Invalid salt")
        return value


class InitialBackup(Backup, UnlockSettings):
    pass


class Register(Login, PublicKey):
    username: str | None = Field(default=None, min_length=1, max_length=80)
    password: str = Field(min_length=12, max_length=256)
    organization: str | None = Field(default=None, max_length=100)
    invitation: str | None = Field(default=None, max_length=100)
    unlock: InitialBackup | None = None


def profile(db, member):
    return {"id": member.id, "email": member.email, "username": member.username or member.email.split("@")[0],
            "role": member.role, "public_key": member.public_key, "recovery_public_key": member.recovery_public_key,
            "password_unlock": member.unlock_salt is not None,
            "organization": db.get(Organization, member.org_id).name}


@router.post("/register", status_code=201)
def register(data: Register, db: DB, response: Response):
    email = data.email.lower()
    if data.invitation:
        invitation = invitation_for(db, data.invitation, lock=True)
        if invitation.email != email:
            raise HTTPException(400, "Invitation is invalid or has expired.")
        if invitation.status != "approved":
            raise HTTPException(403, "An administrator must approve your request before enrollment.")
        org_id, role = invitation.org_id, "reader"
        db.delete(invitation)
    else:
        name = (data.organization or "").strip()
        if not name:
            raise HTTPException(422, "Enter an organization name.")
        org = Organization(name=name)
        db.add(org)
        db.flush()
        org_id, role = org.id, "owner"
    member = Member(org_id=org_id, email=email, role=role, password_hash=hasher.hash(data.password),
                    public_key=data.public_key, username=(data.username or "").strip() or email.split("@")[0])
    if data.unlock:
        if data.unlock.public_key == data.public_key:
            raise HTTPException(422, "Choose a separate backup key.")
        member.recovery_public_key = data.unlock.public_key
        member.recovery_backup = data.unlock.backup
        member.unlock_salt = data.unlock.salt
    db.add(member)
    try:
        db.flush()
        start_session(db, member, response)
        record(db, member, "member.enrolled", member.id)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Email or device is already enrolled.") from None
    return profile(db, member)


@router.post("/login/options")
def login_options(data: LoginAddress, db: DB):
    salt = db.scalar(select(Member.unlock_salt).where(Member.email == data.email.lower()))
    return {"salt": salt}


@router.post("/login")
def login(data: Login, response: Response, db: DB):
    member = db.scalar(select(Member).where(Member.email == data.email.lower()))
    try:
        hasher.verify(member.password_hash if member else dummy_hash, data.password)
    except VerifyMismatchError:
        raise HTTPException(401, "Invalid email or password.") from None
    if not member:
        raise HTTPException(401, "Invalid email or password.")
    start_session(db, member, response)
    db.commit()
    return profile(db, member)


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, db: DB):
    session = db.get(LoginSession, digest(request.cookies.get(COOKIE, "")))
    if session:
        db.delete(session)
        db.commit()
    response.delete_cookie(COOKIE, path="/api")


@router.get("/me")
def me(member: Actor, db: DB):
    return profile(db, member)


@router.post("/presence")
def heartbeat(request: Request, member: Actor, db: DB):
    db.execute(update(LoginSession).where(LoginSession.digest == digest(request.cookies[COOKIE]),
               LoginSession.member_id == member.id).values(last_seen=now()))
    db.commit()
    return {"role": member.role, "recovery_public_key": member.recovery_public_key,
            "password_unlock": member.unlock_salt is not None}


@router.get("/organization/monitor")
def monitor(member: Actor, db: DB):
    admin(member)
    seen = select(func.max(LoginSession.last_seen)).where(LoginSession.member_id == Member.id,
                  LoginSession.expires > now()).scalar_subquery()
    rows = db.execute(select(Member, seen).where(Member.org_id == member.org_id).order_by(Member.email))
    cutoff = now() - 90
    roster = [{"id": m.id, "username": m.username or m.email.split("@")[0], "email": m.email,
               "role": m.role, "online": bool(last and last >= cutoff)} for m, last in rows]
    requests = db.scalars(select(Invitation).where(Invitation.org_id == member.org_id,
                          Invitation.status == "pending", Invitation.expires > now()).order_by(Invitation.email))
    return {"members": roster, "local_inbox": os.getenv("SMTP_HOST") in {"mailpit", "127.0.0.1"}
            and os.getenv("SMTP_PORT") == "1025",
            "requests": [{"id": i.digest, "email": i.email} for i in requests]}


class RoleChange(BaseModel):
    role: Literal["reader", "editor", "admin", "auditor"]
    previous_role: Literal["reader", "editor", "admin", "auditor", "owner"]


@router.patch("/members/{member_id}/role", status_code=204)
def change_role(member_id: str, data: RoleChange, member: Actor, db: DB):
    admin(member)
    # Serialize changes with ownership transfers, then recheck the acting member.
    db.execute(select(Organization.id).where(Organization.id == member.org_id).with_for_update())
    db.refresh(member)
    admin(member)
    if member.id == member_id:
        raise HTTPException(409, "You cannot change your own role.")
    target = db.scalar(select(Member).where(Member.id == member_id, Member.org_id == member.org_id))
    if not target:
        raise HTTPException(404, "Member not found.")
    if target.role == "owner":
        raise HTTPException(403, "Use ownership transfer to change the owner.")
    if member.role != "owner" and "admin" in (target.role, data.role):
        raise HTTPException(403, "Only the owner can appoint or demote admins.")
    if target.role == data.role:
        return
    if target.role != data.previous_role:
        raise HTTPException(409, "The member’s role changed. Review their current role and try again.")
    record(db, member, f"member.role.{data.role}", target.email)
    target.role = data.role
    db.commit()


@router.get("/members")
def members(member: Actor, db: DB):
    vault_access(member)
    return [{"id": m.id, "email": m.email, "role": m.role, "public_key": m.public_key,
             "recovery_public_key": m.recovery_public_key}
            for m in db.scalars(select(Member).where(Member.org_id == member.org_id).order_by(Member.email))]


@router.get("/audit")
def audit(member: Actor, db: DB):
    audit_access(member)
    events = db.scalars(select(AuditEvent).where(AuditEvent.org_id == member.org_id)
                        .order_by(AuditEvent.created.desc(), AuditEvent.id.desc()).limit(100))
    return [{"id": e.id, "actor": e.actor, "action": e.action, "subject": e.subject, "created": e.created}
            for e in events]
