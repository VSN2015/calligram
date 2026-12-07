# Data and privacy

What Calligram stores, where, who can see it, when any of it leaves your computer, and how to delete it.

## What is stored

The main store is the text blocks Claude wrote in the main conversation of a project. Each is saved word for word, with its time (UTC) and its session id. Calligram does not store thinking, tool calls, sub-agent text, or the prompts you type into Claude Code.

Also stored, per project:

- Picture records. A record holds the subject sentence you typed to draw a subject.
- Subject images: the filtered SVG Claude drew from your sentence, or the image you uploaded.
- Session summaries. This is a cache that can be rebuilt. A summary is deleted when its session is no longer one of the sessions loaded at session start.
- A reminder cache (`state/reminder.json`). It can hold one open item quoted from a session summary, which is text derived from your replies.
- A log of counts, error codes and project short names (a short name includes the repository folder name) and ports. It holds no reply text.

Also stored once for the whole install: the secret key of the page (`token`), `worker.json` (port, process id, version), `worker.lock`, `memory-calls.json` (today's AI call counts), the `folders/` links (each holds the full path of a folder) and the `known/` marks (one empty mark per project ever seen; its name includes the repository folder name).

## Where it lives

Everything is under `~/.calligram/`, outside every repository:

```
~/.calligram/
  token                     secret key of the page
  worker.json               port, process id, version
  worker.lock               lock so only one background process runs
  memory-calls.json         today's AI call counts, all projects
  known/<slug>              one empty mark per project ever seen
  logs/                     counts and error codes
  run/                      empty working folder for background Claude runs
  folders/                  which session-record folder belongs to which project (holds full folder paths)
  projects/<slug>/
    project.json            project path, name, last wipe time, settings
    replies/YYYY-MM-DD.jsonl  the saved text, one file per day
    removed.json            replies you deleted, so they are not imported again
    health.json             whether text can still be read; status and counts only
    state/                  collector state: cursors.json (read positions), notice.json, health-warned.json, sweep.lock,
                            ended/ and start/ marks, memory-calls.json (counts), opened.json, reminder.json, reminded.json
    pictures/<id>.json      picture records
    subjects/<id>.<ext>     subject images
    summaries/<session>.json  summary cache
```

`CALLIGRAM_HOME` moves this folder. It must be an absolute path. A relative one is ignored.

On macOS and Linux the folder is readable by you only (mode 0700). Calligram sets it back to 0700 if it finds it wider, and refuses to run if the folder belongs to another user. On Windows Calligram relies on the default permissions of your user profile folder. It does not set any ACL. If `CALLIGRAM_HOME` points outside your user profile, the folder keeps the permissions of the place it is in, Calligram does not check who owns it, and other local users may be able to read it.

The page listens on `127.0.0.1` only, on port 47615 or the next free port. Every request needs the secret key, except `/api/ping`, which only answers with a proof that the key is known. Requests with an unexpected `Host` header or origin are refused.

## Secret masking

Before a reply is written, Calligram replaces strings that look like well-known keys and passwords with mask characters (`*`) of exactly the same length as the original. The mask is one-way: the original string is nowhere afterwards, not even in the log.

The list of patterns is finite. Masking does not catch every secret. Known limits:

- It runs once, when a reply is first saved. If a later version adds patterns, text already saved is not masked again.
- A value assigned to a name (`password=...`, `token: ...`) ends at whitespace, a quote, or one of `, ; ) ] } &`. Only the part before that point is considered, and it is masked only if it is 8 to 4,096 characters long, has at least one letter and at least one digit, and uses only these characters: `A-Z a-z 0-9 _ - + / = . ~ ! @ # % ^ * $`. If fewer than 8 characters come before the end (for example before an `&`), nothing is masked.
- A passphrase with spaces is masked at most in its first word: the words after it stay in clear text. A value that has any other character before its end (for example `? | \ : < >`) is not masked at all.
- A short value, a long passphrase made only of letters, and a value with no digit are not masked (for example `password=correcthorsebatterystaple` and `password=Ab1234`).
- A name that merely ends in `key` (for example `cache_key`) is not masked. A bare hash or UUID is not masked.

Do not paste secrets into the conversation. If you did, delete that reply from the page.

## Deleting

1. Whole project, from the project page: use the delete-everything section and type the project name. This deletes the saved text, pictures, subject images and summaries. A wipe keeps the time of the wipe, the project's name and folder path (`project.json` and `folders/`), the read positions and marks under `state/` (`cursors.json`, `notice.json`, `start/`, `sweep.lock`, `health-warned.json`), the settings (memory switch, left-out sessions, AI call counters), the `known/` mark, and the lines in `logs/collector-*.log` that name its short name (the log files are shared daily files). None of these hold saved text. Text written before the wipe is never imported again. If the plugin is still on, new text is saved again. To remove the leftovers, turn the plugin off for that project first, then delete `projects/<slug>/state`, the lines naming its short name in `logs/collector-*.log` (or the whole `logs/` folder) and its `folders/` entry. Do not delete both `project.json` and the `known/` mark: that makes the project new, and the next time the plugin is on, Calligram imports again everything Claude Code still keeps, including the text you wiped. If you remove both, keep the plugin off for that project (or uninstall it) afterwards.
2. One reply, from the picture page. This does not take back an HTML or PNG file you already exported.
3. One picture, from the library. The saved text is not touched.
4. By hand: deleting `~/.calligram/projects/<slug>` counts as a wipe (the `known/` mark remembers the project), whether or not the plugin is on. Turn the plugin off first, so a running collection does not write while you delete.
5. Deleting the whole ~/.calligram folder is not recognised as a wipe. Calligram treats it as a new install, and the first collection imports again everything Claude Code still keeps (30 days by default).

## When text leaves your machine

Saved text leaves your computer in exactly four cases, all through your own Claude Code:

1. The phrase you type to draw a subject.
2. The text of one session, when a session summary is made.
3. The memory block that is loaded at the start of a session.
4. Search and read results, when Claude looks up earlier work with `/calligram:recall`.

Apart from these, Calligram makes no network connection of its own and has no telemetry.

An exported HTML file contains all the text of the picture. Anyone who has the file can read it. A PNG is only an image.

## Whose account the AI calls use

The AI calls run through Claude Code on your own account, on a subscription or an API key. Details:

- Model: `haiku`, the smallest. Calligram does not switch to a bigger one. If the answer comes from another model, it is thrown away.
- Limits: session summaries are capped at 10 per project and 30 in total per day. A drawing runs only when you ask for one and is not counted.
- A session shorter than 1,500 characters is not summarised.
- At most 4 recent sessions are ever summarised, always, not only at first turn-on.
- Before the first summary, Claude Code shows a one-time notice.
- Three settings: AI summaries (default), closing replies only (no AI calls), off (nothing loaded and no AI calls).
- The background run is not saved as a session. It loads no tools and no MCP servers, and Calligram's own hooks do nothing in it.

## The memory block and untrusted text

The block loaded at the start of a session is wrapped and marked as notes, not instructions. Any text in old replies that looks like the closing tag of the block is disarmed. No one can guarantee that a model is never influenced by old text. Reminders, sharpness and missing-character counts are shown to you only, through `systemMessage`. They never enter Claude's context.

## Updating and uninstalling

The data in `~/.calligram` does not depend on the plugin's own data folder. Updating or uninstalling the plugin does not delete the archive. Delete it by hand if you want it gone.

The background process stops by itself when the plugin code disappears from disk, and a new version replaces an old one. A drawing running at that moment is lost. On Windows the old process is ended outright, without clean-up, which is harmless.

One more thing outside Calligram's control: Claude Code keeps session records for 30 days by default. Text not yet collected, for example an interrupted turn, or a project not opened for more than 30 days, can be lost.
