# T3 Code 桌面定制版

[下载 Apple 芯片 Mac 安装包](https://github.com/FTLLOVE/t3-code-custom/releases/latest) · [上游项目](https://github.com/pingdotgg/t3code) · [MIT 许可](./LICENSE)

本项目是独立维护的非官方定制版。聊天默认使用「单行摘要」和「只给结论」。在「设置 → 聊天 → 活动」可调整回复风格、工具活动和任务进度显示。模型对回复偏好的遵循程度会有差异。

## 安装与换机

1. 用有仓库访问权限的账号登录 GitHub，在 Releases 下载文件名以 `mac-arm64.dmg` 结尾的安装包。页面自动生成的 Source code 是源码，需要自行编译。
2. 在 Apple 芯片 Mac 上打开磁盘映像，将应用拖入「应用程序」。首版采用本地临时签名，未经 Apple 开发者身份签名和公证，macOS 可能拦截。请核对来源和随附的 SHA-256，遵循设备的安全策略。
3. 按需安装并登录自己的模型客户端。发布包不含个人登录信息、聊天记录、项目和本机偏好。应用可能共用本机已有的 T3 数据目录，请先退出其他版本并备份现有数据。
4. 后续请从本仓库 Releases 获取定制版更新。私有仓库的链接仅对有权限的账号开放。

分享版使用系统字体和 T3 图标，外观与个人安装版略有差异。首次发布在已验收的 Mac 桌面外壳中重新打包了本仓库的客户端与服务端。未包含个人电脑专用的自动替换脚本或自用字体文件。上游工作流归档在 `.github/upstream-workflows`，不会自动运行。

## 从源码构建

使用项目声明的 Node.js 和 pnpm 版本，准备 Xcode 命令行工具、Rust 工具链以及[上游开发环境](./docs/operations/development.md)。在 Apple 芯片 Mac 上运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm run release:local-custom
```

该命令通过仓库内的桌面构建流程生成定制版，开启客户端和服务端定制功能，不自动替换现有安装。完整重建的桌面外壳、图标与签名可能与首次发布包不同。

---

## 上游说明

以下为原项目说明，下载入口指向官方版本。使用本定制版请从页首下载。

<p align="center">
  <a href="https://t3.codes">
    <img src="./assets/prod/t3-black-web-icon-192x192.png" width="80" height="80" alt="T3 Code logo" />
  </a>
</p>

<h1 align="center">T3 Code</h1>

<p align="center">The open-source control plane for coding agents.</p>

<p align="center">
  <a href="https://t3.codes/download"><strong>Download</strong></a> ·
  <a href="https://apps.apple.com/us/app/t3-code-remote-claude-more/id6787819824">iOS</a> ·
  <a href="https://play.google.com/store/apps/details?id=com.t3tools.t3code">Android</a> ·
  <a href="https://app.t3.codes">Web</a> ·
  <a href="./docs/README.md">Docs</a> ·
  <a href="https://discord.gg/jn4EGJjrvv">Discord</a>
</p>

<p align="center">
  <a href="https://t3.codes">
    <img src="./.github/readme/hero.webp" width="100%" alt="T3 Code on desktop with a finished Claude thread, next to the phone app asking to approve a command from Codex" />
  </a>
</p>

T3 Code runs the coding agents on your machine and gives them one fast interface. Start a thread at your desk, then approve the next step from your phone.

It works with Claude Code, Codex, Cursor, OpenCode, Grok Build, Antigravity, Kiro, Pi, Muse Code, fx, and any [ACP](./docs/user/providers-acp.md) agent. If an agent is set up on your computer, T3 Code can control it.

## What you get

- **Your subscriptions.** T3 Code does not resell tokens. It drives the agents you are already signed in to.
- **Every agent in one place.** Change models in the middle of a thread. Let Claude hand a task to Codex.
- **Desktop, web, and phone.** One server, and every client shows the same threads. There are apps for iOS and Android.
- **Remote ready.** Run agents on any machine. Connect over your local network, Tailscale, or [T3 Connect](./docs/user/remote-access.md).
- **Git built in.** Each thread can work in its own worktree. Review the diff, then commit, push, and open a pull request with one button.
- **Fast.** Performance is a feature here. We measure it, and we treat a dropped frame as a bug.
- **Open.** MIT licensed. If you don't like something, fork it.

## Install

### Desktop app

[Download T3 Code](https://t3.codes/download) for macOS, Windows, or Linux. You can also use a package manager:

| Platform       | Command                                                              |
| -------------- | -------------------------------------------------------------------- |
| macOS          | `brew install --cask t3-code`                                        |
| Windows        | `winget install T3Tools.T3Code` or `scoop install extras/t3code`     |
| Arch Linux     | `yay -S t3code-bin`                                                  |
| Nix            | `nix profile add github:NixOS/nixpkgs/nixos-unstable#t3code`         |
| Debian, Ubuntu | `.deb` from [Releases](https://github.com/pingdotgg/t3code/releases) |

### Command line

This installs the `t3` command. Run `t3` to start the server and open the web app.

```bash
curl -fsSL https://t3.codes/install.sh | sh
```

On Windows, in PowerShell:

```powershell
irm https://t3.codes/install.ps1 | iex
```

To try it once without an install, run `npx t3@latest`.

### Phone

Get the app from the [App Store](https://apps.apple.com/us/app/t3-code-remote-claude-more/id6787819824) or [Google Play](https://play.google.com/store/apps/details?id=com.t3tools.t3code). Then follow [remote access](./docs/user/remote-access.md) to connect it to your computer.

### Sign in to an agent

T3 Code needs one agent that is installed and signed in. For example, install [Claude Code](https://claude.com/product/claude-code) and run `claude auth login`, or install [Codex CLI](https://developers.openai.com/codex/cli) and run `codex login`.

[Provider setup](./docs/user/install.md#providers) has the steps for each agent. [Install T3 Code](./docs/user/install.md) covers nightly builds, AppImage, WSL, and NixOS.

## "Wait, what are you selling me?"

Nothing. We built T3 Code because we wanted the best possible development experience with agents. We were inspired by existing solutions like the Codex desktop app, Conductor, Claude Desktop and Cursor Glass, but none met our bar.

We wanted something performant, remote-ready, and truly open. If we ever go the wrong direction, we want you to have everything you need to fork and build the tool that you want.

## Documentation

- [Install and first run](./docs/user/install.md)
- [Remote access from a phone or another machine](./docs/user/remote-access.md)
- [Permission modes](./docs/user/permission-modes.md)
- [Source control](./docs/user/source-control.md)
- [Connect outside agents over MCP](./docs/user/outside-agents.md)
- [FAQ](./docs/user/faq.md)

[All docs](./docs/README.md) has the full list.

## Contributing

We have limited review capacity. Small, focused fixes are the most likely to be merged. Features need an approved discussion first.

- Read [CONTRIBUTING.md](./CONTRIBUTING.md) before you report a bug or open a pull request.
- Put feature requests in [Ideas](https://github.com/pingdotgg/t3code/discussions/categories/ideas).
- Build from source with the [development runbook](./docs/operations/development.md#first-checkout). The [architecture overview](./docs/internals/overview.md) explains how it works.
- Get help in [Discord](https://discord.gg/jn4EGJjrvv).

## License

[MIT](./LICENSE)
