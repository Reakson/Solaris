"""Index recipient vault listings as well as owner-side file access lookups."""
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    op.create_index("ix_file_grants_member_file", "file_grants", ["member_id", "file_id"])


def downgrade():
    op.drop_index("ix_file_grants_member_file", table_name="file_grants")
