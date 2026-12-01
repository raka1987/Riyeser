#!/usr/bin/env bash
# P3-036: practise restoring As Built's files into a throwaway folder and check every file against its checksum.
# Never writes back to Supabase Storage. Prints how long it took (for the recovery time target).
#   NAME, BACKUP_PASSPHRASE, R2_*/AWS_* or LOCAL_STORE   as for files-backup.sh
#   DATE=YYYY-MM-DD                                      a particular copy (default: the newest)
#   RUN_DETAIL_FILE                                      optional: {"day", "files", "checked", "seconds"} for HQ
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; . "$here/store.sh"
: "${NAME:?}" "${BACKUP_PASSPHRASE:?}"
start="$(date +%s)"; work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
day="${DATE:-$(store_list "files/$NAME/" | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}\.tar\.gpg$' | sort | tail -1 | cut -d. -f1)}"
[ -n "$day" ] || { echo "::error::No $NAME files copy to drill."; exit 1; }
store_get "files/$NAME/$day.tar.gpg" "$work/files.tar.gpg"
gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 3 -d -o "$work/files.tar" "$work/files.tar.gpg" 3<<<"$BACKUP_PASSPHRASE"
mkdir -p "$work/out" && tar -C "$work/out" -xf "$work/files.tar"
# every file must match its checksum, and nothing extra may appear
( cd "$work/out/files" && sha256sum --quiet -c ../manifest.sha256 ) || { echo "::error::$NAME files copy $day: a file doesn't match its checksum."; exit 1; }
listed="$(wc -l < "$work/out/manifest.sha256" | tr -d ' ')"; found="$(find "$work/out/files" -type f | wc -l | tr -d ' ')"
[ "$listed" = "$found" ] || { echo "::error::$NAME files copy $day: $found files, but the manifest lists $listed."; exit 1; }
secs=$(( $(date +%s) - start ))
[ -n "${RUN_DETAIL_FILE:-}" ] && printf '{"day":"%s","files":%s,"checked":%s,"seconds":%s}\n' "$day" "$listed" "$found" "$secs" > "$RUN_DETAIL_FILE"
echo "Restore drill of $NAME files from $day: $found files restored and every checksum matched, in ${secs}s."
