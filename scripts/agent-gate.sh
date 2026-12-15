#!/usr/bin/env bash
# agent-gate.sh: the hard gates for coding agents. Skills ask; this script enforces.
#
#   pre-tool          PreToolUse hook. Reads the tool call as JSON on stdin. Exit 2 blocks it.
#   stop              Stop hook. Reads JSON on stdin. Exit 2 sends the agent back to work
#                     while scripts/verify.sh is red.
#   red               Runs the new or changed test files. They must FAIL. Success unlocks
#                     source edits until the next commit ("red first").
#   locked-files B    CI check. Fails if this branch changes tests or gate files that already
#                     exist on base B, unless the pull request carries the matching label.
#
# Config: .agents/test-guard, one "<kind> <glob>" per line, kinds test|source|protect|red.
# In globs, * also matches "/". Without that file the edit guards are off.
#
# Switches only the person launching the agent can set (the agent cannot change them):
#   STARTER_GUARD=strict (default) | refactor (no red-first) | off (edit and stop guards off)
#   STARTER_ALLOW_TEST_EDITS=1     unlock edits to existing tests for this session
set -u

MAX_BOUNCES=3
TEST_LABEL="allow-test-changes"
GATE_LABEL="allow-gate-changes"

# Destructive or permission-raising shell commands. Pushing and labelling stay with the human.
BLOCKED_COMMANDS=(
  'git[[:space:]]+push'
  'git[[:space:]]+reset[[:space:]]+--hard'
  'git[[:space:]]+clean[[:space:]]+-[A-Za-z]*f'
  'git[[:space:]]+branch[[:space:]]+-D'
  'git[[:space:]]+checkout[[:space:]]+\.'
  'git[[:space:]]+restore[[:space:]]+\.'
  '--no-verify'
  '--add-label'
  'gh[[:space:]]+label'
  'starter-skills/(red|green|bounces)'
)

block() { printf '%s\n' "$@" >&2; exit 2; }
refuse() { printf 'RED REFUSED: %s\n' "$*" >&2; exit 1; }
guard_mode() { echo "${STARTER_GUARD:-strict}"; }

# ------------------------------------------------------------------ repo helpers

repo_root() { git -C "$1" rev-parse --show-toplevel 2>/dev/null; }

head_sha() { git -C "$1" rev-parse --verify -q HEAD 2>/dev/null || echo none; }

state_dir() {
  local d
  d="$(git -C "$1" rev-parse --absolute-git-dir)/starter-skills"
  mkdir -p "$d"
  echo "$d"
}

read_config() { [ -f "$1/.agents/test-guard" ] && cat "$1/.agents/test-guard"; }

# Prints protect|test|source|other. Protect wins, then test, then source.
classify() { # path config-text
  local path=$1 cfg=$2 kind k glob
  for kind in protect test source; do
    while read -r k glob; do
      [ "$k" = "$kind" ] && [ -n "$glob" ] || continue
      # shellcheck disable=SC2053  # unquoted on purpose: $glob is a pattern
      if [[ $path == $glob ]]; then echo "$kind"; return; fi
    done <<<"$cfg"
  done
  echo other
}

# Files that differ from HEAD, plus untracked files, as repo-relative paths.
changed_paths() {
  local root=$1
  if [ "$(head_sha "$root")" != none ]; then
    git -C "$root" diff --name-only HEAD
  else
    git -C "$root" ls-files --cached
  fi
  git -C "$root" ls-files --others --exclude-standard
}

changed_tests() { # root config-text
  local p
  changed_paths "$1" | sort -u | while read -r p; do
    [ -f "$1/$p" ] && [ "$(classify "$p" "$2")" = test ] && echo "$p"
  done
}

# ------------------------------------------------------------------ pre-tool

# Drop git's global options (git -C dir, -c key=val, --git-dir=...) so "git -C x push"
# is seen as "git push". Agents add -C often, and the patterns expect the subcommand next.
strip_git_globals() {
  sed -E ':a; s/(^|[^[:alnum:]_-])git[[:space:]]+(-[Cc][[:space:]]+[^[:space:]]+|--[a-z-]+(=[^[:space:]]+)?|-[pP])/\1git/; ta'
}

check_command() {
  local cmd pattern
  cmd="$(strip_git_globals <<<"$1")"
  for pattern in "${BLOCKED_COMMANDS[@]}"; do
    if grep -Eq -e "$pattern" <<<"$cmd"; then
      block "BLOCKED: this command matches a protected pattern ($pattern)." \
        "You are not allowed to run it. Tell the user what you wanted to do and let them run it."
    fi
  done
}

