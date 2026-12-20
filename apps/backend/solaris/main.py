from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError

from . import identity, onboarding, organization, recovery, vault

app = FastAPI(title="Solaris Vault", version="0.1.0")
app.include_router(identity.router, prefix="/api")
app.include_router(onboarding.router, prefix="/api")
app.include_router(vault.router, prefix="/api")
app.include_router(recovery.router, prefix="/api")
app.include_router(organization.router, prefix="/api")


@app.middleware("http")
async def browser_boundary(request: Request, call_next):
    # Browsers cannot set this header cross-origin without a CORS preflight.
    # Keep the frontend and API same-origin; do not enable permissive CORS.
    if request.method not in ("GET", "HEAD", "OPTIONS") and request.headers.get("X-Solaris-Request") != "1":
        return JSONResponse({"detail": "Missing Solaris request header."}, status_code=403)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.exception_handler(RequestValidationError)
async def invalid_request(request: Request, error: RequestValidationError):
    # Never echo invalid passwords or encryption material back in error responses.
    fields = ", ".join(str(item["loc"][-1]) for item in error.errors())
    return JSONResponse({"detail": f"Invalid input: {fields}."}, status_code=422)


@app.get("/api/health")
def health():
    return {"status": "ok"}
