#!/usr/bin/env bash
# P3-036: a copy of As Built's photos and files (Supabase Storage), encrypted, stored next to the database backups.
# The database backup only has the files' records; this copies the files themselves, with a checksum for each.
# Runs once a day (from backup.yml). Kept: one copy a day for 30 days (files/<name>/<day>.tar.gpg) and its manifest.
#   NAME                       short name, e.g. asbuilt
#   S3_ENDPOINT                https://<project ref>.supabase.co/storage/v1/s3   (Supabase → Project Settings → Storage → S3)
#   S3_REGION                  the region shown on that page (e.g. ap-southeast-2)
#   S3_KEY_ID / S3_SECRET      an S3 access key made on that page (free; read access is all it needs)
#   BUCKETS                    space-separated storage buckets to copy (default: every bucket the key can see)
#   BACKUP_PASSPHRASE          the same passphrase as the database backups
#   R2_*/AWS_* or LOCAL_STORE  where copies go (see store.sh)
#   LOCAL_SOURCE               tests only: copy this folder instead of Supabase Storage
#   RUN_DETAIL_FILE            optional: where to write {"day", "files", "bytes", "sha256"} for HQ
# If the S3 key isn't set up, it says so and stops without pretending: HQ shows the files backup as "not set up".
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; . "$here/store.sh"
: "${NAME:?}" "${BACKUP_PASSPHRASE:?}"
day="$(date -u +%F)"; work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
mkdir -p "$work/files"

# 1. Copy every file (read-only), bucket by bucket
if [ -n "${LOCAL_SOURCE:-}" ]; then
  cp -a "$LOCAL_SOURCE"/. "$work/files/"
else
  if [ -z "${S3_ENDPOINT:-}" ] || [ -z "${S3_KEY_ID:-}" ] || [ -z "${S3_SECRET:-}" ]; then
    echo "::warning::$NAME files backup isn't set up yet (no Supabase Storage S3 key). See ops/RUNBOOK.md, Backing up As Built files."
    [ -n "${RUN_DETAIL_FILE:-}" ] && printf '{"day":"%s","files":null,"not_set_up":true}\n' "$day" > "$RUN_DETAIL_FILE"
    exit 3
  fi
  case "$S3_ENDPOINT" in https://*.supabase.co/storage/v1/s3) ;; *) echo "::error::S3_ENDPOINT should be https://<ref>.supabase.co/storage/v1/s3"; exit 1;; esac
  # Supabase Storage's own key, only for these reads (the store below keeps using the R2 key in AWS_*)
  sb() { AWS_ACCESS_KEY_ID="$S3_KEY_ID" AWS_SECRET_ACCESS_KEY="$S3_SECRET" AWS_DEFAULT_REGION="${S3_REGION:-us-east-1}" aws "$@" --endpoint-url "$S3_ENDPOINT"; }
  buckets="${BUCKETS:-$(sb s3api list-buckets --query 'Buckets[].Name' --output text)}"
  for b in $buckets; do
    [[ "$b" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "::error::Odd bucket name '$b'"; exit 1; }
    sb s3 sync "s3://$b" "$work/files/$b" --only-show-errors
  done
fi

# 2. A manifest: every file's path, size and SHA-256, so a restore can be checked file by file
( cd "$work/files" && find . -type f -print0 | sort -z | xargs -0 -r sha256sum ) > "$work/manifest.sha256"
count="$(wc -l < "$work/manifest.sha256" | tr -d ' ')"
bytes="$(du -sb "$work/files" | cut -f1)"
if [ "$count" -eq 0 ]; then echo "$NAME has no stored files yet: nothing to copy (recorded as an empty copy)."; fi

# 3. Pack and encrypt (AES-256, same passphrase as the database copies)
tar -C "$work" -cf "$work/files.tar" files manifest.sha256
gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 3 --symmetric --cipher-algo AES256 \
  -o "$work/files.tar.gpg" "$work/files.tar" 3<<<"$BACKUP_PASSPHRASE"
sum="$(sha256sum "$work/files.tar.gpg" | cut -d' ' -f1)"

# 4. Store the copy and a readable manifest of names and checksums (no file contents)
store_put "$work/files.tar.gpg" "files/$NAME/$day.tar.gpg"
store_put "$work/manifest.sha256" "files/$NAME/$day.manifest.sha256"
[ -n "${RUN_DETAIL_FILE:-}" ] && printf '{"day":"%s","files":%s,"bytes":%s,"sha256":"%s"}\n' "$day" "$count" "$bytes" "$sum" > "$RUN_DETAIL_FILE"
echo "Stored $NAME files for $day: $count files, $(numfmt --to=iec "$bytes" 2>/dev/null || echo "$bytes bytes")."

# 5. Tidy: copies older than 30 days
cutoff="$(date -u -d "${TODAY:-now} - 30 days" +%F)"
store_list "files/$NAME/" | while read -r f; do d="${f%%.*}"
  if [[ "$d" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] && [[ "$d" < "$cutoff" ]]; then store_rm "files/$NAME/$f" && echo "Removed old $f"; fi; done
