"""initial organization vault"""
from alembic import op
import sqlalchemy as sa


revision = '0001'
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('organizations',
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('name', sa.String(length=100), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('audit_events',
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('org_id', sa.String(length=36), nullable=False),
    sa.Column('actor', sa.String(length=254), nullable=False),
    sa.Column('action', sa.String(length=64), nullable=False),
    sa.Column('subject', sa.String(length=254), nullable=False),
    sa.Column('created', sa.BigInteger(), nullable=False),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_audit_events_org_id'), 'audit_events', ['org_id'], unique=False)
    op.create_table('invitations',
    sa.Column('digest', sa.String(length=64), nullable=False),
    sa.Column('org_id', sa.String(length=36), nullable=False),
    sa.Column('email', sa.String(length=254), nullable=False),
    sa.Column('role', sa.String(length=10), nullable=False),
    sa.Column('expires', sa.BigInteger(), nullable=False),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('digest')
    )
    op.create_table('members',
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('org_id', sa.String(length=36), nullable=False),
    sa.Column('email', sa.String(length=254), nullable=False),
    sa.Column('password_hash', sa.Text(), nullable=False),
    sa.Column('role', sa.String(length=10), nullable=False),
    sa.Column('public_key', sa.Text(), nullable=False),
    sa.CheckConstraint("role IN ('admin','editor','reader')"),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('email'),
    sa.UniqueConstraint('org_id', 'id'),
    sa.UniqueConstraint('public_key')
    )
    op.create_index(op.f('ix_members_org_id'), 'members', ['org_id'], unique=False)
    op.create_table('sessions',
    sa.Column('digest', sa.String(length=64), nullable=False),
    sa.Column('member_id', sa.String(length=36), nullable=False),
    sa.Column('expires', sa.BigInteger(), nullable=False),
    sa.ForeignKeyConstraint(['member_id'], ['members.id'], ),
    sa.PrimaryKeyConstraint('digest')
    )
    op.create_table('vault_files',
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('org_id', sa.String(length=36), nullable=False),
    sa.Column('owner_id', sa.String(length=36), nullable=False),
    sa.Column('created', sa.BigInteger(), nullable=False),
    sa.Column('size', sa.BigInteger(), nullable=False),
    sa.Column('envelope_version', sa.Integer(), nullable=False),
    sa.Column('content_iv', sa.String(length=16), nullable=False),
    sa.Column('name_iv', sa.String(length=16), nullable=False),
    sa.Column('encrypted_name', sa.Text(), nullable=False),
    sa.Column('object_version', sa.Text(), nullable=True),
    sa.ForeignKeyConstraint(['org_id', 'owner_id'], ['members.org_id', 'members.id'], ),
    sa.ForeignKeyConstraint(['org_id'], ['organizations.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('org_id', 'id')
    )
    op.create_index(op.f('ix_vault_files_org_id'), 'vault_files', ['org_id'], unique=False)
    op.create_table('file_grants',
    sa.Column('file_id', sa.String(length=36), nullable=False),
    sa.Column('member_id', sa.String(length=36), nullable=False),
    sa.Column('org_id', sa.String(length=36), nullable=False),
    sa.Column('wrapped_key', sa.Text(), nullable=False),
    sa.ForeignKeyConstraint(['org_id', 'file_id'], ['vault_files.org_id', 'vault_files.id'], ),
    sa.ForeignKeyConstraint(['org_id', 'member_id'], ['members.org_id', 'members.id'], ),
    sa.PrimaryKeyConstraint('file_id', 'member_id')
    )


def downgrade():
    op.drop_table('file_grants')
    op.drop_index(op.f('ix_vault_files_org_id'), table_name='vault_files')
    op.drop_table('vault_files')
    op.drop_table('sessions')
    op.drop_index(op.f('ix_members_org_id'), table_name='members')
    op.drop_table('members')
    op.drop_table('invitations')
    op.drop_index(op.f('ix_audit_events_org_id'), table_name='audit_events')
    op.drop_table('audit_events')
    op.drop_table('organizations')
