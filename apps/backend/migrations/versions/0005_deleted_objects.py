"""Keep retryable storage cleanup records for deleted vault files."""
from alembic import op
import sqlalchemy as sa

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("deleted_objects",
                    sa.Column("id", sa.String(36), primary_key=True),
                    sa.Column("org_id", sa.String(36), nullable=False),
                    sa.Column("cleanup_after", sa.BigInteger(), nullable=False))
    op.create_index("ix_deleted_objects_cleanup_after", "deleted_objects", ["cleanup_after"])


def downgrade():
    op.drop_table("deleted_objects")
