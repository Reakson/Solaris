"""Protect one owner per workspace and support read-only auditors."""
from alembic import op
import sqlalchemy as sa

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def role_check(condition):
    if op.get_bind().dialect.name == "sqlite":
        # The original SQLite check was unnamed. Name it during reflection.
        with op.batch_alter_table("members", naming_convention={"ck": "members_role_check"}) as batch:
            batch.drop_constraint("members_role_check", type_="check")
            batch.create_check_constraint("members_role_check", condition)
    else:
        op.drop_constraint("members_role_check", "members", type_="check")
        op.create_check_constraint("members_role_check", "members", condition)


def upgrade():
    role_check("role IN ('owner','admin','editor','reader','auditor')")
    # Pick the earliest enrolled current admin, not a former admin who lost privileges.
    op.execute("""
        UPDATE members SET role = 'owner' WHERE id IN (
            SELECT id FROM (
                SELECT m.id, row_number() OVER (
                    PARTITION BY m.org_id ORDER BY
                    CASE WHEN min(a.created) IS NULL THEN 1 ELSE 0 END, min(a.created), m.id
                ) AS position_in_org
                FROM members m LEFT JOIN audit_events a
                  ON a.org_id=m.org_id AND a.subject=m.id AND a.action='member.enrolled'
                WHERE m.role='admin' GROUP BY m.org_id, m.id
            ) ranked WHERE position_in_org=1
        )
    """)
    condition = sa.text("role = 'owner'")
    op.create_index("uq_organization_owner", "members", ["org_id"], unique=True,
                    postgresql_where=condition, sqlite_where=condition)


def downgrade():
    if op.get_bind().scalar(sa.text("SELECT count(*) FROM members WHERE role='auditor'")):
        raise RuntimeError("Reassign auditors before downgrading to a schema without auditors.")
    op.drop_index("uq_organization_owner", table_name="members")
    op.execute("UPDATE members SET role='admin' WHERE role='owner'")
    role_check("role IN ('admin','editor','reader')")
