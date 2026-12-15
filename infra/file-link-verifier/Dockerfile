# Built on the server (aarch64) so the binary matches the host. Build context is this folder.
FROM rust:1-slim-bookworm AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN cargo build --release --locked

FROM debian:bookworm-slim
RUN useradd --system --uid 10001 --no-create-home flv
COPY --from=build /src/target/release/file-link-verifier /usr/local/bin/file-link-verifier
USER 10001
EXPOSE 8099
ENTRYPOINT ["/usr/local/bin/file-link-verifier"]