red_is_current() { # root: a red run was recorded at the current commit
  local ledger
  ledger="$(state_dir "$1")/red"
  [ -f "$ledger" ] && [ "$(head -n 1 "$ledger")" = "$(head_sha "$1")" ]
}

check_edit() { # cwd path
  local root abs rel cfg
  root="$(repo_root "$1")" || return 0
  cfg="$(read_config "$root")" || return 0
  [ "$(guard_mode)" = off ] && return 0
  root="$(realpath -m "$root")"
  case $2 in /*) abs=$2 ;; *) abs="$1/$2" ;; esac
  abs="$(realpath -m "$abs")"
  rel="${abs#"$root"/}"
  [ "$rel" = "$abs" ] && return 0 # outside the repo: not ours to judge

  case "$(classify "$rel" "$cfg")" in
    protect)
      [ -e "$abs" ] && block "BLOCKED: $rel is part of the quality gate. Only the user changes it." \
        "Tell the user what change you need and why."
      ;;
    test)
      if git -C "$root" cat-file -e "HEAD:$rel" 2>/dev/null && [ "${STARTER_ALLOW_TEST_EDITS:-}" != 1 ]; then
        block "BLOCKED: $rel is an existing test. Existing tests change only with the user's approval." \
          "Explain which test must change and why. The user can restart the session with STARTER_ALLOW_TEST_EDITS=1." \
          "To add coverage, write a new test file instead."
      fi
      ;;
    source)
      [ "$(guard_mode)" = refactor ] && return 0
      red_is_current "$root" || block "BLOCKED: red first. No failing test has been recorded since the last commit." \
        "Write a test for the behaviour in a new test file, then run: scripts/agent-gate.sh red" \
        "For a behaviour-preserving refactor, ask the user to restart the session with STARTER_GUARD=refactor."
      ;;
  esac
  return 0
}

pre_tool() {
  local input tool cwd
  command -v jq >/dev/null || block "agent-gate: jq is required and was not found."
  input="$(cat)"
  tool="$(jq -r '.tool_name // empty' <<<"$input" 2>/dev/null)" || block "agent-gate: could not parse the hook input."
  cwd="$(jq -r '.cwd // empty' <<<"$input")"
  cwd="${cwd:-${CLAUDE_PROJECT_DIR:-$PWD}}"
  case $tool in
    Bash) check_command "$(jq -r '.tool_input.command // empty' <<<"$input")" ;;
    Edit | Write | MultiEdit | NotebookEdit)
      check_edit "$cwd" "$(jq -r '.tool_input.file_path // .tool_input.notebook_path // .tool_input.path // empty' <<<"$input")"
      ;;
  esac
  exit 0
}

# ------------------------------------------------------------------ red

red() {
  local root cfg cmd run quoted ledger
  local -a tests
  root="$(repo_root .)" || refuse "not inside a git repository."
  cfg="$(read_config "$root")" || refuse "no .agents/test-guard. Run the setup-workflow skill."
  cmd="$(sed -n 's/^red[[:space:]]\{1,\}//p' <<<"$cfg" | head -n 1)"
  [ -n "$cmd" ] || refuse "no 'red' line in .agents/test-guard. Ask the user to add the test command."
  mapfile -t tests < <(changed_tests "$root" "$cfg")
  [ "${#tests[@]}" -gt 0 ] || refuse "no new or changed test file. Write the failing test first."

  quoted="$(printf '%q ' "${tests[@]}")"
  run="${cmd//\{tests\}/$quoted}"
  echo "==> $run"
  if (cd "$root" && bash -c "$run" </dev/null); then
    refuse "the tests passed. A red test must fail before the code exists; check it tests new behaviour."
  fi

  ledger="$(state_dir "$root")/red"
  { head_sha "$root"; (cd "$root" && sha256sum "${tests[@]}"); } >"$ledger"
  echo "RED OK: ${#tests[@]} test file(s) fail as expected. Source edits are unlocked until the next commit."
  echo "Check the failure above is the one you expect, not a typo or import error."
}

# ------------------------------------------------------------------ stop

# Hash of the commit plus every changed file that matters to the checks.
# Docs and other "other" files are left out, so editing them never re-runs verify.
fingerprint() { # root config-text
  local root=$1 cfg=$2 p
  {
    head_sha "$root"
    changed_paths "$root" | sort -u | while read -r p; do
      [ -n "$cfg" ] && [ "$(classify "$p" "$cfg")" = other ] && continue
      if [ -e "$root/$p" ]; then
        printf '%s %s\n' "$p" "$(sha256sum <"$root/$p" | cut -d' ' -f1)"
      else
        printf '%s deleted\n' "$p"
      fi
    done
  } | sha256sum | cut -d' ' -f1
}

stop() {
  local input active cwd root cfg state fp log n
  command -v jq >/dev/null || exit 0
  input="$(cat)"
  active="$(jq -r '.stop_hook_active // false' <<<"$input" 2>/dev/null)"
  cwd="$(jq -r '.cwd // empty' <<<"$input" 2>/dev/null)"
  cwd="${cwd:-${CLAUDE_PROJECT_DIR:-$PWD}}"
  root="$(repo_root "$cwd")" || exit 0
  [ "$(guard_mode)" = off ] && exit 0
  [ -f "$root/.agents/checks" ] && [ -f "$root/scripts/verify.sh" ] || exit 0 # not set up yet

  state="$(state_dir "$root")"
  [ "$active" = true ] || echo 0 >"$state/bounces" # a fresh turn from the user resets the count
  cfg="$(read_config "$root" || true)"
  fp="$(fingerprint "$root" "$cfg")"
  [ -f "$state/green" ] && [ "$(cat "$state/green")" = "$fp" ] && exit 0

  log="$(mktemp)"
  if (cd "$root" && bash scripts/verify.sh) >"$log" 2>&1; then
    echo "$fp" >"$state/green"
    echo 0 >"$state/bounces"
    rm -f "$log"
    exit 0
  fi

  n=$(($(cat "$state/bounces" 2>/dev/null || echo 0) + 1))
  echo "$n" >"$state/bounces"
  if [ "$n" -gt "$MAX_BOUNCES" ]; then
    jq -nc --arg m "scripts/verify.sh is still failing after $MAX_BOUNCES attempts. The agent has stopped; the work is NOT done." \
      '{systemMessage: $m}'
    rm -f "$log"
    exit 0
  fi
  {
    echo "scripts/verify.sh is failing (attempt $n of $MAX_BOUNCES). You are not done."
    echo "Fix the code, not the checks or the tests. Failures:"
    tail -n 40 "$log"
  } >&2
  rm -f "$log"
  exit 2
}

# ------------------------------------------------------------------ locked-files (CI)

locked_files() {
  local base=${1:?usage: agent-gate.sh locked-files <base-ref>}
  local root cfg status path labels
  local -a tests_changed=() gate_changed=()
  root="$(repo_root .)" || { echo "locked-files: not a git repository"; exit 1; }
  git -C "$root" rev-parse --verify -q "$base^{commit}" >/dev/null ||
    { echo "locked-files: base '$base' not found. Fetch it first (actions/checkout with fetch-depth: 0)."; exit 1; }
  # Read the rules from the base branch only, so a branch cannot loosen them for itself.
  # No rules on the base means this PR is the one adopting the gate: nothing existed to protect.
  cfg="$(git -C "$root" show "$base:.agents/test-guard" 2>/dev/null || true)"
  [ -n "$cfg" ] || { echo "LOCKED FILES OK: $base has no .agents/test-guard yet, so nothing is locked."; exit 0; }

  while IFS=$'\t' read -r status path; do
    [ -n "$path" ] || continue
    case "$(classify "$path" "$cfg"):$status" in
      test:M | test:D) tests_changed+=("$status $path") ;;
      protect:*) gate_changed+=("$status $path") ;;
    esac
  done < <(git -C "$root" diff --name-status --no-renames "$base...HEAD")

  labels=",${PR_LABELS:-},"
  local failed=0
  if [ "${#tests_changed[@]}" -gt 0 ] && [[ $labels != *",$TEST_LABEL,"* ]]; then
    echo "Existing tests were changed or deleted. Add the '$TEST_LABEL' label if you approve:"
    printf '  %s\n' "${tests_changed[@]}"
    failed=1
  fi
  if [ "${#gate_changed[@]}" -gt 0 ] && [[ $labels != *",$GATE_LABEL,"* ]]; then
    echo "Quality-gate files were changed. Add the '$GATE_LABEL' label if you approve:"
    printf '  %s\n' "${gate_changed[@]}"
    failed=1
  fi
  [ "$failed" -eq 0 ] && echo "LOCKED FILES OK"
  exit "$failed"
}

# ------------------------------------------------------------------ main

case "${1:-}" in
  pre-tool) pre_tool ;;
  stop) stop ;;
  red) red ;;
  locked-files) locked_files "${2:-}" ;;
  *)
    echo "usage: agent-gate.sh pre-tool|stop|red|locked-files <base-ref>" >&2
    exit 64
    ;;
esac
