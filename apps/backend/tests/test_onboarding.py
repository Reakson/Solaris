import base64
from unittest.mock import Mock

import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from solaris import identity, mail, onboarding
from solaris.db import Base, database


@pytest.fixture
def application(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'onboarding.db'}")
    Base.metadata.create_all(engine)
    sessions = sessionmaker(engine, expire_on_commit=False)

    def test_database():
        with sessions() as session:
            yield session

    app = FastAPI()
    app.include_router(identity.router, prefix="/api")
    app.include_router(onboarding.router, prefix="/api")
    app.dependency_overrides[database] = test_database
    yield app
    engine.dispose()


def credentials(email):
    key = rsa.generate_private_key(public_exponent=65537, key_size=3072).public_key()
    return {
        "email": email,
        "password": "sample enrollment password",
        "public_key": base64.b64encode(key.public_bytes(Encoding.DER, PublicFormat.SubjectPublicKeyInfo)).decode(),
    }


@pytest.mark.parametrize("decision", ["approved", "denied"])
def test_enrollment_requires_the_inviting_organizations_approval(application, monkeypatch, decision):
    outbox = Mock()
    monkeypatch.setattr(mail, "send_invitation", outbox)
    with (TestClient(application, base_url="https://testserver") as admin,
          TestClient(application, base_url="https://testserver") as guest,
          TestClient(application, base_url="https://testserver") as other_admin):
        assert admin.post("/api/register", json={**credentials("owner@example.org"), "organization": "Lotus"}).status_code == 201
        assert other_admin.post("/api/register", json={**credentials("other@example.org"), "organization": "Other"}).status_code == 201

        email = "teammate@example.org"
        assert admin.post("/api/invitations", json={"email": email}).status_code == 201
        outbox.assert_called_once()
        recipient, organization, token = outbox.call_args.args
        assert (recipient, organization) == (email, "Lotus")
        enrollment = {**credentials(email), "invitation": token}

        assert guest.post("/api/invitations/request", json={"token": token}).json()["status"] == "pending"
        assert guest.post("/api/register", json=enrollment).status_code == 403
        assert guest.get("/api/me").status_code == 401

        pending, = admin.get("/api/organization/monitor").json()["requests"]
        review = f"/api/invitations/{pending['id']}/decision"
        assert other_admin.post(review, json={"status": "approved"}).status_code == 404
        assert admin.post(review, json={"status": decision}).status_code == 204
        result = guest.post("/api/register", json=enrollment)

        if decision == "denied":
            assert result.status_code == 403
            assert guest.get("/api/me").status_code == 401
        else:
            assert result.status_code == 201
            profile = guest.get("/api/me").json()
            assert (profile["email"], profile["organization"], profile["role"]) == (email, "Lotus", "reader")
            assert guest.post("/api/register", json=enrollment).status_code == 400
