import base64
import hmac
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import boto3
import pytest
from alembic import command
from alembic.config import Config
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from fastapi.testclient import TestClient
from moto import mock_aws

from solaris import mail, storage
from solaris.db import DeletedObject, LoginSession, sessions
from sqlalchemy import update
from solaris.main import app
from solaris.maintenance import clean, discard_pending
from solaris.security import now


def b64(data):
    return base64.b64encode(data).decode()


@pytest.fixture
def bucket(tmp_path, monkeypatch):
    settings = {
        "DATABASE_URL": f"sqlite:///{tmp_path / 'vault.db'}", "S3_BUCKET": "solaris-vault",
        "COOKIE_SECURE": "false", "AWS_ACCESS_KEY_ID": "testing", "AWS_SECRET_ACCESS_KEY": "testing",
    }
    for name, value in settings.items():
        monkeypatch.setenv(name, value)
    for name in ("S3_ENDPOINT", "S3_PUBLIC_ENDPOINT"):
        monkeypatch.delenv(name, raising=False)
    sessions.cache_clear()
    storage.client.cache_clear()
    command.upgrade(Config(str(Path(__file__).resolve().parents[1] / "alembic.ini")), "head")
    with mock_aws():
        s3 = boto3.client("s3", region_name="us-east-1")
        s3.create_bucket(Bucket="solaris-vault")
        s3.put_bucket_versioning(Bucket="solaris-vault", VersioningConfiguration={"Status": "Enabled"})
        yield s3
    storage.client.cache_clear()
    sessions().kw["bind"].dispose()
    sessions.cache_clear()


def browser():
    return TestClient(app, headers={"X-Solaris-Request": "1"})


def register(client, email, **fields):
    key = rsa.generate_private_key(public_exponent=65537, key_size=3072).public_key()
    return client.post("/api/register", json={
        "email": email, "password": "sample test password", "organization": "Example",
        "public_key": b64(key.public_bytes(Encoding.DER, PublicFormat.SubjectPublicKeyInfo)), **fields,
    })


