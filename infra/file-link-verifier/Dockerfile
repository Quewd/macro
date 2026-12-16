# Built on the server so the binary matches the host; two jobs at most, the site runs beside it. Build context is this folder.
FROM rust:1-slim-bookworm AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN cargo build --release --locked --jobs 2

FROM debian:bookworm-slim
RUN useradd --system --uid 10001 --no-create-home flv
COPY --from=build /src/target/release/file-link-verifier /usr/local/bin/file-link-verifier
USER 10001
EXPOSE 8099
ENTRYPOINT ["/usr/local/bin/file-link-verifier"]
