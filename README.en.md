# T3 Code Custom

[简体中文](README.md) · **English**　｜　[Download for Mac](https://github.com/FTLLOVE/t3-code-custom/releases/latest) · [Releases](https://github.com/FTLLOVE/t3-code-custom/releases) · [Upstream](https://github.com/pingdotgg/t3code)

An unofficial desktop edition of T3 Code inspired by the conversation layout, typography and collapsible activity in Claude Desktop. Keep T3 Code’s projects, terminal and code review tools while using the same reading preferences across Codex, Claude Code and Gemini.

![English chat with a project sidebar, a short answer and a release checklist](docs/screenshots/chat-en.png)

_Screenshots show the customized UI with fictional projects and messages. The shared build uses system fonts and a T3 icon, so it can look slightly different from the personal build._

## Read the answer first

Open **Settings → Chat → Activity**. Tool visibility controls what the app displays. Reply style tells the model how much detail you want. You can change either independently.

| Setting               | Fresh install    | What it does                                                                                                                        |
| --------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Tool calls in chat    | One-line summary | Shows activity and elapsed time. Expand for commands and retries. Other choices include Show all, Hide successful, Hide all and Zen |
| Reply style           | Conclusion only  | Choose Standard or Detailed for more context. Applies to new requests. Responses can vary by task and model                         |
| Composer progress bar | On               | Expand, collapse or dismiss the current task. A visible task folds away about two seconds after completion                          |
| Right sidebar steps   | On               | View the same task list in thread details, independently of the composer                                                            |

For a quieter chat, keep the first two defaults and turn off both progress switches. Approvals, questions and blocking errors stay visible. A completed answer may have no activity row if there are no tool records to review.

![Chat activity settings with the two independent progress switches](docs/screenshots/settings-en.png)

## Get one detailed answer

Right-click the status bar below the composer and select **Detailed reply once**. Cancel before sending or let the app restore your usual preference after the next message. This menu also controls compact mode, context, speed and time to first token, GPT and Gemini quotas, and the usage logs icon. Quota data depends on your account and provider.

![Status bar menu with the one-time reply option and visibility controls](docs/screenshots/footer-en.png)

## More desktop changes

- **Writing** — Multiline pastes of 10 lines or 600 characters become editable cards with search, wrapping, monospace text and a warning for possible secrets. Single lines under 2,000 characters normally stay inline. Use ⌘⇧V on Mac to paste the original text.
- **Execution** — Shift+Tab cycles through Plan, Ask and Auto where supported. Auto can edit files and run commands directly. Use Ask for sensitive work. Available modes depend on provider permissions.
- **Reading** — Quote a selection, open a long answer separately or expand tables and code. Diffs use muted red and green.
- **Models** — Search, filter by provider and save favorites. Account labels distinguish identical models. Adjust reasoning effort in steps or restore its default where supported.
- **Workspace** — Collapse projects and recent sessions independently. Resize the sidebar or use the drawer in narrow windows. Find common custom settings in English or Chinese.

## Fixes

| Earlier behavior                                                            | Current behavior                                                        |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Browser scripts, commands and recoverable failures crowded the conversation | The summary keeps details available on demand and surfaces blockers     |
| Finished tasks stayed above the composer                                    | Completed tasks collapse automatically and historical tasks stay closed |
| Expanding older activity jumped to the bottom                               | The timeline preserves your reading position                            |
| Bold text broke near Chinese punctuation, percent signs or brackets         | Improved emphasis boundaries preserve code and escapes                  |
| Long titles crowded controls and narrow windows squeezed replies            | Revised title layout and adaptive sidebars respect manual widths        |

## Install or move to another Mac

**The current download is for Apple silicon Macs.** Sign in to GitHub with repository access. Download the file ending in `mac-arm64.dmg` from [Releases](https://github.com/FTLLOVE/t3-code-custom/releases/latest), verify its SHA-256 against the attached checksum, open the image and drag the app to Applications. The source archives require a build.

The app is ad hoc signed and has no Apple Developer ID signature or notarization. macOS may block launch. Follow your device’s security policy. Install and sign in to your own model clients. The download excludes personal accounts, projects, conversations and preferences. Other T3 editions may share local data, so quit them and back up your data before switching.

## Builds and updates

Use the Node.js and pnpm versions in [package.json](package.json) and follow the [development guide](docs/operations/development.md) for Rust and platform tools. On Mac, install Xcode Command Line Tools.

```sh
pnpm install --frozen-lockfile
pnpm run release:local-custom
```

Windows x64 and ARM64 have NSIS build targets. The custom installers remain unverified. Start with x64 and check installation, launch, terminal, provider login, paths and uninstall. After installing dependencies, run this in Windows PowerShell.

```powershell
$env:VITE_T3_LOCAL_CUSTOM = "1"
pnpm run dist:desktop:win:x64
```

The first release packages the rebuilt client and server inside a previously verified Mac shell. Icons and signatures may differ on a full rebuild. Releases are currently manual. Get updates from Releases. The upstream workflows are archived in `.github/upstream-workflows` and do not run automatically.

[Upstream README](UPSTREAM.md) · [User guides](docs/README.md) · [MIT license](LICENSE)
