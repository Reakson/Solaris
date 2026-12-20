"""Optional recovery key, secondary file grants and enrollment challenges."""
from alembic import op
import sqlalchemy as sa

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("members", sa.Column("recovery_public_key", sa.Text()))
    op.add_column("members", sa.Column("recovery_backup", sa.Text()))
    op.add_column("file_grants", sa.Column("recovery_wrapped_key", sa.Text()))
    op.add_column("sessions", sa.Column("recovery_proof", sa.String(64)))
    op.add_column("sessions", sa.Column("recovery_expires", sa.BigInteger()))


def downgrade():
    op.drop_column("sessions", "recovery_expires")
    op.drop_column("sessions", "recovery_proof")
    op.drop_column("file_grants", "recovery_wrapped_key")
    op.drop_column("members", "recovery_backup")
    op.drop_column("members", "recovery_public_key")
