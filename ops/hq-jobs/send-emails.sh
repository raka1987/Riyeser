#!/usr/bin/env bash
# Sends the emails Riyeser HQ has queued (public.email_outbox), then marks each one sent or failed (3 tries), through
# either Resend's HTTP API or an ordinary mailbox over SMTP (e.g. info@riyeser.com on Namecheap Private Email).
# Dormant until one is set up: with neither it says so and leaves everything queued, without failing.
#   DB_URL           the Riyeser Team database's connection string (the TEAM_DB_URL secret; never printed)
#   RESEND_API_KEY   Resend API key (a GitHub secret). Used when set, with EMAIL_FROM.
#   SMTP_USER        a mailbox to send from over SMTP (a GitHub secret, e.g. info@riyeser.com). Used when Resend isn't set up.
#   SMTP_PASSWORD    that mailbox's (application) password (a GitHub secret; never printed)
#   SMTP_HOST, SMTP_PORT  default mail.privateemail.com and 465 (implicit TLS), Namecheap Private Email's
#   EMAIL_FROM       the sending address on riyeser.com (shown as "Riyeser Support"); with SMTP it defaults to SMTP_USER
#   RESEND_URL       only for tests (default https://api.resend.com/emails); SMTP_URL only for tests (default smtps://HOST:PORT)
#   SMTP_BATCH       emails per run over SMTP (default 60: Namecheap Private Email allows 500 an hour per mailbox)
# Privacy: never prints email addresses, subjects or message text. Only ids, counts and HTTP status codes.
set -euo pipefail
: "${DB_URL:?}"
PSQL="${PSQL:-psql}"
RESEND_URL="${RESEND_URL:-https://api.resend.com/emails}"
q() { "$PSQL" "$DB_URL" -X -q -At -v ON_ERROR_STOP=1 -c "$1"; }

if [ "$(q "select to_regclass('public.email_outbox') is not null")" != "t" ]; then
  echo "::notice::No email outbox yet: run the latest team-chat.sql in Supabase first (ops/RUNBOOK.md)."; exit 0
fi
queued="$(q "select count(*) from public.email_outbox where status = 'queued'")"
if [ -n "${RESEND_API_KEY:-}" ] && [ -n "${EMAIL_FROM:-}" ]; then via=resend; batch=200
elif [ -n "${SMTP_USER:-}" ] && [ -n "${SMTP_PASSWORD:-}" ]; then via=smtp; batch="${SMTP_BATCH:-60}"; EMAIL_FROM="${EMAIL_FROM:-$SMTP_USER}"
  [[ "$batch" =~ ^[0-9]+$ ]] || batch=60
  SMTP_URL="${SMTP_URL:-smtps://${SMTP_HOST:-mail.privateemail.com}:${SMTP_PORT:-465}}"
else
  echo "::notice::Email sending isn't set up yet: $queued email(s) stay queued. Add SMTP_USER and SMTP_PASSWORD (a mailbox such as info@riyeser.com), or RESEND_API_KEY and EMAIL_FROM (ops/RUNBOOK.md, Email sending)."
  exit 0
fi
case "$EMAIL_FROM" in *"<"*) from="$EMAIL_FROM" ;; *) from="Riyeser Support <$EMAIL_FROM>" ;; esac
from_addr="$(sed -E 's/.*<([^>]*)>.*/\1/' <<<"$from")"
echo "Sending through ${via/smtp/SMTP}."

