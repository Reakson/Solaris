# Local S3-compatible storage for development; build the pinned upstream release.
FROM golang:1.25-bookworm AS build
WORKDIR /src
RUN curl -fsSL https://codeload.github.com/minio/minio/tar.gz/9e49d5e7a648f00e26f2246f4dc28e6b07f8c84a -o release.tgz \
    && echo "45521908307306e925c98d629e1c17d78c8b72b6ee242b1bfb1409f7d8ee5841  release.tgz" | sha256sum -c - \
    && tar -xzf release.tgz --strip-components=1 && rm release.tgz
RUN CGO_ENABLED=0 go build -trimpath -o /minio .

FROM debian:bookworm-slim
COPY --from=build /minio /usr/local/bin/minio
ENTRYPOINT ["minio"]
