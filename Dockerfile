# The tracker without a desktop, for a computer that is always on. See "Docker" in README.md.
FROM python:3.12-slim

WORKDIR /app
COPY pyproject.toml README.md LICENSE ./
COPY src ./src
RUN pip install --no-cache-dir .

# The data folder belongs to an ordinary user, and so does a new volume mounted there.
RUN useradd --create-home tracker && mkdir /data && chown tracker:tracker /data
USER tracker
VOLUME /data
ENV NIKON_TRACKER_DB=/data/tracker.db

EXPOSE 8470
HEALTHCHECK --interval=1m --timeout=5s --start-period=20s \
  CMD ["python", "-c", "import urllib.request as r; r.urlopen('http://127.0.0.1:8470/healthz', timeout=4)"]

# Refuses to start without NIKON_TRACKER_PASSWORD, since other devices can reach it.
CMD ["nikon-tracker", "start", "--headless", "--host", "0.0.0.0"]
