# StickyNote

Windows 桌面便签。窗口浮在桌面上，可以贴边收起，文字、勾选和图片都保存在本机。

## 能做什么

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
