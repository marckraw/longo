#!/bin/bash
# Stands in for Claude Code in QA runs of session restore. Like Claude Code, it
# keeps a file named after its process id that says which conversation it
# holds, and it takes `--resume <conversation>` to pick one up again.
#
#   fake-claude.sh                 starts a new conversation
#   fake-claude.sh --resume <id>   resumes one
#
# It waits for one keypress, then leaves.

# It writes where CLAUDE_CONFIG_DIR says and nowhere else, so a run can never
# leave a file among the records of the real Claude Code.
if [ -z "$CLAUDE_CONFIG_DIR" ]; then
  echo 'fake-claude.sh needs CLAUDE_CONFIG_DIR to point at a throwaway folder' >&2
  exit 1
fi

# The app names a program by how it was started, so start again under the name "claude".
if [ -z "$FAKE_CLAUDE" ]; then
  FAKE_CLAUDE=1 exec -a claude /bin/bash "$0" "$@"
fi

title() { printf '\033]0;%s\007' "$1"; }

if [ "$1" = --resume ] && [ -n "$2" ]; then
  conversation=$2
  echo "Fake Claude Code resumed conversation $conversation"
else
  conversation=$(uuidgen | tr 'A-Z' 'a-z')
  echo "Fake Claude Code started conversation $conversation"
fi

records="$CLAUDE_CONFIG_DIR/sessions"
mkdir -p "$records"
printf '{"pid":%d,"sessionId":"%s","kind":"interactive"}\n' $$ "$conversation" >"$records/$$.json"
trap 'rm -f "$records/$$.json"; title ""; stty echo' EXIT

title '✳ Fake task'
stty -echo
IFS= read -rsn1 _
