# Calligram

Calligram turns what Claude has written in a project into one picture made of those same words. From far away you see the picture. Zoom in and you can read the text. Click a letter, or search the picture, to get the original reply back word for word. It is also a lasting, verbatim archive: Claude Code by default deletes its own session records after 30 days, and Calligram keeps what Claude said. One rule shapes every picture: the text forms the image. With no text there is only a flat background.

## Requirements

- Claude Code. Tried with versions 2.1.335 to 2.1.337, on macOS only.
- Node.js 22 or newer, on the PATH that Claude Code uses.
- A modern browser. Measured on Chrome only. Edge, Firefox and Safari are not measured.
- macOS, Linux or Windows. Only macOS has been used by hand. The test suite is set up to run on Linux and Windows in CI, but that has not run yet, so both are not yet tested.
- On Windows, the hooks run in Git Bash, so Git for Windows must be installed.

## Install

```
/plugin marketplace add VSN2015/calligram
/plugin install calligram@calligram
```

After the install the plugin is off in every project. Nothing is saved until you turn it on.

## Turn it on for a project

Run this in the project folder. It is the safest choice, because it writes `.claude/settings.local.json`, which is not part of git:

```
claude plugin enable calligram@calligram --scope local
```

Enabling at user scope turns it on in every project.

- The first time it is on in a project, Calligram imports every session record Claude Code still keeps for it (30 days by default; Claude Code's `cleanupPeriodDays` setting changes that).
- If you turn it off, it saves nothing. If you turn it on again, what was said while it was off is not collected, with one exception in Known limitations.
- A project is a git repository. Worktrees and subfolders count as the main repository. Your home folder does not count as a repository. A folder outside any repository is its own project.

## Use

- `/calligram:open` opens the library page in your browser. The page is local. It uses port 47615, or the next free port after it.
- Make a picture for a day, a week, a month or the whole project.
- Give it a subject by typing one sentence (Claude Code draws it) or by uploading an image (up to 10 MB; PNG, JPEG, WebP or GIF).
- Pick one of three paint styles. You can switch between them at any time.
- Zoom in to read. Click a letter to see the original reply. Search ignores case and accents.
- A sharpness ladder shows how much more text the picture needs to get sharper. A "Keep going to draw more" panel gives a prompt you can paste into Claude Code.
- Export a PNG (an image only) or an HTML file (it carries all of the picture's text).
- `/calligram:recall` asks Claude to search the saved replies of this project, for example "what did we decide last week".
- At the start of a new session Claude is told about the last few sessions. The Memory section of the page has three settings: AI summaries (the default), closing replies only, and off.
- Claude Code may show a one-line reminder about your current picture. Only you see it. It is never sent to Claude. You can turn it off in the Memory section.

## Your data

Everything is stored on your computer, under `~/.calligram` (change it with `CALLIGRAM_HOME`, which must be an absolute path). Saved text leaves your machine in four cases only, all through your own Claude Code. You can delete a project's text from its page. Details: [Data and privacy](docs/privacy-and-data.md).

AI calls (one sentence drawn, or one session summarised) use your own Claude Code account and its smallest model, `haiku`. Session summaries are capped at 10 per project and 30 in total per day. A drawing runs only when you ask for one and is not counted.

## Troubleshooting

- A session starts with a message that Node.js is missing. Install Node.js 22 or newer from https://nodejs.org, then restart Claude Code.
- On Windows, a hook fails with a message that bash was not found. Install Git for Windows. If Claude Code still cannot find it, set `CLAUDE_CODE_GIT_BASH_PATH` to the full path of its `bash.exe`.
- `/calligram:open` says it could not open your browser, or says it is open but no page appears (no browser on the machine, or you work over SSH, where a browser may open on the remote screen): in your own terminal (not through Claude), from your project folder (otherwise no project is preselected), run `node "<plugin folder>/scripts/open.mjs" --print-url` (the failure message shows the full path) and open the address it prints. If you set `CALLIGRAM_HOME` for Claude Code, set it in that shell too. The address works once and for 60 seconds. Over SSH, first forward the port from your own computer with `ssh -o ExitOnForwardFailure=yes -L 47615:127.0.0.1:47615 host`. If Calligram also runs on your own computer, stop it first: the local port must be free and must equal the remote port, because the page checks the Host header. If 47615 was taken on the remote machine, use the port in the printed address for both.
- The page says the background process has stopped. Run `/calligram:open` again.
- Typing a sentence says it cannot find `claude`. Uploading an image still works. On Windows, the npm install of Claude Code is `claude.cmd`, which Calligram does not accept. Use the `claude.exe` build, or, if it is not on PATH, set `CALLIGRAM_CLAUDE` to the absolute path of that `claude.exe`.
- If claude-mem runs too, notes are loaded twice and summarised twice. Pick one.
- A warning that Calligram is not saving text means the session record format of Claude Code has probably changed.

## Known limitations

- Joined-script and right-to-left writing (Arabic, Hebrew, Indic scripts) is saved and searchable, but in the picture each character stands alone.
- A picture holds about 10 million characters at most.
- If you rename or move a repository folder, it becomes a new project.
- A worktree of a submodule, or of a repository made with `--separate-git-dir`, becomes a second project.
- Two folders with the same session-record folder name (for example `my-app` and `my_app`): only the one linked first is collected.
- If the plugin is turned on in the middle of a session, the last reply of that session is not saved. If it is turned back on in the middle of a session it had already collected from, what was said while it was off is collected too. Starting or resuming a session skips what was said while it was off.
- A worktree or subfolder opened for the first time after the first enable does not import old history.
- There is no command to draw from inside Claude Code.
- No phone browser.
- The one-line reminder can be one step late.
- Search matches keywords, not meaning.
- Only Chrome is measured. Edge, Firefox and Safari are not measured.
- On Windows, the npm install of Claude Code (`claude.cmd`) is not recognised. See Troubleshooting.

## Development

```
npm test
node scripts/check-release.mjs
```

`npm test` needs no install. Folders: `lib/` core code, `hooks/` hook config, `skills/` the two commands, `web/` the page, `scripts/` the command entry points and release tools, `test/` tests. `node scripts/check-release.mjs` lists release decisions that are still open.

## License

MIT, see [LICENSE](LICENSE).
