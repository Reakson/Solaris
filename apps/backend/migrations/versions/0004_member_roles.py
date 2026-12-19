"""Roles belong to enrolled members, not invitations."""
from alembic import op
import sqlalchemy as sa

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade():
    op.drop_column("invitations", "role")


def downgrade():
    op.add_column("invitations", sa.Column("role", sa.String(10), server_default="reader", nullable=False))
