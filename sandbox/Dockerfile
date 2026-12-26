# syntax=docker/dockerfile:1
FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76

WORKDIR /sandbox

# Create unprivileged non-root sandbox user (UID/GID 10001)
RUN groupadd -g 10001 sandbox \
    && useradd -u 10001 -g 10001 -m -s /usr/sbin/nologin sandbox

COPY requirements.txt /sandbox/requirements.txt
RUN pip install --no-cache-dir -r /sandbox/requirements.txt

COPY ast_validator.py base_strategy.py runner.py server.py /sandbox/
RUN chown -R 10001:10001 /sandbox

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOME=/tmp \
    TMPDIR=/tmp \
    OPENBLAS_NUM_THREADS=1 \
    OMP_NUM_THREADS=1 \
    MKL_NUM_THREADS=1 \
    NUMEXPR_NUM_THREADS=1 \
    MALLOC_ARENA_MAX=2

USER 10001:10001

EXPOSE 8090

CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8090", "--workers", "1", "--timeout-keep-alive", "30"]
