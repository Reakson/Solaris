"""Keep the public client-side password salt for cross-browser unlock."""
from alembic import op
import sqlalchemy as sa

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("members", sa.Column("unlock_salt", sa.String(24)))


def downgrade():
    op.drop_column("members", "unlock_salt")
