# CPU text encoder for media search (CLIP ViT-B/32). Build for the server (aarch64):
#   docker buildx build --platform linux/arm64 -t quewd-media-encoder:clip-b32-1 --load tooling/media-encoder
# The weights are baked in at build time; the container never downloads anything.
FROM python:3.11-slim-bookworm AS build
ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
RUN python -m venv /opt/venv
ENV PATH=/opt/venv/bin:$PATH
COPY requirements.lock /tmp/requirements.lock
RUN pip install -r /tmp/requirements.lock
WORKDIR /src
COPY clipmodel.py bake_model.py ./
RUN python bake_model.py /opt/model

FROM python:3.11-slim-bookworm
ENV PATH=/opt/venv/bin:$PATH \
    MODEL_DIR=/opt/model \
    HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 \
    TOKENIZERS_PARALLELISM=false PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
RUN useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin encoder
COPY --from=build /opt/venv /opt/venv
COPY --from=build /opt/model /opt/model
WORKDIR /app
COPY clipmodel.py query_encoder.py ./
USER 10001
# Listens inside the container network only: nothing is published to the host.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["python", "-c", "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8099/health', timeout=4).status == 200 else 1)"]
CMD ["python", "query_encoder.py", "--serve", "8099", "--host", "0.0.0.0"]
