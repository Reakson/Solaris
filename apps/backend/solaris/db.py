import os
from functools import lru_cache
from uuid import uuid4

from sqlalchemy import (
    BigInteger, CheckConstraint, ForeignKey, ForeignKeyConstraint, Index,
    String, Text, UniqueConstraint, create_engine, text,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker


def new_id() -> str:
    return str(uuid4())


class Base(DeclarativeBase):
    pass


class Organization(Base):
    __tablename__ = "organizations"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(100))


class Member(Base):
    __tablename__ = "members"
    __table_args__ = (
        UniqueConstraint("org_id", "id"),
        CheckConstraint("role IN ('owner','admin','editor','reader','auditor')", name="members_role_check"),
        Index("uq_organization_owner", "org_id", unique=True,
              postgresql_where=text("role = 'owner'"), sqlite_where=text("role = 'owner'")),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    org_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    username: Mapped[str | None] = mapped_column(String(80))
    password_hash: Mapped[str] = mapped_column(Text)
    role: Mapped[str] = mapped_column(String(10))
    public_key: Mapped[str] = mapped_column(Text, unique=True)
    recovery_public_key: Mapped[str | None] = mapped_column(Text)
    recovery_backup: Mapped[str | None] = mapped_column(Text)
    unlock_salt: Mapped[str | None] = mapped_column(String(24))


class LoginSession(Base):
    __tablename__ = "sessions"
    digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    member_id: Mapped[str] = mapped_column(ForeignKey("members.id"))
    expires: Mapped[int] = mapped_column(BigInteger)
    last_seen: Mapped[int | None] = mapped_column(BigInteger)
    recovery_proof: Mapped[str | None] = mapped_column(String(64))
    recovery_expires: Mapped[int | None] = mapped_column(BigInteger)


class Invitation(Base):
    __tablename__ = "invitations"
    digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"))
    email: Mapped[str] = mapped_column(String(254))
    status: Mapped[str] = mapped_column(String(10), server_default="invited")
    expires: Mapped[int] = mapped_column(BigInteger)


class VaultFile(Base):
    __tablename__ = "vault_files"
    __table_args__ = (
        UniqueConstraint("org_id", "id"),
        ForeignKeyConstraint(["org_id", "owner_id"], ["members.org_id", "members.id"]),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    org_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    owner_id: Mapped[str] = mapped_column(String(36))
    created: Mapped[int] = mapped_column(BigInteger)
    size: Mapped[int] = mapped_column(BigInteger)
    envelope_version: Mapped[int]
    content_iv: Mapped[str] = mapped_column(String(16))
    name_iv: Mapped[str] = mapped_column(String(16))
    encrypted_name: Mapped[str] = mapped_column(Text)
    object_version: Mapped[str | None] = mapped_column(Text)


class DeletedObject(Base):
    """Storage cleanup record; no file metadata or decryption grants remain."""
    __tablename__ = "deleted_objects"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    org_id: Mapped[str] = mapped_column(String(36))
    cleanup_after: Mapped[int] = mapped_column(BigInteger, index=True)


class Grant(Base):
    __tablename__ = "file_grants"
    __table_args__ = (
        Index("ix_file_grants_member_file", "member_id", "file_id"),
        ForeignKeyConstraint(["org_id", "file_id"], ["vault_files.org_id", "vault_files.id"]),
        ForeignKeyConstraint(["org_id", "member_id"], ["members.org_id", "members.id"]),
    )
    file_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    member_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    org_id: Mapped[str] = mapped_column(String(36))
    wrapped_key: Mapped[str] = mapped_column(Text)
    recovery_wrapped_key: Mapped[str | None] = mapped_column(Text)


class AuditEvent(Base):
    __tablename__ = "audit_events"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    org_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    actor: Mapped[str] = mapped_column(String(254))
    action: Mapped[str] = mapped_column(String(64))
    subject: Mapped[str] = mapped_column(String(254))
    created: Mapped[int] = mapped_column(BigInteger)


def database_url() -> str:
    return os.environ["DATABASE_URL"]


@lru_cache
def sessions():
    return sessionmaker(create_engine(database_url(), pool_pre_ping=True), expire_on_commit=False)


def database():
    with sessions()() as db:
        yield db