def test_upload_share_and_revoke(bucket, monkeypatch):
    owner, reader, outsider = browser(), browser(), browser()
    assert register(owner, "owner@example.org").status_code == 201
    outbox = []
    monkeypatch.setattr(mail, "send_invitation", lambda *args: outbox.append(args))
    assert owner.post("/api/invitations", json={"email": "reader@example.org"}).status_code == 201
    invitation = outbox[0][-1]
    assert register(reader, "reader@example.org", invitation=invitation).status_code == 403
    assert reader.post("/api/invitations/request", json={"token": invitation}).json()["status"] == "pending"
    request_id = owner.get("/api/organization/monitor").json()["requests"][0]["id"]
    foreign = register(outsider, "foreign@example.org").json()["id"]
    decision = f"/api/invitations/{request_id}/decision"
    assert outsider.post(decision, json={"status": "approved"}).status_code == 404
    assert owner.post(decision, json={"status": "approved"}).status_code == 204
    assert register(reader, "wrong@example.org", invitation=invitation).status_code == 400
    recipient = register(reader, "reader@example.org", invitation=invitation).json()["id"]
    assert reader.get("/api/organization/monitor").status_code == 403
    assert reader.post(decision, json={"status": "approved"}).status_code == 403
    assert register(browser(), "reader@example.org", invitation=invitation).status_code == 400
    envelope = {"envelope_version": 1, "size": 32, "content_iv": b64(b"a" * 12), "name_iv": b64(b"b" * 12),
                "encrypted_name": b64(b"n" * 20), "wrapped_key": b64(b"k" * 384)}
    assert reader.post("/api/files", json=envelope).status_code == 403
    role_path = f"/api/members/{recipient}/role"
    promote = {"previous_role": "reader", "role": "admin"}
    assert reader.patch(role_path, json=promote).status_code == 403
    assert outsider.patch(role_path, json=promote).status_code == 404
    owner_id = owner.get("/api/me").json()["id"]
    assert owner.patch(f"/api/members/{owner_id}/role", json={"role":"reader", "previous_role":"admin"}).status_code == 409
    assert owner.patch(role_path, json=promote).status_code == 204
    assert reader.get("/api/organization/monitor").status_code == 200
    assert owner.patch(role_path, json={"role":"editor", "previous_role":"reader"}).status_code == 409
    assert owner.patch(role_path, json={"role":"reader", "previous_role":"admin"}).status_code == 204
    assert reader.get("/api/organization/monitor").status_code == 403
    assert any(e["action"] == "member.role.reader" for e in owner.get("/api/audit").json())
    assert owner.post("/api/files", json={**envelope, "name_iv": envelope["content_iv"]}).status_code == 422
    reservation = owner.post("/api/files", json=envelope).json()
    monkeypatch.setenv("ORG_QUOTA_BYTES", "32")
    assert owner.post("/api/files", json=envelope).status_code == 409
    path = "/api/files/" + reservation["id"]
    obj = {"Bucket": "solaris-vault", "Key": reservation["upload"]["fields"]["key"]}
    assert owner.get("/api/files").json() == []
    assert owner.post(path + "/complete").status_code == 409
    bucket.put_object(**obj, Body=b"short")
    assert owner.post(path + "/complete").status_code == 409
    version = bucket.put_object(**obj, Body=b"x" * 32)["VersionId"]
    assert owner.post(path + "/complete").status_code == 204
    bucket.put_object(**obj, Body=b"z" * 32)
    assert owner.post(path + "/complete").status_code == 204
    assert reader.post(path + "/download").status_code == 404
    assert owner.put(path + "/grants/" + foreign, json={"wrapped_key": envelope["wrapped_key"]}).status_code == 404
    assert outsider.get("/api/files").json() == []
    assert outsider.post(path + "/download").status_code == 404
    grant = path + "/grants/" + recipient
    assert owner.put(grant, json={"wrapped_key": envelope["wrapped_key"]}).status_code == 204
    assert reader.get("/api/files").json()[0]["id"] == reservation["id"]
    assert reader.get(path + "/grants").status_code == 403
    url = reader.post(path + "/download").json()["url"]
    assert reader.post(path + "/download?purpose=preview").status_code == 200
    assert parse_qs(urlsplit(url).query)["versionId"] == [version]
    assert owner.delete(grant).status_code == 204
    assert reader.get("/api/files").json() == []
    assert reader.post(path + "/download").status_code == 404
    events = [e["action"] for e in owner.get("/api/audit").json()]
    assert events.count("file.uploaded") == 1
    assert "access.revoked" in events
    assert "preview.authorized" in events and "download.authorized" in events
    assert reader.get("/api/audit").status_code == 403
    assert len(outsider.get("/api/members").json()) == 1
    abandoned = outsider.post("/api/files", json=envelope).json()
    unused = {"Bucket": "solaris-vault", "Key": abandoned["upload"]["fields"]["key"]}
    bucket.put_object(**unused, Body=b"x" * 32)
    with sessions()() as db:
        assert not discard_pending(db, now() - 86400)
        assert discard_pending(db, now() + 1)
        db.commit()
        assert not discard_pending(db, now() + 1)
    assert "Versions" not in bucket.list_object_versions(Bucket=unused["Bucket"], Prefix=unused["Key"])
    assert owner.get("/api/files").json()[0]["id"] == reservation["id"]
    assert owner.put(grant, json={"wrapped_key": envelope["wrapped_key"]}).status_code == 204
    assert reader.delete(path).status_code == 403
    assert owner.patch(role_path, json=promote).status_code == 204
    assert reader.delete(path).status_code == 404  # A shared file, even for an admin.
    assert outsider.delete(path).status_code == 404
    assert owner.delete(path).status_code == 204
    assert owner.get("/api/files").json() == reader.get("/api/files").json() == []
    assert reader.post(path + "/download").status_code == 404
    assert owner.post(path + "/complete").status_code == 404
    assert owner.delete(path).status_code == 404
    assert [e["action"] for e in owner.get("/api/audit").json()].count("file.deleted") == 1
    assert "Versions" not in bucket.list_object_versions(Bucket=obj["Bucket"], Prefix=obj["Key"])
    assert owner.post("/api/files", json=envelope).status_code == 201  # Quota reclaimed immediately.
    # A replay of an unexpired POST cannot bring the file back. A later sweep
    # removes any such orphan ciphertext once the upload window has passed.
    bucket.put_object(**obj, Body=b"y" * 32)
    with sessions()() as db:
        db.get(DeletedObject, reservation["id"]).cleanup_after = now() - 1
        db.commit()
    clean()
    assert "Versions" not in bucket.list_object_versions(Bucket=obj["Bucket"], Prefix=obj["Key"])


