FROM python:3.12-slim
WORKDIR /app
COPY pyproject.toml alembic.ini ./
COPY solaris solaris
COPY migrations migrations
RUN pip install --no-cache-dir .
CMD ["uvicorn", "solaris.main:app", "--host", "0.0.0.0", "--port", "8000"]
