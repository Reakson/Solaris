import hashlib
import os
import secrets
import time
from typing import Annotated

from fastapi import Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from .db import AuditEvent, LoginSession, Member, database

DB = Annotated[Session, Depends(database)]
COOKIE = "solaris_session"
SESSION_SECONDS = 12 * 3600


def now() -> int:
    return int(time.time())


def digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def start_session(db: Session, member: Member, response: Response):
    token = secrets.token_urlsafe(32)
    db.add(LoginSession(digest=digest(token), member_id=member.id, expires=now() + SESSION_SECONDS, last_seen=now()))
    response.set_cookie(COOKIE, token, httponly=True, secure=os.getenv("COOKIE_SECURE", "true") == "true",
                        samesite="strict", max_age=SESSION_SECONDS, path="/api")


def current_member(request: Request, db: DB) -> Member:
    token = request.cookies.get(COOKIE)
    session = db.get(LoginSession, digest(token)) if token else None
    if not session or session.expires <= now():
        raise HTTPException(401, "Sign in to continue.")
    return db.get(Member, session.member_id)


Actor = Annotated[Member, Depends(current_member)]


def admin(member: Member):
    if member.role not in ("owner", "admin"):
        raise HTTPException(403, "Organization administrator required.")


def audit_access(member: Member):
    if member.role not in ("owner", "admin", "auditor"):
        raise HTTPException(403, "Audit access required.")


def vault_access(member: Member):
    if member.role == "auditor":
        raise HTTPException(403, "Auditors cannot access the vault.")


def file_manager(member: Member):
    if member.role not in ("owner", "admin", "editor"):
        raise HTTPException(403, "Your role cannot manage files.")


def record(db: Session, member: Member, action: str, subject: str):
    db.add(AuditEvent(org_id=member.org_id, actor=member.email, action=action,
                      subject=subject, created=now()))
