"""Expire abandoned upload reservations and authentication records."""
from sqlalchemy import delete, select

from . import storage
from .db import DeletedObject, Grant, Invitation, LoginSession, VaultFile, sessions
from .security import now


def discard_pending(db, cutoff: int):
    file = db.scalar(select(VaultFile).where(VaultFile.object_version.is_(None), VaultFile.created < cutoff)
                     .order_by(VaultFile.created).limit(1).with_for_update(skip_locked=True))
    if file is None:
        return False
    # A versioned bucket can contain several POSTs for one reservation. Delete
    # only this abandoned key's versions before releasing its database quota.
    storage.purge_versions(file)
    db.execute(delete(Grant).where(Grant.file_id == file.id))
    db.delete(file)
    return True


def clean():
    cutoff = now() - 86400
    with sessions()() as db:
        for table in (LoginSession, Invitation):
            db.execute(delete(table).where(table.expires <= now()))
        db.commit()
        while discard_pending(db, cutoff):
            db.commit()
        while item := db.scalar(select(DeletedObject).where(DeletedObject.cleanup_after <= now())
                                .limit(1).with_for_update(skip_locked=True)):
            storage.purge_versions(item)
            db.delete(item)
            db.commit()


if __name__ == "__main__":
    clean()
