# StickyNote

Windows 桌面便签。窗口浮在桌面上，可以贴边收起，文字、勾选和图片都保存在本机。

## 试用新版 StickyNote Studio

`desktop/` 首次打开只有一张空白便签。升级时会清掉旧版标记为未编辑的示例便签，保留已编辑的内容、笔记和计划。每张新便签默认解锁，点右上角的加号可新建独立便签。

- 拖动纸面空白处或底部六个点移动便签，拖右下角箭头调整大小。点击纸边装饰可固定或解除固定。
- 拖到屏幕右侧或左侧即可收起，也可在「更多操作」里选择收纳方向。收起的便签排成一列小书签，悬停预览，单击取回。
- 鼠标移到便签上，点击底部「字体和字号」可单独调整这张便签的字号。插入图片后拖图片右下角可等比缩放。
- 点击日期进入「每日计划」，添加日程时在周历中按住一天的时间格，上下拖动选择起止时间。每格 15 分钟，单击默认选中 30 分钟，也可切换到手动选时。填好标题后保存。
- 从右上角菜单进入便签墙，可管理收回的便签。点「小便签」返回桌面。

在 Windows x64 上使用 Node.js 22.12+ 安装和启动。

```powershell
cd desktop
npm ci
npm run preview
```

开发预览从源码启动，支持热更新，数据单独保存在 `%LOCALAPPDATA%\StickyNote Studio Preview`。关闭小窗即可退出预览。要使用常规配置，运行 `npm start`。

运行 `npm test` 检查数据、提醒和更新规则，`node tests/native-smoke.cjs` 测试独立窗口。运行 `npm run package` 可生成便携版 `desktop/release/StickyNote-win32-x64/StickyNote.exe`。复制到其他电脑时需保留整个输出文件夹。

新版数据位于 `%APPDATA%\StickyNote Studio`。旧版按页导入标题与正文副本，原有数据保持原样，图片和富文本格式暂不迁移。两个版本共用新建快捷键 `Ctrl+Alt+N`，同时运行时可能冲突。关闭主窗口后提醒在托盘运行，完全退出后暂停。语音入口聚焦日程标题，需使用微信输入法的语音快捷键。

内置手写字体的来源见[需求文档](docs/每日计划需求.md)，版权声明和许可随附在 `desktop/public/fonts/`。示例图片取自 Unsplash 的[海边列车](https://unsplash.com/photos/a-green-train-traveling-down-tracks-next-to-the-ocean-rYF-prmrzws)、[山湖](https://unsplash.com/photos/calm-lake-reflecting-misty-mountains-and-cloudy-sky-gTQ8U8NbDEc)和[雪山倒影](https://unsplash.com/photos/mountains-and-a-lake-reflect-into-the-water-kAka4DXUvDw)。

## Windows 安装版与更新

首次发布后，从 [GitHub Releases](https://github.com/3-squirrels/StickyNote/releases/latest) 下载 `StickyNote-Setup-版本号.exe`，退出正在运行的旧版再安装。便携版用户需要手动安装一次，已有 Studio 数据仍从 `%APPDATA%\StickyNote Studio` 读取。开发预览和便携版不检查更新。

安装版在启动约 10 秒后检查一次，运行期间每 12 小时检查一次。也可从「便签设置 → … → 检查更新」或托盘菜单手动检查。检查使用公开仓库，无需登录 GitHub，便签内容留在本机。

- 选择「稍后再说」会关闭提醒。选择「立即更新」才会下载，校验并保存成功后自动安装和重启。
- 下载中选择「稍后安装」可继续编辑。同一次运行中，再次点「检查更新」即可查看进度或重启更新。正常退出不会自动安装。
- 有未提交的日程或设置时，先保存或取消编辑。保存失败会暂停安装。网络不可用时仍可离线使用。

### 维护者发布流程

1. 首版使用 `desktop/package.json` 的版本号。后续在 `desktop` 目录运行 `npm version patch --no-git-tag-version`，将版本和锁文件随改动一起合入 `main`。请保留原有的应用 ID、产品名和数据目录。
2. 在 GitHub Actions 选择 **Draft Windows release**，从 `main` 手动运行。工作流运行测试、构建 Windows x64 安装版并验证清单，只创建 `v版本号` 草稿。普通推送不触发发布。若只需本地构建，在 `desktop` 运行 `npm run dist:win`，输出到 `desktop/release/`，不会上传文件。
3. 核对草稿里的安装包、同名 `.exe.blockmap` 和 `latest.yml`，试装并填写更新说明。确认后发布为最新正式版。请勿单独重命名附件，或将不含更新清单的旧版设为 Latest。
4. 分发前用上一版安装程序实测升级，确认重启后版本、便签、日程、笔记、设置和窗口位置。首次联调可在单独的公开测试仓库中配置相同的发布流程，用两个递增版本验证。

当前工作流未配置 Windows 代码签名证书。清单中的 SHA-512 用于校验下载文件，无法证明发布者身份。公开分发前建议配置代码签名，并限制仓库的发布权限。

## 原版能做什么

- 新建、拖动、缩放便签，也可以置顶或锁定位置。
- 把便签拖到屏幕边缘后收起。贴在最上方时，鼠标完全贴到屏幕上沿才会展开。
- 一张便签里用页签分开不同待办，点页签切换内容。
- 清单模式可以勾选事项，标题上的完成数只统计当前页。
- 正文支持一部分 Markdown：标题、加粗、斜体、删除线、行内代码、代码块、列表、引用、分割线和链接。光标离开该行后标记会藏起来，链接用 Ctrl+单击或双击打开。
- 选中文字后可以改颜色、加粗，或单独加一条删除线。勾选事项自带的横线可以单独去掉，勾选框还在。
- 可以粘贴图片，右键插入日期。
- 右上角收起会把便签放进记录，不会删掉。彻底删除前会先进入回收站，可以从记录里恢复。
- 系统托盘可以展开靠边便签、打开记录、新建或退出。快捷键 `Ctrl+Alt+N` 新建一张便签。
- 设置里可以调整字体、默认颜色、透明度和开机自启。

## 运行

需要 Windows 和 Python 3.12。

```bat
py -3.12 -m venv venv
venv\Scripts\python.exe -m pip install -r requirements.txt
venv\Scripts\python.exe sticky_notes.py
```

## 合并到 main

`main` 是主分支。功能改动放在自己的分支上，通过拉取请求合进 `main`。合进去之前，GitHub Actions 会运行 `tests` 里的自动化测试，测试不通过就不能合并。

## 打包

双击 `build.bat`，或在项目目录执行它。打包完成后，程序在 `dist\StickyNotes.exe`。

## 数据放在哪里

便签内容不在这个仓库里。程序写到：

```text
%APPDATA%\StickyNotes\data.json
%APPDATA%\StickyNotes\images\
```

换电脑或重装时，备份这个目录就能带走原来的便签。
