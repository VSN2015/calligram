# Data and privacy

What Calligram stores, where, who can see it, when any of it leaves your computer, and how to delete it.

## What is stored

The main store is the text blocks Claude wrote in the main conversation of a project. Each is saved word for word, with its time (UTC) and its session id. Calligram does not store thinking, tool calls, sub-agent text, or what you typed.

Also stored, per project:

- Picture records.
- Subject images: the filtered SVG Claude drew from your sentence, or the image you uploaded.
- Session summaries. This is a cache that can be rebuilt. A summary is deleted when its session is no longer one of the sessions loaded at session start.
- A log of counts and error codes only. It holds no text and no paths.

Also stored once for the whole install: the secret key of the page (`token`) and `worker.json` (port, process id, version).

## Where it lives

Everything is under `~/.calligram/`, outside every repository:

```
~/.calligram/
  token                     secret key of the page
  worker.json               port, process id, version
  logs/                     counts and error codes
  run/                      empty working folder for background Claude runs
  folders/                  which session-record folder belongs to which project
  projects/<slug>/
    project.json            project path, name, last wipe time, settings
    replies/YYYY-MM-DD.jsonl  the saved text, one file per day
    removed.json            replies you deleted, so they are not imported again
    health.json             whether text can still be read; status and counts only
    state/                  collector state: read positions, notice and reminder marks, locks
    pictures/<id>.json      picture records
    subjects/<id>.<ext>     subject images
    summaries/<session>.json  summary cache
```

`CALLIGRAM_HOME` moves this folder. It must be an absolute path. A relative one is ignored.

On macOS and Linux the folder is readable by you only (mode 0700). Calligram sets it back to 0700 if it finds it wider, and refuses to run if the folder belongs to another user. On Windows Calligram relies on the default permissions of your user profile folder. It does not set any ACL.

The page listens on `127.0.0.1` only, on port 47615 or the next free port. Every request needs the secret key. Requests with an unexpected `Host` header or origin are refused.

## Secret masking

Before a reply is written, Calligram replaces strings that look like well-known keys and passwords with mask characters (`*`) of exactly the same length as the original. The mask is one-way: the original string is nowhere afterwards, not even in the log.

The list of patterns is finite. Masking does not catch every secret. Known limits:

- It runs once, when a reply is first saved. If a later version adds patterns, text already saved is not masked again.
- A value assigned to a name is not masked when it is longer than 4,096 characters.
- A password that contains `&` is masked only up to the `&`.
- A name that merely ends in `key` (for example `cache_key`) is not masked. A bare hash or UUID is not masked.

Do not paste secrets into the conversation. If you did, delete that reply from the page.

## Deleting

1. Whole project, from the project page: use the delete-everything section and type the project name. This deletes the saved text, pictures, subject images and summaries. Calligram keeps only the time of the wipe, and it never imports text written before that time again. If the plugin is still on, new text is saved again. It also keeps the settings (memory switch, left-out sessions, today's AI call counters), which hold no text.
2. One reply, from the picture page. This does not take back an HTML or PNG file you already exported.
3. One picture, from the library. The saved text is not touched.
4. By hand: deleting `~/.calligram/projects/<slug>` counts as a wipe while the plugin is on. Turn the plugin off first.
5. Deleting the whole ~/.calligram folder is not recognised as a wipe. Calligram treats it as a new install, and the first collection imports up to 30 days again from Claude Code's own records.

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
- Limits: at most 10 calls per project and 30 calls in total per day.
- A session shorter than 1,500 characters is not summarised.
- When the plugin is first turned on, only the few most recent sessions are summarised.
- Before the first summary, Claude Code shows a one-time notice.
- Three settings: AI summaries (default), closing replies only (no AI calls), off (nothing loaded and no AI calls).
- The background run is not saved as a session. It loads no tools and no MCP servers, and Calligram's own hooks do nothing in it.

## The memory block and untrusted text

The block loaded at the start of a session is wrapped and marked as notes, not instructions. Any text in old replies that looks like the closing tag of the block is disarmed. No one can guarantee that a model is never influenced by old text. Reminders, sharpness and missing-character counts are shown to you only, through `systemMessage`. They never enter Claude's context.

## Updating and uninstalling

The data in `~/.calligram` does not depend on the plugin's own data folder. Updating or uninstalling the plugin does not delete the archive. Delete it by hand if you want it gone.

The background process stops by itself when the plugin code disappears from disk, and a new version replaces an old one. A drawing running at that moment is lost. On Windows the old process is ended outright, without clean-up, which is harmless.

One more thing outside Calligram's control: Claude Code keeps session records for 30 days only. Text not yet collected, for example an interrupted turn, or a project not opened for more than 30 days, can be lost.
