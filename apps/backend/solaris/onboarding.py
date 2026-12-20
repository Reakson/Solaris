import secrets
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import delete, select

from . import mail
from .db import Invitation, Member, Organization
from .security import Actor, DB, admin, digest, now, record

router = APIRouter()


class Invite(BaseModel):
    email: EmailStr


class Link(BaseModel):
    token: str = Field(min_length=1, max_length=100)


class Decision(BaseModel):
    status: Literal["approved", "denied"]


def invitation_for(db, token, *, lock=False):
    query = select(Invitation).where(Invitation.digest == digest(token))
    item = db.scalar(query.with_for_update() if lock else query)
    if not item or item.expires <= now():
        raise HTTPException(400, "This invitation has expired or is no longer valid.")
    return item


def details(db, item):
    return {"email": item.email, "organization": db.get(Organization, item.org_id).name,
            "status": item.status}


@router.post("/invitations", status_code=201)
def invite(data: Invite, member: Actor, db: DB):
    admin(member)
    email = data.email.lower()
    org = db.scalar(select(Organization).where(Organization.id == member.org_id).with_for_update())
    if not org:
        raise HTTPException(404, "Organization not found.")
    db.refresh(member)
    admin(member)
    if db.scalar(select(Member.id).where(Member.email == email)):
        raise HTTPException(409, "This address already has a Solaris account.")
    previous = db.scalars(select(Invitation).where(Invitation.org_id == org.id,
                          Invitation.email == email).with_for_update()).all()
    if any(item.expires > now() and item.status in {"pending", "approved"} for item in previous):
        raise HTTPException(409, "This address already has an active join request.")
    db.execute(delete(Invitation).where(Invitation.org_id == org.id, Invitation.email == email))
    token = secrets.token_urlsafe(32)
    db.add(Invitation(digest=digest(token), org_id=org.id, email=email, expires=now() + 86400))
    record(db, member, "invitation.sent", email)
    db.flush()
    mail.send_invitation(email, org.name, token)
    db.commit()
    return {"email": email}


@router.post("/invitations/status")
def status(data: Link, db: DB):
    return details(db, invitation_for(db, data.token))


@router.post("/invitations/request")
def request_access(data: Link, db: DB):
    item = invitation_for(db, data.token, lock=True)
    if item.status == "invited":
        item.status = "pending"
        db.commit()
    return details(db, item)


@router.post("/invitations/{request_id}/decision", status_code=204)
def review(request_id: str, data: Decision, member: Actor, db: DB):
    admin(member)
    item = db.scalar(select(Invitation).where(Invitation.org_id == member.org_id,
                     Invitation.digest == request_id).with_for_update())
    if not item or item.expires <= now():
        raise HTTPException(404, "Join request not found.")
    if item.status == data.status:
        return
    if item.status != "pending":
        raise HTTPException(409, "This request is no longer pending.")
    item.status = data.status
    record(db, member, f"request.{data.status}", item.email)
    db.commit()
