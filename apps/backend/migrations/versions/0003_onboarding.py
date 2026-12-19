"""Review invitations before enrollment and track recent session presence."""
from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("members", sa.Column("username", sa.String(80)))
    op.add_column("sessions", sa.Column("last_seen", sa.BigInteger()))
    op.add_column("invitations", sa.Column("status", sa.String(10), server_default="invited", nullable=False))


def downgrade():
    op.drop_column("invitations", "status")
    op.drop_column("sessions", "last_seen")
    op.drop_column("members", "username")
