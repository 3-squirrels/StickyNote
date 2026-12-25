# StickyNote Studio 更新说明

开发模式、隔离测试和未配置更新公钥的 Windows 构建均关闭更新检查。正式版在启动 10 秒后检查一次，随后每 12 小时检查一次。也可从应用内打开「检查更新」。后台检查失败或没有新版时保持安静。

## 弹窗里的更新摘要

手动运行桌面发布工作流时，在「更新摘要」里填写一到三条用户能感知的变化，用中文分号隔开。例如「新增两组贴纸；愣愣鱼会跳海草舞；修复贴纸选中时的黑框」。每条尽量写成一句短话，超过 36 个字符的部分会在弹窗中省略。

工作流将同一份摘要写入 Windows 的 `latest.json` 的 `notes` 和 Mac 读取的 GitHub Release 正文开头。摘要留空时，自动生成的 GitHub 变更列表不会挤进弹窗。审核草稿时请核对两处内容，单独修改 Release 正文不会同步修改已上传的 `latest.json`。

## Windows x64

应用从 [GitHub Releases](https://github.com/3-squirrels/StickyNote/releases) 的 `latest/download/latest.json` 获取稳定版。只有用户点击「立即更新」才会下载。下载时选择「稍后安装」会取消此次自动重启，本次运行中可重新打开「检查更新」继续安装。退出程序会丢弃暂存的安装文件。安装前必须成功保存便签，保存失败可重试。

首次准备正式版本时，按照 [Tauri 更新插件的签名说明](https://v2.tauri.app/plugin/updater/) 在受控环境生成并备份一对更新密钥。已有密钥时沿用原密钥，已安装的客户端只信任构建时内置的公钥。

| 配置项 | 用途 |
| --- | --- |
| `TAURI_UPDATER_PUBLIC_KEY` | 将公钥文件内容保存到 GitHub Actions 的 Variables，构建时注入 `plugins.updater.pubkey` |
| `TAURI_SIGNING_PRIVATE_KEY` | 将私钥内容保存到 GitHub Actions 的 Secrets |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | 将私钥密码保存到 GitHub Actions 的 Secrets |

正式 Windows 构建开启 `bundle.createUpdaterArtifacts`，保留安装包的原始字节和对应签名。私钥和密码不可写入仓库、前端或发布附件。更新包签名与 Windows 代码签名分别配置。

使用稳定版本号 `X.Y.Z` 和标签 `vX.Y.Z`。审核发布草稿时检查 `latest.json` 的 `version`，以及 `platforms.windows-x86_64` 下的两个字段。

* `url` 应为 `https://github.com/3-squirrels/StickyNote/releases/download/vX.Y.Z/StickyNote-Setup-X.Y.Z.exe`。
* `signature` 应为该安装包的 `.sig` 文件内容。下载后由 [Tauri 更新插件](https://docs.rs/tauri-plugin-updater/latest/tauri_plugin_updater/struct.Update.html) 验证。

原 Electron 版读取 `latest.yml`，无法读取 Tauri 的 `latest.json`。从 Electron 版首次切换时需手动安装一次 Tauri 版，并确认原有数据已载入。

## macOS Apple 芯片

沿用手动更新。原生端检查 GitHub 最新正式发布中的 `StickyNote-X.Y.Z-mac-arm64.dmg` 附件。点击「前往下载」才会在浏览器打开本仓库对应版本的下载地址。下载完成后退出应用，将新版拖入「应用程序」并替换旧版。
