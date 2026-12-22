# Backup service image. Based on postgres:17.11-alpine to get a pg_dump of the SAME
# major version as the server (avoids dump incompatibilities).
# Adds gnupg (AES256 encryption) and rclone (upload to Google Drive).
FROM postgres:17.12-alpine@sha256:f9cf3e1f0066f0eb0c48707d864f0ac5941e9ff454a072077d97a4d278d07d73

# supercronic replaces busybox crond: crond needs root (setuid/setgid to the job's user),
# supercronic runs as any user, logs to stdout and accepts the same cron syntax.
RUN apk add --no-cache gnupg rclone tzdata supercronic

COPY scripts/backup/backup.sh /usr/local/bin/backup.sh
COPY scripts/backup/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/backup.sh /usr/local/bin/entrypoint.sh

# Runs as the (already existing) postgres user, uid 70. No root, no capabilities needed.
# HOME holds the rclone config, the gpg home and the env file; it is writable by uid 70 and
# is meant to be a tmpfs in Compose (nothing in it must survive a restart).
ENV HOME=/backup \
    GNUPGHOME=/backup/.gnupg
RUN mkdir -p /backup && chown 70:70 /backup && chmod 700 /backup
USER 70:70

# Replaces the postgres image's entrypoint (we do not start a server here).
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
