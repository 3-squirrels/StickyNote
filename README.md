# StickyNote

适用于 Windows x64 和 Apple 芯片 Mac 的桌面便签。窗口浮在桌面上，可以贴边收起，文字、勾选和图片都保存在本机。

## StickyNote Studio

`desktop/` 使用 Tauri 2 和 Rust 提供桌面窗口、托盘、文件读写与更新功能，界面沿用 React 和 Vite。可从 [GitHub Releases](https://github.com/3-squirrels/StickyNote/releases/latest) 下载 Windows x64 或 Apple 芯片 Mac 版。

### 从源码启动

准备 Node.js 22.12+ 和稳定版 Rust。Windows x64 需要 MSVC 工具链、Microsoft C++ 生成工具中的「使用 C++ 的桌面开发」和 WebView2。Apple 芯片 Mac 需要原生 arm64 工具链和 Xcode 命令行工具。安装步骤见 [Tauri 开发环境指南](https://v2.tauri.app/start/prerequisites/)。

```sh
cd desktop
npm ci
npm start
```

`npm start` 运行 `tauri dev`，自动启动 Vite 并打开桌面窗口。开发数据写入 Tauri 数据目录下的 `dev/`，不会自动导入旧版便签。只看浏览器界面可运行 `npm run dev`，数据单独保存在浏览器中，托盘和全局快捷键需在桌面版中体验。

### 便签、日程与笔记

首次使用时只有一张空白便签。升级时会清掉旧版标记为未编辑的示例便签，保留已编辑的内容、笔记和计划。每张新便签默认解锁，点右上角的加号可新建独立便签。

- 拖动纸面空白处或底部六个点移动便签，拖右下角箭头调整大小。点击纸边装饰可固定或解除固定。
- 新建便签默认置顶。便签右上角提供置顶、收至右侧、顶部自动隐藏和新建按钮。单击或右键点「…」可固定位置、收至左侧、添加照片、收起或删除这张便签。误删后可从「… → 查看回收站」恢复。
- 点左下角的雪花，大小不同的雪花会慢慢飘落。纸张顶端、底部和贴纸朝上的边缘会逐渐积起一层薄雪，旋转贴纸时积雪也会随轮廓调整。再点一次就会停雪并清除积雪。每张便签单独记住开关状态，默认关闭。重新打开时积雪会从头开始。
- 点「收至右侧」或拖到屏幕右边，书签默认从右上角向下排列。拖到左边则从左上角排列。按住任意一张书签上下拖动，其他书签留在原位。松手时若位置被占用，拖动的书签会停在最近的空位。左右两侧分别记住每张书签的位置。悬停可预览，单击取回。
- 拖到屏幕顶部或点击顶部收起按钮后，便签只露出一小截原样式的纸边。多张便签的位置重叠时，纸边会自动错开。鼠标移到纸边展开，移开后收回。展开后可拖回桌面或点击按钮取消自动隐藏。
- 桌面便签全部收起后，Windows 双击托盘图标可查看「全部便签」，按 `Ctrl+Alt+N` 新建。Mac 点击菜单栏图标查看「全部便签」，按 `⌥⌘N` 新建。浏览器预览中，双击空桌面可新建，按 `Ctrl+F` 可找回便签。
- 点击便签底部的「字体和字号」可以预览字样，单独调整这张便签的字体和字号，也可以恢复跟随全局设置。插入图片后拖图片右下角可等比缩放。
- 点便签底部的「样式」打开纸张面板。点纸张或名称即可切换并保存当前便签的样式，可连续切换，点空白处或右上角的 × 收起面板。
- 点便签底部的笑脸打开「贴纸」。「锅小酥」有六种表情，「果冻」和「小豆泥」各有专属贴纸，「心情铺子」收录了笑脸、哭脸、雏菊、太阳和小橘猫等通用表情。贴纸可以自由搭配提醒角色。
- 「圣诞节」分类有圣诞老人、圣诞帽、圣诞围巾、平安苹果、圣诞礼物和圣诞树六款贴纸。把围巾拖到角色的脖子上，拖红色布料可调整围巾，透过领口仍能拖动角色。
- 点选贴纸后，拖贴纸本身移动，拖右下角的双箭头缩放，拖右上角的弯箭头旋转。点空白处或「完成」收起把手。
- 右键点击贴纸，选择「上移一层」「下移一层」「置于顶层」或「置于底层」，调整这张便签内贴纸的遮挡顺序。顺序自动保存，点选或拖动贴纸会保留原层级。已到顶层或底层时，无法继续移动的选项会变灰。
- 在「便签设置」里直接点纸面写一句话，或打开「喜欢的话」添加多句，点「完成」再保存设置。预览每 5 秒轮换纸张和语句，输入时暂停。点纸张名称可将当前预览设为默认纸，自动轮播不会改变默认纸。
- 在清单模式下，右键点某一行，选好事项的日期和开始时间。默认提前 5 分钟提醒，也可选提前 10 分钟或准时提醒。点行旁的小铃铛可以修改或取消。勾选完成的事项不会再提醒。
- 点击日期进入「每日计划」。默认显示今日计划单，按开始时间排列日程、待办和已设置提醒的便签清单项，未指定时间的待办排在最后。切换日期可查看其他天的计划。便签贴边或收起后，清单项仍会显示，勾选状态也会同步。
- 添加日程时在周历中按住一天的时间格，上下拖动选择起止时间。每格 15 分钟，单击默认选中 30 分钟，也可切换到手动选时。填好标题后保存。
- 新建日程默认提前 5 分钟提醒，可改成提前 10 分钟或不提醒。未选开始时间或默认提醒时间已过时，保存日程不会触发提醒。
- 在「便签设置 → 提醒角色」选择橘子糖、小豆泥、果冻、锅小酥或圣诞老人，点「预览」查看效果，再点「保存设置」。锅小酥会一片片落进盘子，圣诞老人会探头挥手。关闭动效或启用系统的减少动态效果选项后，日程和待办仍会显示静态提醒。
- 安装后默认开启开机自动启动，可在「便签设置 → 开机自动启动」中随时开关；手动关闭后更新版本不会重新开启。
- 右上角「… → 全部便签」可按标题和正文搜索，按桌面、侧边或已收起筛选。点一行即可定位或取回便签，点铅笔可直接编辑收起的便签。
- 选择「… → 收起这张」可暂时移出桌面，稍后从「已收起」取回。原来只放在便签墙上的内容也会转到这里。
- 每日计划与笔记共用一个小窗。点「笔记」可新建、编辑和预览 Markdown，也可以打开本地文件。点左上角「便签」回到桌面。

关闭主窗口后提醒继续在托盘或菜单栏运行，完全退出后暂停。语音入口会聚焦日程标题，需配合微信输入法的语音快捷键。

内置手写字体的来源见[需求文档](docs/每日计划需求.md)，版权声明和许可随附在 `desktop/public/fonts/`。为兼容旧版已编辑便签，保留了来自 Unsplash 的[海边列车](https://unsplash.com/photos/a-green-train-traveling-down-tracks-next-to-the-ocean-rYF-prmrzws)图片。

### 从旧版迁移数据

**首次切换到 Tauri 版时，请先完全退出 Electron 版，备份旧数据目录，再手动安装新版。** 旧版的 Windows 更新程序使用 `latest.yml`，无法通过 Tauri 的 `latest.json` 完成首次切换。两个版本的全局快捷键也可能冲突。

| 系统 | Electron 版数据目录 | Tauri 版数据目录 |
| --- | --- | --- |
| Windows | `%APPDATA%\StickyNote Studio` | `%APPDATA%\com.threesquirrels.stickynote.studio` |
| macOS | `~/Library/Application Support/StickyNote Studio` | `~/Library/Application Support/com.threesquirrels.stickynote.studio` |

- 正常运行非调试构建时，若目标文件及其备份均不存在，应用会从旧目录复制有效数据。旧目录保持原样。两个版本后续的编辑互不同步，切回旧版看不到新版中新增的内容。
- 两版沿用同一套 JSON 格式。`studio.json` 保存便签、图片、贴纸、日程、待办、笔记和设置，`windows.json` 保存窗口位置与大小。主文件损坏时会尝试读取同名 `.bak` 备份。换机时请在完全退出后备份这两份文件和已有的 `.bak` 文件。
- 从 Python 原版迁移时，在「便签设置 → … → 导入旧版便签」中导入 `data.json`。按页复制标题和正文，原数据保持不变，图片和富文本格式暂不迁移。

### 测试与本地构建

先在 `desktop/` 运行 `npm ci`。以下命令均从该目录开始执行。

```sh
npm run build
npm test
npm run test:native
cd src-tauri
cargo test --locked
cd ..
```

`npm run build` 只构建 Vite 前端，输出到 `desktop/dist/`。`npm test` 运行 JavaScript 测试，含 `tests/legacy` 下的旧版行为对照用例。`cargo test --locked` 使用锁定的 Rust 依赖测试 Tauri 桌面逻辑。

`npm run test:native` 在临时目录中运行 Tauri 调试版，检查字体、窗口缩放、子窗口编辑、侧边书签收放、提醒和退出保存。运行前请关闭占用本机 5188 端口的开发预览。测试使用默认的 Rust 目标目录，也支持通过 `CARGO_TARGET_DIR` 指定目录。

用 `node tests/bundle-smoke.cjs "<应用绝对路径>"` 检查内置前端能否独立启动、迁移和保存便签。Windows 传入程序本身的 `.exe` 文件，Apple 芯片 Mac 传入 `.app` 目录。测试只处理临时数据。

`npm run test:wrap` 会在独立的浏览器会话中拖动便签，检查标题、清单和正文在不同宽度下的换行及滚动。Windows 默认使用本机 Edge，其他系统使用 Chrome，可将环境变量 `STICKY_BROWSER` 设为 `chrome` 或 `msedge` 切换。

`npm run test:christmas` 会在独立的浏览器会话中检查不同尺寸便签的飘雪、清除积雪、贴纸添加与层级调整、圣诞老人提醒预览及重新加载后的设置。

| 命令 | 本地用途 | 默认输出目录，相对 `desktop/` |
| --- | --- | --- |
| `npm run package` | 运行 `tauri build --no-bundle`，编译应用但不生成安装包 | `src-tauri/target/release/` |
| `npm run dist:win` | 在 Windows x64 上手动构建 NSIS 安装程序 | `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/` |
| `npm run dist:mac` | 在 Apple 芯片 Mac 上手动构建 DMG | `src-tauri/target/aarch64-apple-darwin/release/bundle/dmg/` |

这些命令只在本地构建，不会创建 GitHub Release。**运行本地非调试构建也会使用正式数据目录。** 要隔离试用，在启动应用前将 `STICKY_USER_DATA` 设置为独立空目录的绝对路径。该模式跳过自动迁移和检查更新。`STICKY_TEST=1` 未指定数据目录时使用临时目录。

### 安装与更新

从 v0.4.3 及更早的 Electron 版本首次升级到 Tauri 版时，请先退出旧版，再手动安装一次新版。首次启动后请核对原有便签和设置，确认数据完整后再清理旧版。使用 v0.5.0 或更高版本的 Windows 正式版用户可以直接在应用内更新。

启用更新的构建会在启动约 10 秒后自动检查，之后每 12 小时检查一次。也可以从「便签设置 → … → 检查更新」或托盘、菜单栏手动检查。离线时仍可正常使用便签。

- **Windows x64** 初次安装使用 `StickyNote-Setup-版本号.exe`。后续更新要求应用内置对应的更新公钥，默认本地 Windows 构建未启用更新。点「立即更新」后下载安装包，验证签名并保存数据后再安装。下载中选「稍后安装」可继续编辑，同一次运行中可从「检查更新」查看进度。正常退出不会自动安装。
- **Apple 芯片 Mac** 打开 `StickyNote-版本号-mac-arm64.dmg`，将 StickyNote Studio 拖入「应用程序」。收到更新提醒后点「前往下载」，退出应用再用新版替换。当前构建流程使用临时签名，尚未配置 Apple Developer ID 签名或公证。首次打开可能受系统限制，参阅 [Apple 关于安全打开应用的说明](https://support.apple.com/zh-cn/102445)。

Mac 应用内按 `⌘N` 新建便签、`⌘F` 搜索、`⌘,` 打开设置。顶部自动收纳的触发位置在菜单栏下方。点程序坞图标可重新打开主窗口，按 `⌘Q` 完全退出。

### 维护者发布流程

向 `main` 提交拉取请求时，如果改动了 `desktop/` 或[桌面构建工作流](.github/workflows/desktop-release.yml)，CI 会在 Windows x64 和 macOS arm64 上运行测试、编译应用。普通推送和拉取请求均不会创建 Release。

1. 发布前在 `desktop/` 下同步 `package.json`、`package-lock.json`、`src-tauri/Cargo.toml` 和 `src-tauri/Cargo.lock` 中的应用版本，选择未使用的正式版本号。保持应用标识 `com.threesquirrels.stickynote.studio` 不变。
2. 按 [Tauri 更新签名指南](https://v2.tauri.app/plugin/updater/) 保管签名密钥。在 GitHub Actions 中配置仓库变量 `TAURI_UPDATER_PUBLIC_KEY` 和密钥 `TAURI_SIGNING_PRIVATE_KEY`，有密码时配置 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`。切勿提交私钥。更新签名与 Windows 代码签名用途不同，当前工作流尚未配置 Windows 代码签名证书。
3. 仅在准备发布时，从 `main` 手动运行 **Build Tauri desktop apps and draft release**。两端构建成功后会创建 `v版本号` 草稿，已有同名版本或标签时停止。
4. 核对草稿中的 `.exe`、`.exe.sig`、`latest.json` 和 `.dmg`，保留附件名。用备份副本验证旧版首次迁移，检查重启后的便签、日程、笔记、设置及窗口位置。后续版本还需验证上一版 Tauri 应用能检查并安装更新。确认后再手动发布为最新正式版。

## Python 原版（仅 Windows）

- 新建、拖动、缩放便签，也可以置顶或锁定位置。
- 把便签拖到屏幕边缘后收起。贴在顶部时，鼠标移到露出的纸边即可展开。
- 一张便签里用页签分开不同待办，点页签切换内容。
- 清单模式可以勾选事项，标题上的完成数只统计当前页。
- 正文支持一部分 Markdown：标题、加粗、斜体、删除线、行内代码、代码块、列表、引用、分割线和链接。光标离开该行后标记会藏起来，链接用 Ctrl+单击或双击打开。
- 选中文字后可以改颜色、加粗，或单独加一条删除线。勾选事项自带的横线可以单独去掉，勾选框还在。
- 可以粘贴图片，右键插入日期。
- 右上角收起会把便签放进记录，不会删掉。彻底删除前会先进入回收站，可以从记录里恢复。
- 系统托盘可以展开靠边便签、打开记录、新建或退出。快捷键 `Ctrl+Alt+N` 新建一张便签。
- 设置里可以调整字体、默认颜色、透明度和开机自启。

### 运行

需要 Windows 和 Python 3.12。

```bat
py -3.12 -m venv venv
venv\Scripts\python.exe -m pip install -r requirements.txt
venv\Scripts\python.exe sticky_notes.py
```

### 合并到 main

`main` 是主分支。功能改动放在自己的分支上，通过拉取请求合进 `main`。合进去之前，GitHub Actions 会运行 `tests` 里的自动化测试，测试不通过就不能合并。

### 打包

双击 `build.bat`，或在项目目录执行它。打包完成后，程序在 `dist\StickyNotes.exe`。

### 数据放在哪里

Python 原版将数据保存在本机的以下位置。

```text
%APPDATA%\StickyNotes\data.json
%APPDATA%\StickyNotes\images\
```

换电脑或重装时，备份这个目录就能带走原来的便签。
