# StickyNote

Windows 桌面便签。窗口浮在桌面上，可以贴边收起，文字、勾选和图片都保存在本机。

## 试用新版 StickyNote Studio

`desktop/` 默认显示一张小便签。点右上角的加号新建，点底部箭头翻页，点日期打开每日计划。点击纸边装饰固定位置，悬停时可以换纸、贴表情或切换清单。拖到左右边缘即可收起，鼠标移到相应边缘稍作停留即可取回。通过右上角菜单进入便签墙，点“小便签”返回。

在 Windows x64 上使用 Node.js 22.12+ 安装和启动。

```powershell
cd desktop
npm ci
npm run preview
```

开发预览从源码启动，支持热更新，数据单独保存在 `%LOCALAPPDATA%\StickyNote Studio Preview`。关闭小窗即可退出预览。要使用常规配置，运行 `npm start`。

运行 `npm test` 检查数据和提醒规则，`node tests/native-smoke.cjs` 测试独立窗口。运行 `npm run package` 后，打开 `desktop/release/StickyNote-win32-x64/StickyNote.exe`。复制到其他电脑时需保留整个输出文件夹。

新版数据位于 `%APPDATA%\StickyNote Studio`。旧版按页导入标题与正文副本，原有数据保持原样，图片和富文本格式暂不迁移。两个版本共用新建快捷键 `Ctrl+Alt+N`，同时运行时可能冲突。关闭主窗口后提醒在托盘运行，完全退出后暂停。语音入口聚焦日程标题，需使用微信输入法的语音快捷键。

内置手写字体的来源见[需求文档](docs/每日计划需求.md)，版权声明和许可随附在 `desktop/public/fonts/`。示例图片取自 Unsplash 的[海边列车](https://unsplash.com/photos/a-green-train-traveling-down-tracks-next-to-the-ocean-rYF-prmrzws)、[山湖](https://unsplash.com/photos/calm-lake-reflecting-misty-mountains-and-cloudy-sky-gTQ8U8NbDEc)和[雪山倒影](https://unsplash.com/photos/mountains-and-a-lake-reflect-into-the-water-kAka4DXUvDw)。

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
