from alembic import context
from sqlalchemy import create_engine
from solaris.db import Base, database_url

with create_engine(database_url()).connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()