def test_session_boundaries(bucket):
    client = browser()
    assert client.get("/api/me").status_code == 401
    assert register(client, "admin@example.org").status_code == 201
    cookie = client.cookies["solaris_session"]
    assert client.post("/api/logout", headers={"X-Solaris-Request": ""}).status_code == 403
    assert client.post("/api/logout").status_code == 204
    assert client.get("/api/me", headers={"cookie": f"solaris_session={cookie}"}).status_code == 401
    credentials = {"email": "admin@example.org", "password": "wrong"}
    assert client.post("/api/login", json=credentials).status_code == 401
    assert client.post("/api/login", json={**credentials, "password": "sample test password"}).status_code == 200


def test_owner_controls_and_auditor_boundaries(bucket, monkeypatch):
    owner, admin, auditor, outsider = browser(), browser(), browser(), browser()
    creator = register(owner, "founder@example.org").json()
    assert creator["role"] == "owner"
    other = register(outsider, "other@example.org").json()
    tokens = []
    monkeypatch.setattr(mail, "send_invitation", lambda *args: tokens.append(args[-1]))

    def join(client, email):
        assert owner.post("/api/invitations", json={"email": email}).status_code == 201
        client.post("/api/invitations/request", json={"token": tokens[-1]})
        request_id = owner.get("/api/organization/monitor").json()["requests"][0]["id"]
        owner.post(f"/api/invitations/{request_id}/decision", json={"status": "approved"})
        return register(client, email, invitation=tokens[-1]).json()["id"]

    def change(client, target, previous, role):
        return client.patch(f"/api/members/{target}/role", json={"previous_role": previous, "role": role}).status_code

    admin_id = join(admin, "admin@example.org")
    auditor_id = join(auditor, "audit@example.org")
    assert change(owner, admin_id, "reader", "admin") == 204
    assert change(admin, creator["id"], "owner", "reader") == 403
    assert change(admin, auditor_id, "reader", "admin") == 403
    assert change(owner, admin_id, "admin", "owner") == 422
    envelope = {"envelope_version": 1, "size": 32, "content_iv": b64(b"a" * 12), "name_iv": b64(b"b" * 12),
                "encrypted_name": b64(b"n" * 20), "wrapped_key": b64(b"k" * 384)}
    reservation = owner.post("/api/files", json=envelope).json()
    path = "/api/files/" + reservation["id"]
    obj = {"Bucket": "solaris-vault", "Key": reservation["upload"]["fields"]["key"]}
    bucket.put_object(**obj, Body=b"x" * 32)
    assert owner.post(path + "/complete").status_code == 204
    grant = path + "/grants/" + auditor_id
    assert owner.put(grant, json={"wrapped_key": envelope["wrapped_key"]}).status_code == 204
    assert auditor.get("/api/organization/security").status_code == 403
    assert change(admin, auditor_id, "reader", "auditor") == 204
    assert auditor.get("/api/audit").status_code == 200
    report = auditor.get("/api/organization/security").json()
    assert (report["granted"], report["role_changes"]) == (1, 2)
    assert outsider.get("/api/organization/security").json()["granted"] == 0
    for url in ("/api/files", "/api/members", "/api/organization/monitor", "/api/recovery"):
        assert auditor.get(url).status_code == 403
    assert auditor.post(path + "/download").status_code == 403
    assert auditor.post("/api/files", json=envelope).status_code == 403
    assert auditor.post("/api/invitations", json={"email": "test@example.org"}).status_code == 403
    assert owner.put(grant, json={"wrapped_key": envelope["wrapped_key"]}).status_code == 403
    assert owner.delete(grant).status_code == 204
    assert change(admin, auditor_id, "auditor", "reader") == 204
    assert auditor.get("/api/files").json() == []

    transfer = "/api/organization/transfer"
    data = {"member_id": admin_id, "password": "sample test password"}
    assert admin.post(transfer, json=data).status_code == 403
    assert owner.post(transfer, json={**data, "member_id": other["id"]}).status_code == 409
    assert owner.post(transfer, json={**data, "member_id": auditor_id}).status_code == 409
    assert owner.post(transfer, json={**data, "password": "wrong"}).status_code == 403
    assert owner.post(transfer, json=data).status_code == 204
    assert owner.get("/api/me").json()["role"] == "admin"
    assert admin.get("/api/me").json()["role"] == "owner"
    assert admin.post(path + "/download").status_code == 404
    assert any(e["action"] == "organization.transferred" for e in owner.get("/api/audit").json())

    def remove(client, name="Example", password="sample test password"):
        return client.request("DELETE", "/api/organization", json={"name": name, "password": password}).status_code

    assert remove(owner) == 403
    assert remove(admin, name="Wrong organization") == 409
    assert remove(admin, password="wrong") == 403
    assert remove(admin) == 204
    for client in (owner, admin, auditor):
        assert client.get("/api/me").status_code == 401
    assert outsider.get("/api/me").status_code == 200
    assert "Versions" not in bucket.list_object_versions(Bucket=obj["Bucket"], Prefix=obj["Key"])