# SMTP: one MIME message (plain text and HTML, UTF-8, base64), sent with curl. Returns curl's exit code.
mime_b64() { base64 -w 76; }
smtp_send() {   # $1 = the row (JSON); writes the message to $work/msg.eml
  local to subject text html boundary mid
  to="$(jq -r '.to' <<<"$1")"; subject="$(jq -r '.subject' <<<"$1")"; text="$(jq -r '.text // ""' <<<"$1")"; html="$(jq -r '.html // ""' <<<"$1")"
  [[ "$to" =~ ^[^@[:space:]\<\>\"]+@[^@[:space:]\<\>\"]+$ ]] || return 99
  boundary="riyeser-$(date +%s)-$RANDOM"; mid="<riyeser-outbox-$2@${from_addr#*@}>"
  {
    printf 'From: %s\r\nTo: <%s>\r\nSubject: =?UTF-8?B?%s?=\r\nDate: %s\r\nMessage-ID: %s\r\nMIME-Version: 1.0\r\n' \
      "$from" "$to" "$(printf '%s' "$subject" | base64 -w 0)" "$(LC_ALL=C date -R)" "$mid"
    printf 'Content-Type: multipart/alternative; boundary="%s"\r\n\r\n' "$boundary"
    printf -- '--%s\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' "$boundary"
    printf '%s' "$text" | mime_b64 | sed 's/$/\r/'
    if [ -n "$html" ]; then
      printf -- '--%s\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' "$boundary"
      printf '%s' "$html" | mime_b64 | sed 's/$/\r/'
    fi
    printf -- '--%s--\r\n' "$boundary"
  } > "$work/msg.eml"
  curl -sS --max-time 60 --ssl-reqd --url "$SMTP_URL" --user "$SMTP_USER:$SMTP_PASSWORD" \
    --mail-from "$from_addr" --mail-rcpt "$to" --upload-file "$work/msg.eml" 2>/dev/null
}

work="$(mktemp -d)"; cleanup() { rm -rf -- "${work:?}"; }; trap cleanup EXIT
# One JSON object per line (newlines inside the text are escaped by json_build_object).
q "select json_build_object('id', id, 'to', to_address, 'subject', subject, 'text', body_text, 'html', body_html)::text
   from public.email_outbox where status = 'queued' and to_address is not null order by id limit $batch" > "$work/queue.jsonl"

sent=0; failed=0; retry=0
while IFS= read -r row; do
  [ -n "$row" ] || continue
  id="$(jq -r '.id' <<<"$row")"
  [[ "$id" =~ ^[0-9]+$ ]] || continue
  if [ "$via" = smtp ]; then
    rc=0; smtp_send "$row" "$id" || rc=$?
    if [ "$rc" = 0 ]; then code=250; elif [ "$rc" = 99 ]; then code=400; else code="SMTP$rc"; fi
  else
    jq -c --arg from "$from" '{from: $from, to: [.to], subject: .subject, text: .text} + (if .html then {html: .html} else {} end)' <<<"$row" > "$work/body.json"
    code="$(curl -sS -o "$work/resp.json" -w '%{http_code}' --max-time 30 -X POST "$RESEND_URL" \
      -H "Authorization: Bearer $RESEND_API_KEY" -H "Content-Type: application/json" -H "Idempotency-Key: riyeser-outbox-$id" \
      --data @"$work/body.json" 2>/dev/null || true)"
    [[ "$code" =~ ^[0-9]{3}$ ]] || code=000
  fi
  if [ "$code" = 200 ] || [ "$code" = 201 ] || [ "$code" = 250 ]; then
    q "update public.email_outbox set status = 'sent', sent_at = now(), attempts = attempts + 1, last_error = null where id = $id" >/dev/null
    sent=$((sent + 1))
  else
    if [ "$via" = smtp ]; then
      case "$code" in
        400) err="Not a valid email address" ;;
        SMTP67) err="The mailbox refused the login: check SMTP_USER and SMTP_PASSWORD" ;;
        SMTP6|SMTP7|SMTP28) err="Couldn't reach the mail server" ;;
        SMTP55|SMTP56|SMTP35|SMTP60) err="The connection to the mail server broke" ;;
        *) err="The mail server refused it (${code#SMTP})" ;;
      esac
    else err="HTTP $code"; fi
    st="$(q "update public.email_outbox set attempts = attempts + 1, last_error = '$err',
             status = case when attempts + 1 >= 3 then 'failed' else 'queued' end where id = $id returning status")"
    if [ "$st" = failed ]; then failed=$((failed + 1)); else retry=$((retry + 1)); fi
    echo "Email $id: $err ($st)"
  fi
  if [ "$via" = smtp ]; then sleep 2; else sleep 0.6; fi   # Resend allows a few requests a second; be gentle with a mailbox
done < "$work/queue.jsonl"
echo "Emails: $sent sent, $retry to try again, $failed failed (of $queued queued)."
if [ "$failed" -gt 0 ]; then echo "::warning::$failed email(s) failed after 3 tries. See HQ → Emails."; fi