def test_recovery_requires_original_key_and_current_grants(bucket):
    owner, other_session = browser(), browser()
    original = rsa.generate_private_key(public_exponent=65537, key_size=3072)
    secondary = rsa.generate_private_key(public_exponent=65537, key_size=3072)
    email = "recovery@example.org"
    pub = b64(original.public_key().public_bytes(Encoding.DER, PublicFormat.SubjectPublicKeyInfo))
    assert register(owner, email, public_key=pub).status_code == 201
    assert other_session.post("/api/login", json={"email": email, "password": "sample test password"}).status_code == 200
    data = {"public_key": b64(secondary.public_key().public_bytes(Encoding.DER, PublicFormat.SubjectPublicKeyInfo)),
            "backup": b64(b"x" * 1800)}

    def prepare():
        setup = owner.post("/api/recovery/prepare", json=data).json()
        secret = original.decrypt(base64.b64decode(setup["challenge"]), padding.OAEP(
            mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=b"solaris:recovery:v1"))
        proof = hmac.digest(secret, data["public_key"].encode("ascii"), "sha256").hex()
        return {**data, "proof": proof, "grants": {key: b64(b"r" * 384) for key in setup["grants"]}}

    url = "/api/recovery"
    assert browser().get(url).status_code == 401
    stale = prepare()
    envelope = {"envelope_version": 1, "size": 32, "content_iv": b64(b"a" * 12), "name_iv": b64(b"b" * 12),
                "encrypted_name": b64(b"n" * 20), "wrapped_key": b64(b"k" * 384)}
    reservation = owner.post("/api/files", json=envelope).json()
    assert owner.put(url, json=stale).status_code == 409
    current = prepare()
    assert reservation["id"] in current["grants"]
    assert other_session.put(url, json=current).status_code == 409
    assert owner.put(url, json={**current, "proof": "0" * 64}).status_code == 409
    assert owner.put(url, json={**current, "grants": {}}).status_code == 409
    assert owner.get(url).status_code == 404
    assert owner.put(url, json=current).status_code == 204
    assert owner.put(url, json=current).status_code == 409
    assert other_session.get(url).json() == data
    assert owner.get("/api/me").json()["public_key"] == pub
    assert owner.post("/api/files", json=envelope).status_code == 409


def test_denial_presence_and_mail_failure(bucket, monkeypatch):
    from fastapi import HTTPException
    from solaris.db import Invitation
    from solaris.security import digest

    admin, visitor = browser(), browser()
    register(admin, "owner@example.org", username="Ari")
    roster = admin.get("/api/organization/monitor").json()["members"]
    assert len(roster) == 1 and roster[0]["username"] == "Ari" and roster[0]["online"]
    with sessions()() as db:
        db.execute(update(LoginSession).values(last_seen=now() - 100))
        db.commit()
    assert not admin.get("/api/organization/monitor").json()["members"][0]["online"]
    assert admin.post("/api/presence").json() == {"role": "owner", "recovery_public_key": None, "password_unlock": False}
    assert admin.get("/api/organization/monitor").json()["members"][0]["online"]
    tokens = []
    monkeypatch.setattr(mail, "send_invitation", lambda *args: tokens.append(args[-1]))
    data = {"email": "visitor@example.org"}
    assert admin.post("/api/invitations", json=data).status_code == 201
    link = {"token": tokens[0]}

    def fail(*args):
        raise HTTPException(503, "Mail unavailable")

    monkeypatch.setattr(mail, "send_invitation", fail)
    assert admin.post("/api/invitations", json=data).status_code == 503
    assert visitor.post("/api/invitations/status", json=link).json()["status"] == "invited"
    assert admin.get("/api/organization/monitor").json()["requests"] == []
    visitor.post("/api/invitations/request", json=link)
    request_id = admin.get("/api/organization/monitor").json()["requests"][0]["id"]
    assert admin.post(f"/api/invitations/{request_id}/decision", json={"status": "denied"}).status_code == 204
    assert visitor.post("/api/invitations/request", json=link).json()["status"] == "denied"
    assert register(visitor, data["email"], invitation=tokens[0]).status_code == 403
    with sessions()() as db:
        db.get(Invitation, digest(tokens[0])).expires = now() - 1
        db.commit()
    assert visitor.post("/api/invitations/status", json=link).status_code == 400
