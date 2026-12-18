#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
桌面便签工具 StickyNotes
功能：桌面悬浮便签、透明度调节、开机自启、系统托盘
"""

import ctypes
from ctypes import wintypes
import datetime
import json
import os
import re
import shutil
import sys
import webbrowser
import threading
import uuid
import winreg
import winsound

# 必须在导入 tkinter 之前声明 DPI 感知。
# 左边屏幕是 125% 时，如果只按主屏幕的 100% 来画，系统会把整窗放大，字和圆角都会发虚。
# Per-Monitor V2 让每块屏幕都用自己的真实像素。
def _enable_dpi_awareness():
    if sys.platform != "win32":
        return
    try:
        user32 = ctypes.windll.user32
        user32.SetProcessDpiAwarenessContext.restype = ctypes.c_bool
        user32.SetProcessDpiAwarenessContext.argtypes = [ctypes.c_void_p]
        if user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4)):
            return
    except Exception:
        pass
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(2)
        return
    except Exception:
        pass
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(1)
    except Exception:
        try:
            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:
            pass


_enable_dpi_awareness()

import tkinter as tk
from tkinter import font as tkfont

import pystray
from PIL import Image, ImageDraw, ImageFilter, ImageGrab, ImageTk

APP_NAME = "StickyNotes"
APP_DIR = os.path.join(os.environ.get("APPDATA", os.path.expanduser("~")), APP_NAME)
DATA_FILE = os.path.join(APP_DIR, "data.json")
IMAGE_DIR = os.path.join(APP_DIR, "images")
IMAGE_MARK = "\uFFFC"
RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"

NOTE_COLORS = [
    "#FFF6A8", "#FFD6DE", "#D4E7FF", "#D8F5DE",
    "#FFE3C2", "#E7D9F8", "#FFFFFF", "#1D1D1F",
]
# 选中文字后浮出的颜色。空字符串是“跟便签原来的字色”。
TEXT_COLORS = (
    "",
    "#1D1D1F",
    "#FFFFFF",
    "#FF3B30",
    "#FF9F0A",
    "#34C759",
    "#007AFF",
    "#AF52DE",
)
TEXT_COLOR_NAMES = {
    "": "默认颜色",
    "#1D1D1F": "黑色",
    "#FFFFFF": "白色",
    "#FF3B30": "红色",
    "#FF9F0A": "橙色",
    "#34C759": "绿色",
    "#007AFF": "蓝色",
    "#AF52DE": "紫色",
}

PAPER = "#F5F5F7"
INK = "#1D1D1F"
MUTED = "#86868B"
LINE = "#D2D2D7"
WASH = "#E5E5EA"
HOVER = "#F2F2F7"
WHITE = "#FFFFFF"
BLUE = "#007AFF"
CHROMA = "#010203"
CORNER = 22
PAGE_BAR = 34
BAR_EDGE = 26
_POPUP = None
_POPUP_OWNER = None
_POPUP_SKIP = False
_POPUP_FILTER = False
_MODAL_DEPTH = 0

EDGE_SIZE = 5  # 贴边拖拽改大小的热区，颜色与便签一致，不画出边框
DOCK_PEEK = 8       # 左右和下边收起后留下的细条宽度
DOCK_PEEK_TOP = 2   # 贴在最上沿时只留一条很细的边，避免路过就碰到
DOCK_TRIGGER = 18   # 松手时距离工作区外缘小于该值就自动收起
DOCK_HOVER = 28     # 左右和下边：光标靠近屏幕边缘，且对准这条便签，就滑出
DOCK_HOVER_TOP = 0  # 上边：光标必须贴到工作区最上沿那一行才滑出

_user32 = ctypes.WinDLL("user32", use_last_error=True)


class _POINT(ctypes.Structure):
    _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]


class _RECT(ctypes.Structure):
    _fields_ = [
        ("left", ctypes.c_long),
        ("top", ctypes.c_long),
        ("right", ctypes.c_long),
        ("bottom", ctypes.c_long),
    ]


class _MONITORINFO(ctypes.Structure):
    _fields_ = [
        ("cbSize", ctypes.c_ulong),
        ("rcMonitor", _RECT),
        ("rcWork", _RECT),
        ("dwFlags", ctypes.c_ulong),
    ]


_user32.MonitorFromPoint.argtypes = [_POINT, ctypes.c_ulong]
_user32.MonitorFromPoint.restype = ctypes.c_void_p
_user32.GetMonitorInfoW.argtypes = [ctypes.c_void_p, ctypes.POINTER(_MONITORINFO)]
_user32.GetMonitorInfoW.restype = ctypes.c_bool
_user32.GetParent.argtypes = [ctypes.c_void_p]
_user32.GetParent.restype = ctypes.c_void_p
_user32.SetWindowPos.argtypes = [
    ctypes.c_void_p, ctypes.c_void_p,
    ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
    ctypes.c_uint,
]
_user32.SetWindowPos.restype = ctypes.c_bool
_user32.ShowWindow.argtypes = [ctypes.c_void_p, ctypes.c_int]
_user32.ShowWindow.restype = ctypes.c_bool

_kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
_kernel32.CreateMutexW.argtypes = [ctypes.c_void_p, ctypes.c_bool, ctypes.c_wchar_p]
_kernel32.CreateMutexW.restype = ctypes.c_void_p
_ERROR_ALREADY_EXISTS = 183
_SINGLETON_HANDLE = None
SHOW_FLAG = os.path.join(APP_DIR, "show.flag")

if ctypes.sizeof(ctypes.c_void_p) == 8:
    _get_window_long = _user32.GetWindowLongPtrW
    _set_window_long = _user32.SetWindowLongPtrW
    _get_window_long.restype = ctypes.c_ssize_t
    _set_window_long.restype = ctypes.c_ssize_t
    _get_window_long.argtypes = [ctypes.c_void_p, ctypes.c_int]
    _set_window_long.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_ssize_t]
else:
    _get_window_long = _user32.GetWindowLongW
    _set_window_long = _user32.SetWindowLongW
    _get_window_long.restype = ctypes.c_long
    _set_window_long.restype = ctypes.c_long
    _get_window_long.argtypes = [ctypes.c_void_p, ctypes.c_int]
    _set_window_long.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_long]

DEFAULT_SETTINGS = {
    "auto_start": False,
    "default_alpha": 1.0,
    "default_color": "#FFF6A8",
    "font_family": "Microsoft YaHei",
    "font_size": 12,
}


# ==================== 工具函数 ====================

def shade(hex_color, amount):
    """调整颜色亮度，amount 为正变亮，为负变暗"""
    r = max(0, min(255, int(hex_color[1:3], 16) + int(255 * amount)))
    g = max(0, min(255, int(hex_color[3:5], 16) + int(255 * amount)))
    b = max(0, min(255, int(hex_color[5:7], 16) + int(255 * amount)))
    return f"#{r:02x}{g:02x}{b:02x}"


def checkbox_prefix(line_text):
    """清单行开头的勾选框和它后面的空格。"""
    if not line_text or line_text[0] not in "☐☑":
        return ""
    end = 1
    while end < len(line_text) and end <= 2 and line_text[end] == " ":
        end += 1
    return line_text[:end]


def line_body(line_text):
    return (line_text or "").replace("☐", "").replace("☑", "").strip()


def checklist_counts(text):
    done = total = 0
    for line in (text or "").splitlines():
        if line.startswith("☑"):
            done += 1
            total += 1
        elif line.startswith("☐"):
            total += 1
    return done, total


def is_date_line(line):
    """整行只有一个精确到日的日期时，把它当成时间戳，而不是待办。"""
    body = line_body(line).replace(IMAGE_MARK, "").strip()
    if not body:
        return False
    return bool(
        re.fullmatch(r"\d{4}年\d{1,2}月\d{1,2}日", body)
        or re.fullmatch(r"\d{4}-\d{2}-\d{2}", body)
        or re.fullmatch(r"\d{4}/\d{1,2}/\d{1,2}", body)
    )


def format_day(day=None):
    day = day or datetime.date.today()
    return f"{day.year}年{day.month}月{day.day}日"


def tab_caption(title):
    title = (title or "").strip() or "待办"
    if len(title) <= 8:
        return title
    return title[:7] + "…"


def _index_pair(index):
    line, col = str(index).split(".", 1)
    return int(line), int(col)


def _shift_point(line, col, shifts):
    if line < 1 or line > len(shifts):
        return line, col
    kind, amount = shifts[line - 1]
    if kind == "insert":
        return line, col + amount
    if kind == "delete":
        return line, 0 if col < amount else col - amount
    if kind == "clear":
        return line, 0
    return line, col


def _apply_line_shifts(spans, shifts):
    result = []
    for span in spans or []:
        if not isinstance(span, dict):
            continue
        try:
            start_line, start_col = _index_pair(span.get("start"))
            end_line, end_col = _index_pair(span.get("end"))
        except (TypeError, ValueError):
            continue
        start_line, start_col = _shift_point(start_line, start_col, shifts)
        end_line, end_col = _shift_point(end_line, end_col, shifts)
        if (start_line, start_col) >= (end_line, end_col):
            continue
        item = dict(span)
        item["start"] = f"{start_line}.{start_col}"
        item["end"] = f"{end_line}.{end_col}"
        result.append(item)
    return result


def _finish_checklist_shift(text, spans, shifts, more):
    shifted = _apply_line_shifts(spans, shifts)
    if more is None:
        return text, shifted
    return text, shifted, _apply_line_shifts(more, shifts)


def prefix_checklist_text(text, spans, more=None):
    """给每一行补上未完成的勾选框，并跟着挪动字色范围。"""
    text = text or ""
    if not text.strip():
        lines = text.split("\n")
        shifts = [("insert", 3)] + [("same", 0)] * max(0, len(lines) - 1)
        return _finish_checklist_shift("☐  " + text, spans, shifts, more)
    lines = text.split("\n")
    new_lines = []
    shifts = []
    for line in lines:
        stripped = line.lstrip()
        if not stripped:
            new_lines.append("" if line else line)
            shifts.append(("clear", len(line)) if line else ("same", 0))
            continue
        if stripped.startswith(("☐", "☑")) or is_date_line(line):
            new_lines.append(line)
            shifts.append(("same", 0))
            continue
        new_lines.append("☐  " + line)
        shifts.append(("insert", 3))
    return _finish_checklist_shift("\n".join(new_lines), spans, shifts, more)


def strip_checklist_text(text, spans, more=None):
    """去掉行首勾选框，字色范围跟着收回来。"""
    lines = (text or "").split("\n")
    new_lines = []
    shifts = []
    for line in lines:
        if line.startswith("☑  ") or line.startswith("☐  "):
            cut = 3
        elif line.startswith("☑ ") or line.startswith("☐ "):
            cut = 2
        else:
            cut = 0
        new_lines.append(line[cut:])
        shifts.append(("delete", cut) if cut else ("same", 0))
    return _finish_checklist_shift("\n".join(new_lines), spans, shifts, more)


def _copy_font_styles(spans):
    copied = []
    for span in spans or []:
        if not isinstance(span, dict):
            continue
        kind = span.get("kind")
        start, end = span.get("start"), span.get("end")
        if kind not in ("bold", "strike", "plain") or not start or not end:
            continue
        copied.append({"start": str(start), "end": str(end), "kind": kind})
    return copied


def _copy_font_colors(spans):
    copied = []
    for span in spans or []:
        if not isinstance(span, dict):
            continue
        start, end = span.get("start"), span.get("end")
        color = str(span.get("color") or "").upper()
        if not start or not end or not color:
            continue
        copied.append({"start": str(start), "end": str(end), "color": color})
    return copied


def normalize_pages(data):
    """旧便签没有页签时，整段文字成为第一页，避免内容被拆丢。"""
    data = data or {}
    pages = []
    raw = data.get("pages")
    if isinstance(raw, list):
        seen = set()
        for item in raw:
            if not isinstance(item, dict):
                continue
            title = str(item.get("title") or "").strip() or "待办"
            page_id = str(item.get("id") or uuid.uuid4())
            if page_id in seen:
                page_id = str(uuid.uuid4())
            seen.add(page_id)
            pages.append({
                "id": page_id,
                "title": title[:12],
                "text": item.get("text") if isinstance(item.get("text"), str) else "",
                "font_colors": _copy_font_colors(item.get("font_colors")),
                "font_styles": _copy_font_styles(item.get("font_styles")),
                "images": _copy_images(item.get("images")),
            })
    if not pages:
        pages.append({
            "id": str(uuid.uuid4()),
            "title": "待办",
            "text": data.get("text") or "",
            "font_colors": _copy_font_colors(data.get("font_colors")),
            "font_styles": _copy_font_styles(data.get("font_styles")),
            "images": _copy_images(data.get("images")),
        })
    active = str(data.get("active_page") or "")
    if active not in {page["id"] for page in pages}:
        active = pages[0]["id"]
    if (data.get("text") or "").strip() and not any((page.get("text") or "").strip() for page in pages):
        for page in pages:
            if page["id"] == active:
                page["text"] = data.get("text") or ""
                if not page["font_colors"]:
                    page["font_colors"] = _copy_font_colors(data.get("font_colors"))
                break
    return pages, active


def stored_note_blob(note):
    parts = [note.get("text") or ""]
    for page in note.get("pages") or []:
        if isinstance(page, dict):
            parts.append(page.get("title") or "")
            parts.append(page.get("text") or "")
    return "\n".join(parts)


def stored_checklist_counts(note):
    pages = [page for page in (note.get("pages") or []) if isinstance(page, dict)]
    if not pages:
        return checklist_counts(note.get("text") or "")
    done = total = 0
    for page in pages:
        page_done, page_total = checklist_counts(page.get("text") or "")
        done += page_done
        total += page_total
    return done, total


def _markdown_title(body):
    """记录列表里去掉标记，只留读得出来的那一句。"""
    body = re.sub(r"^#{1,6}\s+", "", body)
    body = re.sub(r"^>\s?", "", body)
    body = re.sub(r"^(?:[-*+]|\d{1,3}[.)])\s+", "", body)
    body = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", body)
    for token in ("**", "__", "~~", "`"):
        body = body.replace(token, "")
    return body.strip()


def title_from_text(text):
    for line in (text or "").splitlines():
        body = _markdown_title(line_body(line).replace(IMAGE_MARK, ""))
        if body and not is_date_line(body):
            return body[:32]
    if IMAGE_MARK in (text or ""):
        return "图片"
    return "（空白便签）"


def _range_taken(occupied, start, end):
    return any(start < stop and end > begin for begin, stop in occupied)


def _add_marked(spans, occupied, start, end, style, left, right, url=""):
    if end - start <= left + right or _range_taken(occupied, start, end):
        return
    inner_start = start + left
    inner_end = end - right
    if inner_start >= inner_end:
        return
    spans.append({"start": start, "end": inner_start, "style": style, "mark": True, "url": ""})
    spans.append({
        "start": inner_start, "end": inner_end, "style": style, "mark": False, "url": url,
    })
    spans.append({"start": inner_end, "end": end, "style": style, "mark": True, "url": ""})
    occupied.append((start, end))


def _inline_spans(text, offset):
    spans = []
    occupied = []
    if not text or IMAGE_MARK in text and text.strip(IMAGE_MARK) == "":
        return spans
    patterns = (
        ("code", re.compile(r"`([^`\n]+)`"), 1, 1),
        ("bold_italic", re.compile(r"\*\*\*(.+?)\*\*\*"), 3, 3),
        ("bold_italic", re.compile(r"___(.+?)___"), 3, 3),
        ("bold", re.compile(r"\*\*(.+?)\*\*"), 2, 2),
        ("bold", re.compile(r"__(.+?)__"), 2, 2),
        ("strike", re.compile(r"~~(.+?)~~"), 2, 2),
        ("italic", re.compile(r"(?<!\*)\*(?!\*)(.+?)\*(?!\*)"), 1, 1),
        ("italic", re.compile(r"(?<![A-Za-z0-9])_(?!_)(.+?)_(?![A-Za-z0-9])"), 1, 1),
    )
    for style, pattern, left, right in patterns:
        for match in pattern.finditer(text):
            chunk = match.group(0)
            if IMAGE_MARK in chunk or not match.group(1).strip():
                continue
            _add_marked(
                spans, occupied, offset + match.start(), offset + match.end(),
                style, left, right,
            )
    for match in re.finditer(r"\[([^\]\n]+)\]\(([^)\s]+)\)", text):
        chunk = match.group(0)
        label = match.group(1).strip()
        url = match.group(2).strip()
        if not label or not url or IMAGE_MARK in chunk:
            continue
        if not re.match(r"^(https?://|mailto:)", url, re.I):
            continue
        _add_marked(
            spans, occupied, offset + match.start(), offset + match.end(),
            "link", 1, len(chunk) - 1 - len(match.group(1)), url,
        )
    return spans


def markdown_line_spans(line, fenced=False):
    """一行里的 Markdown 范围。mark 为真的是要藏起来的记号。"""
    prefix_len = len(checkbox_prefix(line))
    body = line[prefix_len:]
    if prefix_len == 0 and (fenced or body.startswith("```")):
        toggle = body.startswith("```")
        return [{"start": 0, "end": len(line), "style": "code", "mark": False, "url": ""}], (
            not fenced if toggle else fenced
        )
    if prefix_len == 0 and re.fullmatch(r"(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,}", body.strip() or ""):
        return [{"start": 0, "end": len(line), "style": "rule", "mark": False, "url": ""}], fenced
    spans = []
    content_at = prefix_len
    heading = re.match(r"(#{1,6})[ \t]+", body) if prefix_len == 0 else None
    quote = re.match(r">[ \t]?", body) if prefix_len == 0 and heading is None else None
    bullet = re.match(r"([-*+]|\d{1,3}[.)])[ \t]+", body) if (
        prefix_len == 0 and heading is None and quote is None
    ) else None
    if heading is not None:
        level = min(3, len(heading.group(1)))
        content_at = prefix_len + heading.end()
        spans.append({
            "start": prefix_len, "end": content_at, "style": f"h{level}", "mark": True, "url": "",
        })
        spans.append({
            "start": content_at, "end": len(line), "style": f"h{level}", "mark": False, "url": "",
        })
    elif quote is not None:
        content_at = prefix_len + quote.end()
        spans.append({
            "start": prefix_len, "end": content_at, "style": "quote", "mark": True, "url": "",
        })
        spans.append({
            "start": content_at, "end": len(line), "style": "quote", "mark": False, "url": "",
        })
    elif bullet is not None:
        token = re.match(r"([-*+]|\d{1,3}[.)])", body)
        content_at = prefix_len + bullet.end()
        spans.append({
            "start": prefix_len,
            "end": prefix_len + token.end(),
            "style": "bullet",
            "mark": False,
            "url": "",
        })
    spans.extend(_inline_spans(line[content_at:], content_at))
    return spans, fenced


def _safe_image_id(value):
    value = str(value or "")
    if len(value) == 32 and all(char in "0123456789abcdef" for char in value):
        return value
    return ""


def _copy_images(images):
    copied = []
    for item in images or []:
        image_id = _safe_image_id(item)
        if image_id:
            copied.append(image_id)
    return copied


def _limit_image(image, limit):
    width, height = image.size
    longest = max(width, height)
    if longest <= limit or longest <= 0:
        return image
    scale = limit / longest
    return image.resize(
        (max(1, int(width * scale)), max(1, int(height * scale))),
        Image.Resampling.LANCZOS,
    )


def save_pasted_image(image):
    """把粘贴进来的图片收成一份 PNG，返回文件名里的编号。"""
    image = _limit_image(image.convert("RGBA"), 1600)
    image_id = uuid.uuid4().hex
    os.makedirs(IMAGE_DIR, exist_ok=True)
    image.save(os.path.join(IMAGE_DIR, image_id + ".png"), "PNG")
    return image_id


def load_saved_image(image_id):
    image_id = _safe_image_id(image_id)
    if not image_id:
        return None
    path = os.path.join(IMAGE_DIR, image_id + ".png")
    if not os.path.isfile(path):
        return None
    try:
        with Image.open(path) as handle:
            return handle.convert("RGBA")
    except Exception:
        return None


def clipboard_image():
    """剪贴板里是图片或图片文件时返回图像，是文字时返回空。"""
    try:
        data = ImageGrab.grabclipboard()
    except Exception:
        return None
    if isinstance(data, Image.Image):
        return data.copy()
    if isinstance(data, list):
        images = []
        for path in data:
            if not isinstance(path, str):
                continue
            if os.path.splitext(path)[1].lower() not in {
                ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".tif", ".tiff",
            }:
                continue
            try:
                with Image.open(path) as handle:
                    images.append(handle.copy())
            except Exception:
                continue
        if images:
            return images
    return None


def _dump_pieces(widget, start="1.0", end="end-1c"):
    try:
        dumped = widget.dump(start, end, text=True, image=True)
    except tk.TclError:
        return []
    if dumped and isinstance(dumped[0], str):
        return list(zip(dumped[0::3], dumped[1::3], dumped[2::3]))
    return list(dumped or [])


def collect_image_ids(data):
    found = set()
    notes = [note for note in (data.get("notes") or []) if isinstance(note, dict)]
    for item in data.get("trash") or []:
        if isinstance(item, dict) and isinstance(item.get("note"), dict):
            notes.append(item["note"])
    for note in notes:
        for page in note.get("pages") or []:
            if not isinstance(page, dict):
                continue
            for image_id in page.get("images") or []:
                if _safe_image_id(image_id):
                    found.add(image_id)
    return found


def sweep_unused_images(data):
    if not os.path.isdir(IMAGE_DIR):
        return
    used = collect_image_ids(data)
    for name in os.listdir(IMAGE_DIR):
        stem, ext = os.path.splitext(name)
        if ext.lower() != ".png" or not _safe_image_id(stem) or stem in used:
            continue
        try:
            os.remove(os.path.join(IMAGE_DIR, name))
        except OSError:
            pass


def clip_text(text, limit=18):
    text = " ".join((text or "").split())
    if len(text) <= limit:
        return text
    return text[:limit] + "…"


class ToolTip:
    """按钮悬停时显示一行圆角说明。"""

    def __init__(self, widget, text):
        self.widget = widget
        self.text = text
        self.tip = None
        self._after = None
        widget.bind("<Enter>", self._schedule, add="+")
        widget.bind("<Leave>", self._hide, add="+")
        widget.bind("<Button-1>", self._hide, add="+")

    def _schedule(self, _event):
        self._hide(None)
        self._after = self.widget.after(380, self._show)

    def _show(self):
        self._after = None
        if self.tip is not None:
            return
        try:
            if not self.widget.winfo_exists():
                return
        except tk.TclError:
            return
        face = tkfont.Font(family="Microsoft YaHei UI", size=9)
        width = face.measure(self.text) + 28
        height = 32
        x = self.widget.winfo_rootx() + 8
        y = self.widget.winfo_rooty() + self.widget.winfo_height() + 6
        screen_w = self.widget.winfo_screenwidth()
        screen_h = self.widget.winfo_screenheight()
        if x + width > screen_w - 8:
            x = max(8, screen_w - width - 8)
        if y + height > screen_h - 8:
            y = self.widget.winfo_rooty() - height - 6
        tip = tk.Toplevel(self.widget)
        tip.withdraw()
        tip.overrideredirect(True)
        tip.attributes("-topmost", True)
        tip.configure(bg=CHROMA, highlightthickness=0, bd=0)
        tip.attributes("-transparentcolor", CHROMA)
        sheet = tk.Frame(tip, bg="#1C1C1E", highlightthickness=0, bd=0)
        sheet.pack(fill="both", expand=True)
        tk.Label(sheet, text=self.text, bg="#1C1C1E", fg=WHITE,
                 font=face).pack(padx=12, pady=6)
        mount_round_corners(tip, "#1C1C1E", 12)
        tip.geometry(f"{width}x{height}+{int(x)}+{int(y)}")
        _paint_popup_corners(tip)
        finish_round_window(tip)
        self.tip = tip

    def _hide(self, _event):
        if self._after is not None:
            try:
                self.widget.after_cancel(self._after)
            except tk.TclError:
                pass
            self._after = None
        if self.tip is not None:
            try:
                self.tip.destroy()
            except tk.TclError:
                pass
            self.tip = None


def text_color_for(hex_color):
    """根据背景色返回合适的文字颜色（黑或白）"""
    r, g, b = int(hex_color[1:3], 16), int(hex_color[3:5], 16), int(hex_color[5:7], 16)
    luminance = 0.299 * r + 0.587 * g + 0.114 * b
    return INK if luminance > 140 else "#F5F5F7"


def _parent_bg(widget):
    try:
        return widget.cget("bg")
    except tk.TclError:
        return PAPER


def paint_pill(canvas, x1, y1, x2, y2, fill, outline=None, tag=""):
    """用两端正圆加中间矩形画胶囊。描边和填充分开，避免边和底融在一起。"""
    h = max(2, y2 - y1)
    if x2 - x1 < h:
        x2 = x1 + h
    r = h / 2
    opts = {"fill": fill, "outline": outline or fill, "width": 1}
    if tag:
        opts["tags"] = tag
    canvas.create_oval(x1, y1, x1 + h, y2, **opts)
    canvas.create_oval(x2 - h, y1, x2, y2, **opts)
    canvas.create_rectangle(x1 + r, y1, x2 - r, y2, **opts)


def _rgb(value):
    text = str(value).lstrip("#")
    if len(text) == 3:
        text = "".join(ch * 2 for ch in text)
    return tuple(int(text[i:i + 2], 16) for i in (0, 2, 4))


def _rgba(value, alpha=255):
    return _rgb(value) + (alpha,)


def _mix(a, b, t):
    t = max(0.0, min(1.0, float(t)))
    ar, ag, ab = _rgb(a)
    br, bg, bb = _rgb(b)
    return (
        int(round(ar + (br - ar) * t)),
        int(round(ag + (bg - ag) * t)),
        int(round(ab + (bb - ab) * t)),
        255,
    )


def _show_raster(canvas, image):
    photo = ImageTk.PhotoImage(image)
    canvas._raster = photo
    canvas.delete("all")
    canvas.create_image(0, 0, image=photo, anchor="nw")


def _round_stroke(draw, start, end, fill, width):
    draw.line((start, end), fill=fill, width=width)
    radius = width / 2
    for point in (start, end):
        draw.ellipse(
            (point[0] - radius, point[1] - radius, point[0] + radius, point[1] + radius),
            fill=fill,
        )


def paint_disc_icon(canvas, kind, fill, glyph, bg, ring=None):
    size = int(float(canvas["width"]))
    canvas.configure(bg=bg)
    scale = 4
    canvas_px = size * scale
    image = Image.new("RGBA", (canvas_px, canvas_px), _rgba(bg))
    draw = ImageDraw.Draw(image)
    if fill:
        margin = int(1.2 * scale)
        draw.ellipse(
            (margin, margin, canvas_px - margin - 1, canvas_px - margin - 1),
            fill=_rgba(fill),
            outline=_rgba(ring or fill),
            width=scale,
        )
    center = canvas_px / 2
    stroke = max(2, int(1.7 * scale))
    ink = _rgba(glyph)
    if kind == "plus":
        arm = 5.2 * scale
        _round_stroke(draw, (center - arm, center), (center + arm, center), ink, stroke)
        _round_stroke(draw, (center, center - arm), (center, center + arm), ink, stroke)
    elif kind == "close":
        arm = 4.4 * scale
        _round_stroke(draw, (center - arm, center - arm), (center + arm, center + arm), ink, stroke)
        _round_stroke(draw, (center + arm, center - arm), (center - arm, center + arm), ink, stroke)
    else:
        radius = 1.35 * scale
        gap = 5.4 * scale
        for dx in (-gap, 0, gap):
            draw.ellipse(
                (center + dx - radius, center - radius, center + dx + radius, center + radius),
                fill=ink,
            )
    _show_raster(canvas, image.resize((size, size), Image.Resampling.LANCZOS))


def close_disc(parent, command, bg=PAPER):
    disc = tk.Canvas(parent, width=30, height=30, bg=bg, highlightthickness=0, bd=0, cursor="hand2")

    def paint(hover):
        if hover:
            paint_disc_icon(disc, "close", "#FF3B30", WHITE, bg)
        else:
            paint_disc_icon(disc, "close", WHITE, INK, bg, ring=LINE)

    def press(_event):
        command()
        return "break"

    paint(False)
    disc.bind("<Enter>", lambda _e: paint(True))
    disc.bind("<Leave>", lambda _e: paint(False))
    disc.bind("<Button-1>", press)
    return disc


def soften_window(widget):
    """Windows 11 上把普通窗口收成圆角。"""
    try:
        hwnd = widget.winfo_id()
        parent = _user32.GetParent(hwnd)
        target = parent or hwnd
        pref = ctypes.c_int(2)
        ctypes.windll.dwmapi.DwmSetWindowAttribute(target, 33, ctypes.byref(pref), 4)
    except Exception:
        pass


class Pill(tk.Canvas):
    """圆角胶囊按钮。主操作用系统蓝，其余用浅灰。"""

    def __init__(self, parent, text, command, kind="ghost", height=34):
        self._text = text
        self._command = command
        self._kind = kind
        self._height = int(height)
        self._hover = False
        self._state = "normal"
        self._font = tkfont.Font(family="Microsoft YaHei UI", size=10)
        super().__init__(
            parent, height=self._height, highlightthickness=0, bd=0,
            bg=_parent_bg(parent), cursor="hand2",
        )
        self._drawn_w = None
        self._fit()
        self._draw()
        self.bind("<Enter>", lambda _e: self._set_hover(True))
        self.bind("<Leave>", lambda _e: self._set_hover(False))
        self.bind("<Button-1>", self._press)
        self.bind("<Configure>", self._on_configure)

    def _fit(self):
        width = max(76, self._font.measure(self._text) + 40)
        tk.Canvas.configure(self, width=width, height=self._height)

    def _on_configure(self, event):
        if event.width > 1 and event.width != self._drawn_w:
            self._draw(event.width)

    def configure(self, cnf=None, **kw):
        if cnf:
            kw.update(cnf)
        text = kw.pop("text", None)
        state = kw.pop("state", None)
        if kw:
            tk.Canvas.configure(self, **kw)
        if text is not None:
            self._text = text
        if state is not None:
            self._state = state
        if text is not None or state is not None:
            self._fit()
            self._draw()
    config = configure

    def _set_hover(self, hover):
        self._hover = hover
        self._draw()

    def _press(self, _event):
        if self._state != "disabled":
            self._command()
        return "break"

    def _colors(self):
        if self._state == "disabled":
            return WASH, "#AEAEB2", WASH
        if self._kind == "primary":
            fill = "#0071E3" if self._hover else BLUE
            return fill, WHITE, fill
        if self._kind == "alert":
            fill = "#E0352B" if self._hover else "#FF3B30"
            return fill, WHITE, fill
        if self._kind == "danger":
            fill = "#FFE8E6" if self._hover else "#FFF5F4"
            return fill, "#FF3B30", "#FFC9C4"
        fill = HOVER if self._hover else WHITE
        return fill, INK, LINE

    def _draw(self, width=None):
        fill, fg, outline = self._colors()
        w = int(width or 0)
        if w < 8:
            w = max(int(self.winfo_width() or 0), int(float(self.cget("width"))))
        h = int(self.winfo_height() or 0)
        if h < 8:
            h = self._height
        if w < 8 or h < 8:
            return
        self._drawn_w = w
        tk.Canvas.configure(self, cursor="arrow" if self._state == "disabled" else "hand2")
        bg = self.cget("bg")
        scale = 3
        image = Image.new("RGBA", (w * scale, h * scale), _rgba(bg))
        draw = ImageDraw.Draw(image)
        stroke = scale if outline != fill else 0
        inset = stroke / 2 + scale * 0.4
        box = (inset, inset, w * scale - 1 - inset, h * scale - 1 - inset)
        radius = max(1, (box[3] - box[1]) / 2)
        if stroke:
            draw.rounded_rectangle(box, radius=radius, fill=_rgba(fill), outline=_rgba(outline), width=stroke)
        else:
            draw.rounded_rectangle(box, radius=radius, fill=_rgba(fill))
        _show_raster(self, image.resize((w, h), Image.Resampling.LANCZOS))
        self.create_text(w / 2, h / 2, text=self._text, fill=fg, font=self._font)


class Slider(tk.Canvas):
    """细轨道加圆形滑块。"""

    def __init__(self, parent, variable, from_, to, resolution=1, command=None, length=240, bg=None):
        self.var = variable
        self.from_ = from_
        self.to = to
        self.resolution = resolution
        self.command = command
        self._bg = bg or _parent_bg(parent)
        super().__init__(
            parent, width=length, height=28, bg=self._bg,
            highlightthickness=0, bd=0, cursor="hand2",
        )
        self.bind("<Button-1>", self._set_from_event)
        self.bind("<B1-Motion>", self._set_from_event)
        self.bind("<ButtonRelease-1>", lambda _e: "break")
        self.bind("<Configure>", lambda _e: self._draw())
        try:
            self.var.trace_add("write", lambda *_: self._draw())
        except AttributeError:
            self.var.trace("w", lambda *_: self._draw())
        self._draw()

    def _ratio(self):
        span = self.to - self.from_
        if span == 0:
            return 0
        return max(0, min(1, (float(self.var.get()) - self.from_) / span))

    def _draw(self):
        width = max(int(self.winfo_width() or 0), int(self.cget("width")))
        height = 28
        if width < 8:
            return
        scale = 3
        image = Image.new("RGBA", (width * scale, height * scale), _rgba(self._bg))
        draw = ImageDraw.Draw(image)
        cy = height * scale / 2
        pad = 10 * scale
        track = 3 * scale
        y1, y2 = cy - track / 2, cy + track / 2
        draw.rounded_rectangle((pad, y1, width * scale - pad, y2), radius=track / 2, fill=_rgba(WASH))
        x = pad + (width * scale - 2 * pad) * self._ratio()
        if x > pad + track:
            draw.rounded_rectangle((pad, y1, x, y2), radius=track / 2, fill=_rgba(BLUE))
        radius = 7 * scale
        shadow = Image.new("RGBA", image.size, (0, 0, 0, 0))
        ImageDraw.Draw(shadow).ellipse(
            (x - radius, cy - radius + scale, x + radius, cy + radius + scale),
            fill=(0, 0, 0, 36),
        )
        image = Image.alpha_composite(image, shadow.filter(ImageFilter.GaussianBlur(radius=1.6 * scale)))
        draw = ImageDraw.Draw(image)
        draw.ellipse((x - radius, cy - radius, x + radius, cy + radius), fill=_rgba(WHITE))
        _show_raster(self, image.resize((width, height), Image.Resampling.LANCZOS))

    def _set_from_event(self, event):
        w = max(int(self.winfo_width() or 0), int(self.cget("width")))
        pad = 10
        ratio = max(0, min(1, (event.x - pad) / max(1, w - 2 * pad)))
        value = self.from_ + ratio * (self.to - self.from_)
        if self.resolution:
            value = round(value / self.resolution) * self.resolution
        value = min(self.to, max(self.from_, value))
        if isinstance(self.var, tk.IntVar):
            self.var.set(int(round(value)))
        else:
            self.var.set(float(value))
        if self.command:
            self.command(value)
        return "break"


class Switch(tk.Canvas):
    """圆形拨钮。轨道和圆钮都按高分辨率画完再缩小，边缘才圆。"""

    def __init__(self, parent, variable, bg=None):
        self.var = variable
        self._bg = bg or _parent_bg(parent)
        self._pos = 1.0 if bool(self.var.get()) else 0.0
        self._anim = None
        self._drawn = None
        super().__init__(
            parent, width=46, height=28, bg=self._bg,
            highlightthickness=0, bd=0, cursor="hand2",
        )
        self.bind("<Button-1>", self._toggle)
        self.bind("<Configure>", self._on_configure)
        try:
            self.var.trace_add("write", lambda *_: self._animate())
        except AttributeError:
            self.var.trace("w", lambda *_: self._animate())
        self._draw()

    def _on_configure(self, event):
        if event.width > 1 and (event.width, event.height) != self._drawn:
            self._draw()

    def _animate(self):
        target = 1.0 if bool(self.var.get()) else 0.0
        try:
            visible = bool(self.winfo_viewable())
        except tk.TclError:
            return
        if not visible:
            # 面板还没显示时直接到位，避免打开时拨钮再滑一次。
            if self._anim is not None:
                try:
                    self.after_cancel(self._anim)
                except tk.TclError:
                    pass
                self._anim = None
            self._pos = target
            self._draw()
            return
        if self._anim is not None:
            try:
                self.after_cancel(self._anim)
            except tk.TclError:
                pass
            self._anim = None
        if abs(target - self._pos) < 0.01:
            self._pos = target
            self._draw()
            return

        def step():
            self._anim = None
            try:
                if not self.winfo_exists():
                    return
            except tk.TclError:
                return
            delta = target - self._pos
            if abs(delta) < 0.04:
                self._pos = target
                self._draw()
                return
            self._pos += delta * 0.55
            self._draw()
            self._anim = self.after(16, step)

        step()

    def _draw(self):
        width = int(self.winfo_width() or 0)
        height = int(self.winfo_height() or 0)
        if width < 8:
            width = int(float(self.cget("width")))
        if height < 8:
            height = int(float(self.cget("height")))
        if width < 8 or height < 8:
            return
        scale = 4
        image = Image.new("RGBA", (width * scale, height * scale), _rgba(self._bg))
        draw = ImageDraw.Draw(image)
        track_h = max(8, int(round(height * 0.78))) * scale
        track_w = max(track_h, (width - 2) * scale)
        left = (width * scale - track_w) / 2
        top = (height * scale - track_h) / 2
        draw.rounded_rectangle(
            (left, top, left + track_w, top + track_h),
            radius=track_h / 2,
            fill=_mix("#E4E4E9", BLUE, self._pos),
        )
        inset = 2 * scale
        knob = track_h - inset * 2
        travel = max(0, track_w - inset * 2 - knob)
        kx = left + inset + travel * self._pos
        ky = top + inset
        shadow = Image.new("RGBA", image.size, (0, 0, 0, 0))
        ImageDraw.Draw(shadow).ellipse(
            (kx, ky + scale, kx + knob, ky + knob + 1.5 * scale),
            fill=(0, 0, 0, 42),
        )
        image = Image.alpha_composite(image, shadow.filter(ImageFilter.GaussianBlur(radius=1.15 * scale)))
        draw = ImageDraw.Draw(image)
        draw.ellipse((kx, ky, kx + knob, ky + knob), fill=_rgba(WHITE))
        self._drawn = (width, height)
        _show_raster(self, image.resize((width, height), Image.Resampling.LANCZOS))

    def _toggle(self, _event):
        self.var.set(not bool(self.var.get()))
        return "break"


def _screen_pixel(x, y):
    """读屏幕上已经合成好的一个点，用来给圆角找背后的颜色。"""
    user32 = ctypes.windll.user32
    gdi32 = ctypes.windll.gdi32
    hdc = user32.GetDC(0)
    if not hdc:
        return None
    try:
        color = int(gdi32.GetPixel(hdc, int(x), int(y)))
    except (OSError, ValueError):
        return None
    finally:
        user32.ReleaseDC(0, hdc)
    if color < 0 or color == 0xFFFFFFFF:
        return None
    return (color & 255, (color >> 8) & 255, (color >> 16) & 255)


def _corner_backdrop(canvas, kind):
    """圆角最外侧是透明的，从那里读到的就是窗口后面的颜色。"""
    fallback = (252, 252, 252)
    try:
        x = int(canvas.winfo_rootx())
        y = int(canvas.winfo_rooty())
        width = max(1, int(canvas.winfo_width()))
        height = max(1, int(canvas.winfo_height()))
    except tk.TclError:
        return fallback
    if kind == "tl":
        points = ((x, y), (x + 1, y), (x, y + 1))
    elif kind == "tr":
        points = ((x + width - 1, y), (x + width - 2, y), (x + width - 1, y + 1))
    elif kind == "bl":
        points = ((x, y + height - 1), (x + 1, y + height - 1), (x, y + height - 2))
    else:
        points = (
            (x + width - 1, y + height - 1),
            (x + width - 2, y + height - 1),
            (x + width - 1, y + height - 2),
        )
    chroma = _rgb(CHROMA)
    found = []
    for px, py in points:
        color = _screen_pixel(px, py)
        if color is None or color == chroma:
            continue
        found.append(color)
    if not found:
        return fallback
    count = len(found)
    return (
        sum(color[0] for color in found) // count,
        sum(color[1] for color in found) // count,
        sum(color[2] for color in found) // count,
    )


def _mix_coverage(fill, backdrop, amount):
    """按覆盖率把纸色融进背景色，过渡比单层深边更顺。"""
    blend = amount / 255
    mixed = []
    for src, dst in zip(fill, backdrop):
        src_lin = (src / 255) ** 2.2
        dst_lin = (dst / 255) ** 2.2
        value = src_lin * blend + dst_lin * (1 - blend)
        mixed.append(max(0, min(255, int(round((value ** (1 / 2.2)) * 255)))))
    color = tuple(mixed)
    if color == _rgb(CHROMA):
        return fill
    return color


def _round_corner_image(size, fill, kind, backdrop):
    """圆角遮罩。圆外必须是精确的抠图色，系统才会把那一块变成透明。"""
    scale = 12
    span = size * scale * 2
    mask = Image.new("L", (span, span), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, span, span), fill=255)
    half = span // 2
    crops = {
        "tl": (0, 0, half, half),
        "tr": (half, 0, span, half),
        "bl": (0, half, half, span),
        "br": (half, half, span, span),
    }
    coverage = mask.crop(crops[kind]).resize((size, size), Image.Resampling.BOX)
    fill_rgb = _rgb(fill)
    chroma = _rgb(CHROMA)
    image = Image.new("RGB", (size, size), chroma)
    src = coverage.load()
    dst = image.load()
    for y in range(size):
        for x in range(size):
            amount = src[x, y]
            if amount >= 242:
                dst[x, y] = fill_rgb
            elif amount > 20:
                # 圆角采样如果落到纯黑，浅色面板会被融出一圈黑边。
                if sum(backdrop) < 48 and sum(fill_rgb) > 400:
                    dst[x, y] = fill_rgb
                else:
                    dst[x, y] = _mix_coverage(fill_rgb, backdrop, amount)
    return image


def _round_corner_photo(size, fill, kind, backdrop):
    return ImageTk.PhotoImage(_round_corner_image(size, fill, kind, backdrop))


def _paint_round_corner(canvas, kind, fill, backdrop=None):
    size = int(float(canvas["width"]))
    canvas._corner_kind = kind
    canvas._corner_fill = fill
    if backdrop is None:
        backdrop = _corner_backdrop(canvas, kind)
    canvas._raster = _round_corner_photo(size, fill, kind, backdrop)
    canvas.delete("all")
    canvas.configure(bg=CHROMA)
    canvas.create_image(0, 0, image=canvas._raster, anchor="nw")
    try:
        canvas.tk.call("raise", canvas._w)
    except tk.TclError:
        pass


def _repaint_top_corners(top):
    try:
        children = top.winfo_children()
    except tk.TclError:
        return
    for child in children:
        kind = getattr(child, "_corner_kind", None)
        fill = getattr(child, "_corner_fill", None)
        if kind and fill:
            _paint_round_corner(child, kind, fill)


def mount_round_corners(top, color, radius=None):
    corners = {}
    r = CORNER if radius is None else int(radius)
    for name in ("tl", "tr", "bl", "br"):
        canvas = tk.Canvas(top, width=r, height=r, bg=CHROMA, highlightthickness=0, bd=0)
        canvas._is_corner = True
        corners[name] = canvas

        def forward(event, cv=canvas):
            # 圆角画布盖在内容上面。点到圆角里的按钮时，把这一下交给下面的控件。
            try:
                cv.tk.call("lower", cv._w)
                target = cv.winfo_containing(event.x_root, event.y_root)
                cv.tk.call("raise", cv._w)
            except tk.TclError:
                return "break"
            if target is None or target == cv or getattr(target, "_is_corner", False):
                return "break"
            try:
                target.event_generate(
                    "<Button-1>",
                    x=event.x_root - target.winfo_rootx(),
                    y=event.y_root - target.winfo_rooty(),
                )
            except tk.TclError:
                pass
            return "break"

        canvas.bind("<Button-1>", forward)
    corners["tl"].place(x=0, y=0, width=r, height=r)
    corners["tr"].place(relx=1.0, x=-r, y=0, width=r, height=r)
    corners["bl"].place(x=0, rely=1.0, y=-r, width=r, height=r)
    corners["br"].place(relx=1.0, x=-r, rely=1.0, y=-r, width=r, height=r)

    def paint():
        for name, canvas in corners.items():
            _paint_round_corner(canvas, name, color)

    paint()
    return paint


def finish_round_window(top):
    """去掉系统边框。内容先在完全透明时画完再显示，避免先闪一块近黑的底。"""
    try:
        top.attributes("-alpha", 0)
        top.withdraw()
    except tk.TclError:
        return
    top.overrideredirect(True)
    try:
        hwnd = _user32.GetParent(top.winfo_id()) or top.winfo_id()
        style = _get_window_long(hwnd, -16)
        style &= ~(0x00C00000 | 0x00040000 | 0x00800000 | 0x00400000)
        _set_window_long(hwnd, -16, style)
        top.attributes("-transparentcolor", CHROMA)
        top.attributes("-alpha", 0)
        # 不带动窗口、不改层级、不抢焦点、先不重画，只刷新边框。
        _user32.SetWindowPos(hwnd, 0, 0, 0, 0, 0, 0x0002 | 0x0001 | 0x0004 | 0x0010 | 0x0008 | 0x0020)
    except Exception:
        pass
    try:
        top.attributes("-transparentcolor", CHROMA)
        top.attributes("-alpha", 0)
        top.deiconify()
        top.update()
        top.attributes("-transparentcolor", CHROMA)
        top.attributes("-alpha", 1)
        hwnd = _user32.GetParent(top.winfo_id()) or top.winfo_id()
        _user32.ShowWindow(hwnd, 5)
    except Exception:
        try:
            top.attributes("-alpha", 1)
            top.deiconify()
        except tk.TclError:
            pass


def ui_button(parent, text, command, kind="ghost", height=34):
    return Pill(parent, text, command, kind, height)


def draw_round_rect(canvas, x1, y1, x2, y2, radius, fill, tag=""):
    r = min(float(radius), max(0, (x2 - x1) / 2), max(0, (y2 - y1) / 2))
    opts = {"fill": fill, "outline": fill}
    if tag:
        opts["tags"] = tag
    canvas.create_rectangle(x1 + r, y1, x2 - r, y2, **opts)
    canvas.create_rectangle(x1, y1 + r, x2, y2 - r, **opts)
    canvas.create_oval(x1, y1, x1 + 2 * r, y1 + 2 * r, **opts)
    canvas.create_oval(x2 - 2 * r, y1, x2, y1 + 2 * r, **opts)
    canvas.create_oval(x1, y2 - 2 * r, x1 + 2 * r, y2, **opts)
    canvas.create_oval(x2 - 2 * r, y2 - 2 * r, x2, y2, **opts)


def paint_color_dot(canvas, color, selected, size=None):
    if size is None:
        size = int(float(canvas["width"]))
    bg = canvas.cget("bg")
    scale = 4
    canvas_px = size * scale
    image = Image.new("RGBA", (canvas_px, canvas_px), _rgba(bg))
    draw = ImageDraw.Draw(image)
    if selected:
        margin = int(1.5 * scale)
        draw.ellipse(
            (margin, margin, canvas_px - margin - 1, canvas_px - margin - 1),
            outline=_rgba(BLUE),
            width=2 * scale,
        )
    inset = int(6.5 * scale)
    disc = (inset, inset, canvas_px - inset - 1, canvas_px - inset - 1)
    outline = LINE if str(color).upper() == "#FFFFFF" else color
    draw.ellipse(disc, fill=_rgba(color), outline=_rgba(outline), width=scale)
    if selected:
        center = canvas_px / 2
        mark = _rgba(WHITE if text_color_for(color) != INK else INK)
        stroke = int(1.7 * scale)
        points = (
            (center - 4.0 * scale, center + 0.2 * scale),
            (center - 1.0 * scale, center + 3.1 * scale),
            (center + 4.5 * scale, center - 3.0 * scale),
        )
        _round_stroke(draw, points[0], points[1], mark, stroke)
        _round_stroke(draw, points[1], points[2], mark, stroke)
    _show_raster(canvas, image.resize((size, size), Image.Resampling.LANCZOS))


def paint_ink_dot(canvas, color, selected, size=22):
    """文字颜色点。空颜色画成带斜线的圆，表示恢复成便签原来的字色。"""
    bg = canvas.cget("bg")
    scale = 4
    canvas_px = size * scale
    image = Image.new("RGBA", (canvas_px, canvas_px), _rgba(bg))
    draw = ImageDraw.Draw(image)
    if selected:
        margin = int(1.2 * scale)
        draw.ellipse(
            (margin, margin, canvas_px - margin - 1, canvas_px - margin - 1),
            outline=_rgba(BLUE),
            width=2 * scale,
        )
    if not color:
        inset = int(5.2 * scale)
        draw.ellipse(
            (inset, inset, canvas_px - inset - 1, canvas_px - inset - 1),
            outline=_rgba(LINE),
            width=max(2, int(1.4 * scale)),
        )
        _round_stroke(
            draw,
            (7.2 * scale, 7.2 * scale),
            (canvas_px - 7.2 * scale, canvas_px - 7.2 * scale),
            _rgba("#C7C7CC"),
            max(2, int(1.5 * scale)),
        )
    else:
        inset = int((5.4 if selected else 3.2) * scale)
        disc = (inset, inset, canvas_px - inset - 1, canvas_px - inset - 1)
        outline = LINE if str(color).upper() == "#FFFFFF" else color
        draw.ellipse(disc, fill=_rgba(color), outline=_rgba(outline), width=scale)
    _show_raster(canvas, image.resize((size, size), Image.Resampling.LANCZOS))


def _smooth_pill(width, height, fill, backdrop, radius):
    """整条胶囊一次画完，圆头不再另贴四块遮罩。"""
    scale = 4
    mask = Image.new("L", (width * scale, height * scale), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, width * scale - 1, height * scale - 1),
        radius=radius * scale,
        fill=255,
    )
    coverage = mask.resize((width, height), Image.Resampling.BOX)
    fill_rgb = _rgb(fill)
    chroma = _rgb(CHROMA)
    image = Image.new("RGB", (width, height), chroma)
    src = coverage.load()
    dst = image.load()
    for y in range(height):
        for x in range(width):
            amount = src[x, y]
            if amount >= 242:
                dst[x, y] = fill_rgb
            elif amount > 48:
                color = _mix_coverage(fill_rgb, backdrop, amount)
                # 浅色胶囊的边不能被融成深色，否则会剩一条黑线。
                if sum(color) + 90 < sum(fill_rgb):
                    color = fill_rgb
                dst[x, y] = color
    return image


def paint_style_mark(canvas, kind, active):
    """选区工具上的加粗和删除线。"""
    size = int(float(canvas["width"]))
    scale = 4
    image = Image.new("RGBA", (size * scale, size * scale), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    if active:
        pad = 2 * scale
        draw.rounded_rectangle(
            (pad, pad, size * scale - pad - 1, size * scale - pad - 1),
            radius=7 * scale,
            fill=(232, 241, 255, 255),
        )
    _show_raster(canvas, image.resize((size, size), Image.Resampling.LANCZOS))
    ink = BLUE if active else "#1D1D1F"
    canvas.create_text(
        size / 2, size / 2,
        text="B" if kind == "bold" else "S",
        font=("Times New Roman", 13, "bold") if kind == "bold" else ("Times New Roman", 13),
        fill=ink,
    )
    if kind == "strike":
        canvas.create_line(7, size / 2, size - 7, size / 2, fill=ink, width=1)


def make_card(parent):
    """白底圆角分组，用在设置这类灰底页面上。"""
    outer = tk.Frame(parent, bg=PAPER)
    canvas = tk.Canvas(outer, bg=PAPER, highlightthickness=0, bd=0, height=20)
    canvas.pack(fill="x")
    inner = tk.Frame(canvas, bg=WHITE)

    def refresh(_event=None):
        w = outer.winfo_width()
        if w < 40:
            return
        inner.update_idletasks()
        content_h = max(inner.winfo_reqheight(), 1)
        radius = 18
        height = content_h + radius * 2
        canvas.configure(height=height)
        canvas.delete("card")
        draw_round_rect(canvas, 0, 1, w, height - 1, radius, WHITE, tag="card")
        inner.place(x=radius, y=radius, width=max(1, w - radius * 2), height=content_h)
        canvas.tk.call("raise", inner._w)

    outer.bind("<Configure>", refresh)
    outer._refresh_card = refresh
    return outer, inner


def inset_card(parent, radius=12, fill=WHITE, bg=PAPER):
    """灰底上的白色圆角分组。内容缩在圆弧里面，圆角用平滑图，不会切出直角。"""
    outer = tk.Frame(parent, bg=bg, highlightthickness=0, bd=0)
    canvas = tk.Canvas(outer, bg=bg, highlightthickness=0, bd=0, height=radius * 2 + 4, width=20)
    canvas.pack(fill="x")
    inner = tk.Frame(canvas, bg=fill, highlightthickness=0, bd=0)
    state = {"size": None}

    def refresh(width=None, _event=None):
        w = int(width or 0)
        if w < 40:
            w = int(outer.winfo_width() or 0)
        if w < 40:
            return
        inner.update_idletasks()
        content_h = max(int(inner.winfo_reqheight()), 1)
        height = content_h + radius * 2
        size = (w, height)
        if state["size"] != size or getattr(canvas, "_raster", None) is None:
            state["size"] = size
            canvas.configure(height=height)
            scale = 3
            image = Image.new("RGBA", (w * scale, height * scale), _rgba(bg))
            draw = ImageDraw.Draw(image)
            pad = scale * 0.55
            draw.rounded_rectangle(
                (pad, pad, w * scale - 1 - pad, height * scale - 1 - pad),
                radius=radius * scale,
                fill=_rgba(fill),
            )
            _show_raster(canvas, image.resize((w, height), Image.Resampling.LANCZOS))
        inner.place(x=radius, y=radius, width=max(1, w - radius * 2), height=content_h)
        try:
            canvas.tk.call("raise", inner._w)
        except tk.TclError:
            pass

    def on_configure(event):
        if event.widget is outer and event.width > 40:
            refresh(event.width)

    outer.bind("<Configure>", on_configure)
    outer._refresh_card = refresh
    return outer, inner


def bind_drag(top, *widgets):
    state = {"v": None}

    def start(event):
        state["v"] = (event.x_root - top.winfo_x(), event.y_root - top.winfo_y())

    def move(event):
        if not state["v"]:
            return
        top.geometry(f"+{event.x_root - state['v'][0]}+{event.y_root - state['v'][1]}")

    for widget in widgets:
        widget.bind("<Button-1>", start)
        widget.bind("<B1-Motion>", move)


def _install_popup_filter(master):
    global _POPUP_FILTER
    if _POPUP_FILTER:
        return
    _POPUP_FILTER = True

    def handler(event):
        global _POPUP_SKIP
        if _MODAL_DEPTH or _POPUP is None:
            return
        if _POPUP_SKIP and event.widget == _POPUP_OWNER:
            _POPUP_SKIP = False
            return
        _POPUP_SKIP = False
        try:
            if event.widget.winfo_toplevel() == _POPUP:
                return
        except tk.TclError:
            return
        close_popup()

    master.bind_all("<Button-1>", handler, add="+")


def close_popup():
    global _POPUP, _POPUP_OWNER, _POPUP_SKIP
    pop = _POPUP
    _POPUP = None
    _POPUP_OWNER = None
    _POPUP_SKIP = False
    if pop is None:
        return
    if getattr(pop, "_hide_instead", False):
        try:
            pop.withdraw()
        except tk.TclError:
            pass
        return
    try:
        pop.destroy()
    except tk.TclError:
        pass


def _show_top(top):
    try:
        hwnd = _user32.GetParent(top.winfo_id()) or top.winfo_id()
        _user32.ShowWindow(hwnd, 5)
    except Exception:
        try:
            top.deiconify()
        except tk.TclError:
            pass


_GEOM_RE = re.compile(r"^(\d+)x(\d+)\+(-?\d+)\+(-?\d+)$")


def _window_rect(top):
    match = _GEOM_RE.match(str(top.winfo_geometry()))
    if not match:
        return None
    width, height, x, y = (int(part) for part in match.groups())
    return x, y, width, height


def _popup_backdrops(rect):
    """一次截下窗口将要盖住的区域。逐点读屏幕在这台机器上要几百毫秒。"""
    fallback = (252, 252, 252)
    if not rect:
        return {}
    x, y, width, height = rect
    points = {
        "tl": (0, 0),
        "tr": (max(0, width - 1), 0),
        "bl": (0, max(0, height - 1)),
        "br": (max(0, width - 1), max(0, height - 1)),
    }
    try:
        shot = ImageGrab.grab(bbox=(int(x), int(y), int(x + max(width, 1)), int(y + max(height, 1))))
    except Exception:
        return {kind: fallback for kind in points}
    colors = {}
    for kind, (px, py) in points.items():
        pixel = shot.getpixel((min(px, shot.size[0] - 1), min(py, shot.size[1] - 1)))
        color = tuple(pixel[:3])
        if color == _rgb(CHROMA) or sum(color) < 12:
            color = fallback
        colors[kind] = color
    return colors


def _paint_popup_corners(top):
    rect = _window_rect(top)
    backdrops = _popup_backdrops(rect)
    try:
        children = top.winfo_children()
    except tk.TclError:
        return
    for child in children:
        kind = getattr(child, "_corner_kind", None)
        fill = getattr(child, "_corner_fill", None)
        if not kind or not fill:
            continue
        _paint_round_corner(child, kind, fill, backdrops.get(kind))


def fit_sheet(top, sheet, x, y, width, minimum=0):
    """在屏幕外量好高度。显示时界面已经画完，不会先冒出一块黑底。"""
    try:
        top.attributes("-alpha", 0)
        top.withdraw()
    except tk.TclError:
        return
    top.geometry(f"{int(width)}x{int(max(minimum, 48))}+-24000+-24000")
    top.update_idletasks()
    height = max(minimum, sheet.winfo_reqheight(), 40)
    x, y, width, height = clamp_to_work_area(x, y, width, height)
    top.geometry(f"{int(width)}x{int(height)}+{int(x)}+{int(y)}")
    top.update_idletasks()
    fitted = max(minimum, sheet.winfo_reqheight(), 40)
    if abs(fitted - height) > 2:
        x, y, width, height = clamp_to_work_area(x, y, width, fitted)
        top.geometry(f"{int(width)}x{int(height)}+{int(x)}+{int(y)}")
        top.update_idletasks()
    _paint_popup_corners(top)
    finish_round_window(top)
    try:
        top.lift()
    except tk.TclError:
        pass


def present_round(top, x, y, w, h):
    x, y, w, h = clamp_to_work_area(x, y, w, h)
    try:
        top.attributes("-alpha", 0)
        top.withdraw()
    except tk.TclError:
        return
    top.geometry(f"{int(w)}x{int(h)}+{int(x)}+{int(y)}")
    top.update_idletasks()
    _paint_popup_corners(top)
    finish_round_window(top)
    try:
        top.lift()
    except tk.TclError:
        pass


def open_round_top(master):
    top = tk.Toplevel(master)
    top.withdraw()
    top.overrideredirect(True)
    top.attributes("-topmost", True)
    top.configure(bg=CHROMA, highlightthickness=0, bd=0)
    top.attributes("-transparentcolor", CHROMA)
    return top


def adopt_popup(top, owner=None, swallow_click=False):
    global _POPUP, _POPUP_OWNER, _POPUP_SKIP
    if _POPUP is not None and _POPUP is not top:
        close_popup()
    _POPUP = top
    _POPUP_OWNER = owner
    _POPUP_SKIP = bool(swallow_click)
    _install_popup_filter(top)
    top.bind("<Escape>", lambda _e: close_popup())


def popup_menu(master, x, y, rows, width=216):
    """圆角菜单。rows 里 None 是分隔线，否则是 (文字, 命令, 是否危险)。"""
    close_popup()
    top = open_round_top(master)
    sheet = tk.Frame(top, bg=PAPER, highlightthickness=0, bd=0)
    sheet.pack(fill="both", expand=True)
    tk.Frame(sheet, bg=PAPER, height=8).pack(fill="x")
    for row in rows:
        if row is None:
            tk.Frame(sheet, bg=LINE, height=1).pack(fill="x", padx=14, pady=5)
            continue
        label, command, danger = row
        line = tk.Frame(sheet, bg=PAPER, height=36, cursor="hand2")
        line.pack(fill="x", padx=8)
        line.pack_propagate(False)
        text = tk.Label(
            line, text=label, bg=PAPER, fg="#FF3B30" if danger else INK,
            font=("Microsoft YaHei UI", 11), anchor="w", cursor="hand2",
        )
        text.pack(fill="both", expand=True, padx=10)

        def paint(bg, holder=(line, text)):
            for widget in holder:
                widget.configure(bg=bg)

        def fire(_event=None, cmd=command):
            close_popup()
            master.after(10, cmd)
            return "break"

        for widget in (line, text):
            widget.bind("<Enter>", lambda _e, p=paint: p(HOVER))
            widget.bind("<Leave>", lambda _e, p=paint: p(PAPER))
            widget.bind("<Button-1>", fire)
    tk.Frame(sheet, bg=PAPER, height=8).pack(fill="x")
    mount_round_corners(top, PAPER, 16)
    fit_sheet(top, sheet, x, y, width, minimum=44)
    adopt_popup(top, swallow_click=False)
    top.focus_force()
    return top


def ask_confirm(master, title, message, ok_text="确定", danger=False):
    """圆角确认框，用来代替系统的方框对话框。"""
    global _MODAL_DEPTH
    holder = {"ok": False}
    top = open_round_top(master)
    sheet = tk.Frame(top, bg=PAPER, highlightthickness=0, bd=0)
    sheet.pack(fill="both", expand=True)
    heading = tk.Label(sheet, text=title, bg=PAPER, fg=INK,
                       font=("Microsoft YaHei UI", 16, "bold"), cursor="fleur")
    heading.pack(anchor="w", padx=24, pady=(20, 6))
    msg = tk.Label(sheet, text=message, bg=PAPER, fg=MUTED, justify="left", anchor="w",
                   font=("Microsoft YaHei UI", 11), wraplength=292)
    msg.pack(anchor="w", padx=24)
    buttons = tk.Frame(sheet, bg=PAPER)
    buttons.pack(fill="x", padx=20, pady=(18, 20))

    def yes():
        holder["ok"] = True
        top.destroy()

    ui_button(buttons, "取消", top.destroy, "ghost").pack(side="left", expand=True, fill="x", padx=(0, 6))
    ui_button(buttons, ok_text, yes, "alert" if danger else "primary").pack(side="left", expand=True, fill="x", padx=(6, 0))
    bind_drag(top, heading)
    mount_round_corners(top, PAPER, 18)
    width = 340
    top.update_idletasks()
    try:
        if master.winfo_viewable():
            x = master.winfo_rootx() + max(0, (master.winfo_width() - width) // 2)
            y = master.winfo_rooty() + max(24, (master.winfo_height() - 180) // 2)
        else:
            raise tk.TclError
    except tk.TclError:
        x = (top.winfo_screenwidth() - width) // 2
        y = (top.winfo_screenheight() - 180) // 2
    fit_sheet(top, sheet, x, y, width, minimum=160)
    top.protocol("WM_DELETE_WINDOW", top.destroy)
    _MODAL_DEPTH += 1
    try:
        top.grab_set()
        top.focus_force()
        top.wait_window()
    finally:
        _MODAL_DEPTH -= 1
    return holder["ok"]


def ensure_dir():
    os.makedirs(APP_DIR, exist_ok=True)


def acquire_single_instance():
    """已经在运行时，只通知它把便签显示出来，不再开第二个进程写同一份记录。"""
    global _SINGLETON_HANDLE
    handle = _kernel32.CreateMutexW(None, False, "Local\\DesktopStickyNotesSingleton")
    if handle and ctypes.get_last_error() == _ERROR_ALREADY_EXISTS:
        ensure_dir()
        try:
            with open(SHOW_FLAG, "w", encoding="utf-8") as f:
                f.write("1")
        except OSError:
            pass
        return False
    _SINGLETON_HANDLE = handle
    return True


def set_auto_start(enable):
    """设置/取消开机自启"""
    try:
        key = winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE)
        if enable:
            if getattr(sys, "frozen", False):
                exe = f'"{sys.executable}"'
            else:
                exe = f'"{sys.executable}" "{os.path.abspath(sys.argv[0])}"'
            winreg.SetValueEx(key, APP_NAME, 0, winreg.REG_SZ, exe)
        else:
            try:
                winreg.DeleteValue(key, APP_NAME)
            except FileNotFoundError:
                pass
        winreg.CloseKey(key)
        return True
    except Exception as e:
        print(f"set_auto_start error: {e}")
        return False


def get_auto_start():
    """查询是否已设置开机自启"""
    try:
        key = winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_READ)
        winreg.QueryValueEx(key, APP_NAME)
        winreg.CloseKey(key)
        return True
    except FileNotFoundError:
        return False
    except Exception:
        return False


def _monitor_work_area(x, y):
    """返回点所在显示器的工作区 (left, top, right, bottom)，已排除任务栏。"""
    try:
        monitor = _user32.MonitorFromPoint(_POINT(int(x), int(y)), 2)
        if not monitor:
            return None
        info = _MONITORINFO()
        info.cbSize = ctypes.sizeof(_MONITORINFO)
        if not _user32.GetMonitorInfoW(monitor, ctypes.byref(info)):
            return None
        rect = info.rcWork
        if rect.right <= rect.left or rect.bottom <= rect.top:
            return None
        return rect.left, rect.top, rect.right, rect.bottom
    except Exception:
        return None


def clamp_to_work_area(x, y, w, h, anchor_x=None, anchor_y=None):
    """把窗口限制在光标所在显示器的工作区内，贴边即停，避免滑出后再弹回。"""
    ax = x + w / 2 if anchor_x is None else anchor_x
    ay = y + h / 2 if anchor_y is None else anchor_y
    area = _monitor_work_area(ax, ay)
    w = max(160, int(w))
    h = max(80, int(h))
    x = int(x)
    y = int(y)
    if area is None:
        return x, y, w, h
    left, top, right, bottom = area
    w = min(w, max(160, right - left))
    h = min(h, max(80, bottom - top))
    x = max(left, min(x, right - w))
    y = max(top, min(y, bottom - h))
    return x, y, w, h


def _is_outer_edge(area, edge):
    """这条边外面没有另一块屏幕时，才算屏幕最边缘。"""
    left, top, right, bottom = area
    if edge == "left":
        probe = (left - 40, (top + bottom) // 2)
    elif edge == "right":
        probe = (right + 40, (top + bottom) // 2)
    elif edge == "top":
        probe = ((left + right) // 2, top - 40)
    else:
        probe = ((left + right) // 2, bottom + 40)
    other = _monitor_work_area(*probe)
    return other is None or other == area


def make_tray_icon_image():
    """生成系统托盘图标"""
    img = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([10, 10, 54, 54], radius=12, fill="#FFF6A8")
    d.line([20, 28, 44, 28], fill="#C4B15A", width=2)
    d.line([20, 36, 44, 36], fill="#C4B15A", width=2)
    d.line([20, 44, 34, 44], fill="#C4B15A", width=2)
    return img


# ==================== 便签窗口 ====================

class NoteWindow:
    """单个便签窗口"""

    def __init__(self, app, data=None):
        self.app = app
        data = data or {}
        self.id = data.get("id", str(uuid.uuid4()))

        self.color = data.get("color", app.settings["default_color"])
        self.alpha = data.get("alpha", app.settings["default_alpha"])
        self.pinned = data.get("pinned", False)
        self.checklist_mode = data.get("checklist_mode", False)
        self.locked = data.get("locked", False)

        self._drag_x = 0
        self._drag_y = 0
        self._resize_data = None
        self._resize_dir = None
        self._alpha_bar = None
        self._place_token = 0
        self._placed = None
        self.dock_edge = data.get("dock_edge") or None
        self._dock_pos = data.get("dock_pos", None)
        self._dock_area = None
        self._dock_open = False
        self._dock_suppress_until_leave = False
        self._dock_anim = None
        self._dragging = False
        self._leave_ticks = 0
        self._dock_seen = True
        self._dock_wait_leave = False
        self._snapshot = None
        self.hidden = bool(data.get("hidden"))
        self.reminders = [r for r in (data.get("reminders") or []) if r.get("text") and r.get("at")]
        self.pages, self.active_page = normalize_pages(data)
        self._tab_chips = {}
        self._add_locked = False
        self._image_sources = {}
        self._image_photos = {}
        self._embed_owner = {}
        self._image_resize_job = None
        self._shown_image_width = 0
        self._md_links = []
        self._md_job = None

        self.top = tk.Toplevel(app.root)
        self.top.withdraw()

        w = data.get("width", 300)
        h = int(data.get("height", 260))
        # 第一次加上页签栏时把窗口垫高，原来的文字区域保持原样。
        self._migrate_pages = not (isinstance(data.get("pages"), list) and data.get("pages"))
        if self._migrate_pages:
            h += PAGE_BAR + 2
        x = data.get("x", 100 + len(app.notes) * 30)
        y = data.get("y", 80 + len(app.notes) * 30)

        self.top.geometry(f"{w}x{h}+{x}+{y}")
        self.top.overrideredirect(True)
        self.top.attributes("-alpha", self.alpha)
        self.top.attributes("-topmost", self.pinned)
        self.top.configure(bg=CHROMA, highlightthickness=0, bd=0)
        self.top.attributes("-transparentcolor", CHROMA)

        active = self._page(self.active_page) or self.pages[0]
        self._build_ui(active.get("text") or "")
        self._restore_font_colors(active.get("font_colors"))
        self._restore_font_styles(active.get("font_styles"))
        self._materialize_images(active.get("images"))
        if self.checklist_mode:
            self._apply_checked_tags()
        self._apply_markdown()
        self._sync_placeholder()
        self._bind_events()

        if not self.hidden:
            self.top.deiconify()
        self.top.update_idletasks()
        # Windows 上要在窗口显示后再调用一次，才会去掉标题栏占位，否则松手时会按边框厚度回弹。
        # 这次调用会把窗口重新藏起来，尤其是开了透明色之后，所以最后要再显示一次。
        self.top.overrideredirect(True)
        self.top.protocol("WM_DELETE_WINDOW", self.dismiss)
        self._strip_native_frame()
        # 先认出“已经缩在屏幕外”的便签，再决定要不要把它拉回屏幕。
        # 否则贴边信息一旦丢掉，黄边会一直卡在外面，鼠标移上去也不弹出。
        self._adopt_offscreen_dock()
        self._ensure_visible()
        self._restore_dock()
        if self.hidden:
            self.top.withdraw()
        else:
            self.top.deiconify()
            self.top.attributes("-topmost", self.pinned)
            self._show_native()
            if self.checklist_mode:
                self.top.after(50, self._apply_checked_tags)
            self.top.after(160, self._paint_corners)
            self.top.after(280, self._ensure_more_panel)
        if self._migrate_pages:
            self.app.schedule_save()

    @property
    def _bar_color(self):
        return self.color

    @property
    def _text_color(self):
        return text_color_for(self.color)

    @property
    def _muted_color(self):
        return "#8E8E93" if self._text_color == INK else "#98989D"

    def _build_ui(self, text):
        inner = tk.Frame(self.top, bg=self.color, highlightthickness=0, bd=0)
        inner.pack(fill="both", expand=True)
        self.inner = inner

        # 8 方向边缘调整手柄
        self._create_edge_handles()

        # 顶部拖动区。颜色和纸面相同，图标平时几乎看不见，悬停才出现圆点。
        bar = tk.Frame(inner, bg=self.color, height=48)
        bar.pack(fill="x", side="top")
        bar.pack_propagate(False)
        self.bar = bar

        self.btn_new = self._icon_button(bar, "plus", self.app.new_note)
        self.btn_new.pack(side="left", padx=(BAR_EDGE, 0), pady=10)
        ToolTip(self.btn_new, "新建便签")

        self.handle = tk.Label(bar, text="", bg=self.color, fg=self._muted_color,
                                font=("Microsoft YaHei UI", 9),
                                cursor="circle" if self.locked else "fleur")
        self.handle.pack(side="left", fill="x", expand=True)

        self.btn_close = self._icon_button(bar, "close", self.dismiss, hover="close")
        self.btn_close.pack(side="right", padx=(0, BAR_EDGE), pady=10)
        ToolTip(self.btn_close, "收起，内容会留在便签记录里")

        self.btn_more = self._icon_button(bar, "more", self._show_more)
        self.btn_more.pack(side="right", padx=(0, 4), pady=10)
        ToolTip(self.btn_more, "颜色、透明度、清单")

        self._build_tab_bar(inner)

        # 文本区域
        self.text = tk.Text(inner, bg=self.color, fg=self._text_color,
                            font=(self.app.settings["font_family"], self.app.settings["font_size"]),
                            bd=0, wrap="char", padx=20, pady=8, spacing1=2, spacing3=6,
                            insertbackground=self._text_color,
                            selectbackground=shade(self.color, -0.12),
                            selectforeground=self._text_color,
                            highlightthickness=0, undo=True, cursor="ibeam")
        self.text.pack(fill="both", expand=True)
        if text:
            self.text.insert("1.0", text)
        self.placeholder = tk.Label(
            self.text, text="写下来…", bg=self.color, fg=self._muted_color,
            font=(self.app.settings["font_family"], self.app.settings["font_size"]),
        )
        self.placeholder.bind("<Button-1>", lambda _e: (self.text.focus_set(), self._sync_placeholder()))

        self._setup_checklist_tags()

        if self.checklist_mode:
            self._apply_checked_tags()
        else:
            self._update_status()

        self.text.bind("<KeyRelease>", self._on_keyrelease)
        self.text.bind("<<Paste>>", self._on_paste)
        self.text.bind("<Configure>", self._schedule_image_scale, add="+")
        self._sync_placeholder()
        self._paint_tabs()
        self._create_corners()

    def _icon_button(self, parent, kind, command, hover="soft"):
        canvas = tk.Canvas(parent, width=28, height=28, bg=self.color,
                           highlightthickness=0, bd=0, cursor="hand2")
        canvas._kind = kind
        canvas._hover_kind = hover
        self._paint_icon(canvas, False)
        canvas.bind("<Enter>", lambda _e, w=canvas: self._paint_icon(w, True))
        canvas.bind("<Leave>", lambda _e, w=canvas: self._paint_icon(w, False))
        def press(_event, cmd=command):
            cmd()
            return "break"

        canvas.bind("<Button-1>", press)
        return canvas

    def _paint_icon(self, canvas, inside):
        if inside and canvas._hover_kind == "close":
            fill, glyph = "#FF3B30", WHITE
        elif inside:
            fill = shade(self.color, -0.10 if self._text_color == INK else 0.16)
            fill, glyph = fill, self._text_color
        else:
            if self._text_color == INK:
                fill, glyph = shade(self.color, -0.08), "#636366"
            else:
                fill, glyph = shade(self.color, 0.14), "#F2F2F7"
        paint_disc_icon(canvas, canvas._kind, fill, glyph, self.color)

    def _create_corners(self):
        """四角画成圆弧，圆外的颜色交给系统抠掉，窗口看起来是圆角。"""
        cursors = {"tl": "size_nw_se", "tr": "size_ne_sw", "bl": "size_ne_sw", "br": "size_nw_se"}
        directions = {"tl": "nw", "tr": "ne", "bl": "sw", "br": "se"}
        self._corners = {}
        for name in ("tl", "tr", "bl", "br"):
            canvas = tk.Canvas(
                self.top, width=CORNER, height=CORNER, bg=CHROMA,
                highlightthickness=0, bd=0, cursor=cursors[name],
            )
            canvas.bind("<Button-1>", lambda e, d=directions[name]: self._edge_resize_start(e, d))
            canvas.bind("<B1-Motion>", lambda e: self._edge_resize_move(e))
            canvas.bind("<ButtonRelease-1>", self._edge_resize_end)
            self._corners[name] = canvas
        r = CORNER
        self._corners["tl"].place(x=0, y=0, width=r, height=r)
        self._corners["tr"].place(relx=1.0, x=-r, y=0, width=r, height=r)
        self._corners["bl"].place(x=0, rely=1.0, y=-r, width=r, height=r)
        self._corners["br"].place(relx=1.0, x=-r, rely=1.0, y=-r, width=r, height=r)
        self._paint_corners()

    def _paint_corners(self):
        for name, canvas in self._corners.items():
            _paint_round_corner(canvas, name, self.color)

    # ==================== 边缘调整大小 ====================

    def _create_edge_handles(self):
        """在窗口四周创建 8 个调整大小热区"""
        E = EDGE_SIZE
        bc = self.color

        # 4 条边
        self._edge_top = tk.Frame(self.top, bg=bc, height=E, cursor="sb_v_double_arrow")
        self._edge_top.place(x=CORNER, y=0, relwidth=1.0, width=-2 * CORNER, height=E)

        self._edge_bottom = tk.Frame(self.top, bg=bc, height=E, cursor="sb_v_double_arrow")
        self._edge_bottom.place(x=CORNER, rely=1.0, y=-E, relwidth=1.0, width=-2 * CORNER, height=E)

        self._edge_left = tk.Frame(self.top, bg=bc, width=E, cursor="sb_h_double_arrow")
        self._edge_left.place(x=0, y=CORNER, relheight=1.0, height=-2 * CORNER, width=E)

        self._edge_right = tk.Frame(self.top, bg=bc, width=E, cursor="sb_h_double_arrow")
        self._edge_right.place(relx=1.0, x=-E, y=CORNER, relheight=1.0, height=-2 * CORNER, width=E)

        # 绑定事件
        handles = [
            (self._edge_top, "n"), (self._edge_bottom, "s"),
            (self._edge_left, "w"), (self._edge_right, "e"),
        ]
        for widget, direction in handles:
            widget.bind("<Button-1>", lambda e, d=direction: self._edge_resize_start(e, d))
            widget.bind("<B1-Motion>", lambda e: self._edge_resize_move(e))
            widget.bind("<ButtonRelease-1>", self._edge_resize_end)

    def _edge_resize_start(self, event, direction):
        if self._collapsed_dock():
            self.pop_out()
            return
        self._dragging = True
        self._cancel_dock_anim()
        self._place_token += 1
        self._resize_dir = direction
        self._resize_data = {
            "start_x": event.x_root,
            "start_y": event.y_root,
            "win_x": self.top.winfo_x(),
            "win_y": self.top.winfo_y(),
            "win_w": self.top.winfo_width(),
            "win_h": self.top.winfo_height(),
        }

    def _edge_resize_move(self, event):
        if not self._resize_data or not self._resize_dir:
            return
        d = self._resize_data
        dx = event.x_root - d["start_x"]
        dy = event.y_root - d["start_y"]
        direction = self._resize_dir

        new_x = d["win_x"]
        new_y = d["win_y"]
        new_w = d["win_w"]
        new_h = d["win_h"]

        if "e" in direction:
            new_w = max(160, d["win_w"] + dx)
        if "s" in direction:
            new_h = max(80, d["win_h"] + dy)
        if "w" in direction:
            new_w = max(160, d["win_w"] - dx)
            new_x = d["win_x"] + (d["win_w"] - new_w)
        if "n" in direction:
            new_h = max(80, d["win_h"] - dy)
            new_y = d["win_y"] + (d["win_h"] - new_h)

        new_x, new_y, new_w, new_h = clamp_to_work_area(
            new_x, new_y, new_w, new_h, event.x_root, event.y_root)
        self._placed = (new_x, new_y, new_w, new_h)
        self._apply_rect(new_x, new_y, new_w, new_h)
        self.app.schedule_save()

    def _edge_resize_end(self, event):
        if not self._resize_data:
            self._dragging = False
            return
        self._dragging = False
        self._resize_data = None
        self._resize_dir = None
        rect = (
            self.top.winfo_x(), self.top.winfo_y(),
            self.top.winfo_width(), self.top.winfo_height(),
        )
        if self._maybe_dock(rect, event.x_root, event.y_root):
            return
        if self._adopt_offscreen_dock():
            self._dock_seen = True
            self._slide(self._collapsed_rect(), opened=False, suppress_until_leave=True)
            return
        self._clear_dock()
        token = self._place_token
        self.top.after(20, lambda p=rect, t=token: self._reapply_placed(p, t))
        self.top.after(80, lambda p=rect, t=token: self._reapply_placed(p, t))
        self._refresh_corners_later()

    def _refresh_corners_later(self):
        try:
            self.top.after(70, self._paint_corners)
        except tk.TclError:
            pass

    # ==================== 清单模式 ====================

    def _setup_checklist_tags(self):
        tc = self._text_color
        # 深色字往淡里走，浅色字往灰里收，勾完的一行会让开没做完的事项。
        checked_fg = shade(tc, 0.45) if tc == INK else shade(tc, -0.35)
        self.text.tag_configure("checked", overstrike=True, foreground=checked_fg)
        self.text.tag_configure("checkbox_unchecked", foreground=tc)
        self.text.tag_configure("checkbox_checked", foreground=checked_fg)

    def _prefix_width(self, line_num, prefix):
        """用屏幕上真正画出来的宽度，避免勾选框换了字体后缩进偏短。"""
        try:
            self.text.update_idletasks()
            start = self.text.bbox(f"{line_num}.0")
            after = self.text.bbox(f"{line_num}.{len(prefix)}")
            if start and after and after[1] == start[1]:
                return max(1, after[0] - start[0])
        except tk.TclError:
            pass
        return tkfont.Font(font=self.text.cget("font")).measure(prefix)

    def _hang_tag(self, width):
        """续行左缩进等于勾选框加空格的宽度，和上面文字的起点对齐。"""
        name = f"checklist_hang_{width}"
        if name not in self.text.tag_names():
            self.text.tag_configure(name, lmargin1=0, lmargin2=width)
        return name

    def _sync_line_hang(self, line_num, line_text):
        start = f"{line_num}.0"
        end = f"{int(line_num) + 1}.0"
        for name in self.text.tag_names(start):
            if str(name).startswith("checklist_hang_"):
                self.text.tag_remove(name, start, end)
        prefix = checkbox_prefix(line_text)
        if prefix:
            self.text.tag_add(self._hang_tag(self._prefix_width(line_num, prefix)), start, end)

    def _apply_checked_tags(self):
        """扫描所有行，给 ☑ 开头的行添加 checked 标签"""
        end_line = int(self.text.index("end-1c").split(".")[0])
        for line_num in range(1, end_line + 1):
            line_text = self.text.get(f"{line_num}.0", f"{line_num}.end")
            self._sync_line_hang(line_num, line_text)
            prefix = checkbox_prefix(line_text)
            if line_text.startswith("☑"):
                self.text.tag_add("checked", f"{line_num}.{len(prefix)}", f"{line_num}.end")
                self.text.tag_add("checkbox_checked", f"{line_num}.0", f"{line_num}.1")
            elif line_text.startswith("☐"):
                self.text.tag_add("checkbox_unchecked", f"{line_num}.0", f"{line_num}.1")
        self._raise_style_tags()
        self._raise_ink_tags()
        self._update_status()

    def _raise_ink_tags(self):
        """自定义字色盖过删除线，选中时仍能看见这段字原来的颜色。"""
        try:
            for name in self.text.tag_names():
                if str(name).startswith("ink_"):
                    self.text.tag_raise(name)
        except tk.TclError:
            pass

    def _ink_tag(self, color):
        color = str(color).upper()
        name = "ink_" + color[1:]
        if name not in self.text.tag_names():
            self.text.tag_configure(name, foreground=color)
        self.text.tag_raise(name)
        return name

    def _set_range_color(self, start, end, color):
        for name in list(self.text.tag_names()):
            if str(name).startswith("ink_"):
                self.text.tag_remove(name, start, end)
        if color:
            self.text.tag_add(self._ink_tag(color), start, end)
        self._raise_ink_tags()
        self.app.schedule_save()

    def _tag_covers(self, name, start, end):
        try:
            ranges = self.text.tag_ranges(name)
        except tk.TclError:
            return False
        for index in range(0, len(ranges), 2):
            if (self.text.compare(ranges[index], "<=", start)
                    and self.text.compare(ranges[index + 1], ">=", end)):
                return True
        return False

    def _uniform_ink(self, start, end):
        found = []
        try:
            names = list(self.text.tag_names())
        except tk.TclError:
            return ""
        for name in names:
            if not str(name).startswith("ink_"):
                continue
            try:
                ranges = self.text.tag_ranges(name)
            except tk.TclError:
                continue
            for index in range(0, len(ranges), 2):
                if (self.text.compare(ranges[index], "<", end)
                        and self.text.compare(ranges[index + 1], ">", start)):
                    found.append("#" + str(name)[4:])
        unique = set(found)
        if not unique:
            return ""
        if len(unique) == 1:
            color = next(iter(unique))
            if self._tag_covers("ink_" + color[1:], start, end):
                return color
        return None

    def _export_font_colors(self):
        spans = []
        try:
            names = list(self.text.tag_names())
        except tk.TclError:
            return spans
        for name in names:
            if not str(name).startswith("ink_"):
                continue
            color = "#" + str(name)[4:]
            if color not in TEXT_COLORS:
                continue
            try:
                ranges = self.text.tag_ranges(name)
            except tk.TclError:
                continue
            for index in range(0, len(ranges), 2):
                start = str(ranges[index])
                end = str(ranges[index + 1])
                try:
                    if self.text.compare(start, "<", end):
                        spans.append({"start": start, "end": end, "color": color})
                except tk.TclError:
                    pass
        return spans

    def _restore_font_colors(self, spans):
        for item in spans or []:
            color = str(item.get("color") or "").upper()
            start = item.get("start")
            end = item.get("end")
            if color not in TEXT_COLORS or not start or not end:
                continue
            try:
                if self.text.compare(str(start), "<", str(end)):
                    self.text.tag_add(self._ink_tag(color), str(start), str(end))
            except tk.TclError:
                pass
        self._raise_ink_tags()

    def _color_bar_size(self):
        return getattr(self, "_color_bar_wh", (320, 40))

    def _setup_style_tags(self):
        try:
            self.text.tag_configure("style_bold", font=self._note_font(0, "bold"))
            self.text.tag_configure("style_strike", overstrike=True)
            # 必须写明关掉。Tk 里更高层的 overstrike=0 会盖住勾选行原来的横线。
            self.text.tag_configure("style_plain", overstrike=False)
        except tk.TclError:
            return
        self._raise_style_tags()

    def _raise_style_tags(self):
        # plain 最后抬，专门压过勾选行的横线；字色再在外面抬一次。
        for name in ("style_bold", "style_strike", "checked", "checkbox_checked", "checkbox_unchecked", "style_plain"):
            try:
                self.text.tag_raise(name)
            except tk.TclError:
                pass

    def _export_font_styles(self):
        spans = []
        try:
            names = list(self.text.tag_names())
        except tk.TclError:
            return spans
        for kind, tag in (("bold", "style_bold"), ("strike", "style_strike"), ("plain", "style_plain")):
            if tag not in names:
                continue
            try:
                ranges = self.text.tag_ranges(tag)
            except tk.TclError:
                continue
            for index in range(0, len(ranges), 2):
                start = str(ranges[index])
                end = str(ranges[index + 1])
                try:
                    if self.text.compare(start, "<", end):
                        spans.append({"start": start, "end": end, "kind": kind})
                except tk.TclError:
                    pass
        return spans

    def _restore_font_styles(self, spans):
        self._setup_style_tags()
        for name in ("style_bold", "style_strike", "style_plain"):
            try:
                self.text.tag_remove(name, "1.0", "end")
            except tk.TclError:
                pass
        for item in spans or []:
            kind = item.get("kind")
            start, end = item.get("start"), item.get("end")
            if kind not in ("bold", "strike", "plain") or not start or not end:
                continue
            try:
                if self.text.compare(str(start), "<", str(end)):
                    self.text.tag_add("style_" + kind, str(start), str(end))
            except tk.TclError:
                pass
        self._raise_style_tags()
        self._raise_ink_tags()

    def _ensure_color_bar(self):
        bar = getattr(self, "_color_bar", None)
        if bar is not None:
            try:
                if bar.winfo_exists():
                    return bar
            except tk.TclError:
                pass
        height = 40
        radius = 20
        bar = open_round_top(self.top)
        chrome = tk.Canvas(bar, bg=CHROMA, highlightthickness=0, bd=0, height=height)
        chrome.place(x=0, y=0, relwidth=1, height=height)
        self._color_bar_chrome = chrome
        row = tk.Frame(bar, bg=WHITE, height=height, highlightthickness=0, bd=0)
        row.pack_propagate(False)
        self._style_buttons = []
        for kind, tip in (("bold", "加粗"), ("strike", "删除线")):
            button = tk.Canvas(
                row, width=28, height=28, bg=WHITE, highlightthickness=0, bd=0,
                cursor="hand2", takefocus=0,
            )
            button.pack(side="left", padx=(6 if kind == "bold" else 2, 2), pady=6)
            button.bind("<Button-1>", lambda _event, name=kind: self._toggle_style(name))
            ToolTip(button, tip)
            self._style_buttons.append((button, kind))
        tk.Frame(row, bg=LINE, width=1, height=16).pack(side="left", padx=6, pady=12)
        self._ink_dots = []
        for color in TEXT_COLORS:
            dot = tk.Canvas(
                row, width=22, height=22, bg=WHITE, highlightthickness=0, bd=0,
                cursor="hand2", takefocus=0,
            )
            dot.pack(side="left", padx=1, pady=9)
            dot.bind("<Button-1>", lambda _event, col=color: self._pick_font_color(col))
            ToolTip(dot, TEXT_COLOR_NAMES.get(color, "文字颜色"))
            self._ink_dots.append((dot, color))
        # 圆头各留一个半径，按钮都放在中间的直边上，避免顶进圆弧里。
        inner = (6 + 28 + 2) + (2 + 28 + 2) + (6 + 1 + 6) + len(TEXT_COLORS) * (1 + 22 + 1)
        width = inner + radius * 2
        self._color_bar_wh = (width, height)
        self._color_bar_radius = radius
        row.place(x=radius, y=0, width=inner, height=height)
        chrome.configure(width=width, height=height)
        bar.geometry(f"{width}x{height}+0+0")
        self._color_bar = bar
        return bar

    def _paint_color_bar_chrome(self):
        bar = getattr(self, "_color_bar", None)
        chrome = getattr(self, "_color_bar_chrome", None)
        if bar is None or chrome is None:
            return
        try:
            bar.update_idletasks()
        except tk.TclError:
            return
        width, height = self._color_bar_size()
        radius = getattr(self, "_color_bar_radius", 20)
        # 融进便签本身的浅色，避免圆边被采成屏幕上的深色，画出一条黑线。
        image = _smooth_pill(width, height, WHITE, _rgb(self.color), radius)
        photo = ImageTk.PhotoImage(image)
        chrome._raster = photo
        chrome.delete("all")
        chrome.create_image(0, 0, image=photo, anchor="nw")

    def _hide_color_bar(self):
        self._ink_sel = None
        bar = getattr(self, "_color_bar", None)
        if bar is None:
            return
        try:
            bar.withdraw()
        except tk.TclError:
            self._color_bar = None

    def _sync_color_bar(self):
        if _POPUP is not None or self._collapsed_dock():
            self._hide_color_bar()
            return
        try:
            if not self.text.tag_ranges("sel"):
                self._hide_color_bar()
                return
            start = self.text.index("sel.first")
            end = self.text.index("sel.last")
            selected = self.text.get(start, end)
        except tk.TclError:
            self._hide_color_bar()
            return
        if len(selected) <= 1:
            self._hide_color_bar()
            return
        box = self.text.bbox(start)
        if not box:
            self._hide_color_bar()
            return
        self._ink_sel = (start, end)
        active = self._uniform_ink(start, end)
        bar = self._ensure_color_bar()
        for canvas, color in self._ink_dots:
            paint_ink_dot(canvas, color, active == color)
        for canvas, kind in getattr(self, "_style_buttons", []):
            shown = self._selection_struck(start, end) if kind == "strike" else self._tag_covers("style_" + kind, start, end)
            paint_style_mark(canvas, kind, shown)
        width, height = self._color_bar_size()
        x, y, bw, bh = box
        end_index = self.text.index(f"{end} -1c")
        end_box = self.text.bbox(end_index)
        if end_box and start.split(".")[0] == end_index.split(".")[0]:
            left = min(x, end_box[0])
            right = max(x + bw, end_box[0] + end_box[2])
        else:
            left, right = x, x + max(bw, 8)
        sx = self.text.winfo_rootx() + (left + right) / 2 - width / 2
        sy = self.text.winfo_rooty() + y - height - 8
        area = _monitor_work_area(sx + width / 2, max(0, sy + height / 2))
        if area:
            left_edge, top_edge, right_edge, bottom_edge = area
            if sy < top_edge:
                sy = self.text.winfo_rooty() + y + bh + 6
            sx = max(left_edge, min(sx, right_edge - width))
            sy = max(top_edge, min(sy, bottom_edge - height))
        bar.attributes("-topmost", True)
        bar.geometry(f"{int(width)}x{int(height)}+{int(sx)}+{int(sy)}")
        self._paint_color_bar_chrome()
        if not bar.winfo_viewable():
            finish_round_window(bar)
        else:
            try:
                hwnd = _user32.GetParent(bar.winfo_id()) or bar.winfo_id()
                _user32.SetWindowPos(
                    hwnd, 0, int(sx), int(sy), int(width), int(height), 0x0004 | 0x0010)
            except Exception:
                pass
            _show_top(bar)
        try:
            bar.lift()
        except tk.TclError:
            pass

    def _pick_font_color(self, color):
        sel = getattr(self, "_ink_sel", None)
        if not sel:
            return "break"
        start, end = sel
        try:
            if not self.text.compare(start, "<", end):
                return "break"
        except tk.TclError:
            return "break"
        self._set_range_color(start, end, color)
        try:
            self.text.tag_add("sel", start, end)
            self.text.mark_set("insert", end)
            self.text.focus_set()
        except tk.TclError:
            pass
        self._ink_sel = (start, end)
        self.top.after(10, self._sync_color_bar)
        return "break"

    def _set_line_checked(self, line_num, checked):
        """勾选行的横线只跟勾选框走。取消勾选时把手动删除线一并去掉。"""
        try:
            line_text = self.text.get(f"{line_num}.0", f"{line_num}.end")
        except tk.TclError:
            return
        prefix = checkbox_prefix(line_text)
        if not prefix:
            return
        if checked and line_text.startswith("☐"):
            self.text.delete(f"{line_num}.0", f"{line_num}.1")
            self.text.insert(f"{line_num}.0", "☑")
        elif not checked and line_text.startswith("☑"):
            self.text.delete(f"{line_num}.0", f"{line_num}.1")
            self.text.insert(f"{line_num}.0", "☐")
        else:
            return
        self.text.tag_remove("checked", f"{line_num}.0", f"{line_num}.end")
        self.text.tag_remove("style_strike", f"{line_num}.0", f"{line_num}.end")
        self.text.tag_remove("style_plain", f"{line_num}.0", f"{line_num}.end")
        self.text.tag_remove("checkbox_checked", f"{line_num}.0", f"{line_num}.1")
        self.text.tag_remove("checkbox_unchecked", f"{line_num}.0", f"{line_num}.1")
        body = f"{line_num}.{len(prefix)}"
        if checked:
            self.text.tag_add("checkbox_checked", f"{line_num}.0", f"{line_num}.1")
            self.text.tag_add("checked", body, f"{line_num}.end")
        else:
            self.text.tag_add("checkbox_unchecked", f"{line_num}.0", f"{line_num}.1")
        self._raise_style_tags()
        self._raise_ink_tags()

    def _selection_lines(self, start, end):
        try:
            first = int(str(start).split(".")[0])
            last = int(self.text.index(f"{end}-1c").split(".")[0])
        except (tk.TclError, ValueError):
            return []
        return list(range(first, last + 1))

    def _selection_on_line(self, line_num, start, end):
        try:
            line_start = f"{line_num}.0"
            line_end = f"{line_num}.end"
            seg_start = start if self.text.compare(start, ">", line_start) else line_start
            seg_end = end if self.text.compare(end, "<", line_end) else line_end
            if self.text.compare(seg_start, ">=", seg_end):
                return None
        except tk.TclError:
            return None
        return seg_start, seg_end

    def _index_shows_strike(self, index):
        """这个字现在有没有横线。None 表示勾选框、空格前缀或换行，不参与判断。"""
        try:
            ch = self.text.get(index, f"{index}+1c")
            line_num, col = _index_pair(index)
            line_text = self.text.get(f"{line_num}.0", f"{line_num}.end")
            names = self.text.tag_names(index)
        except (tk.TclError, ValueError):
            return False
        if ch in ("\n", "\r"):
            return None
        prefix = checkbox_prefix(line_text)
        if prefix and col < len(prefix):
            return None
        if "style_plain" in names:
            return False
        for name in names:
            if name in ("style_strike", "checked", "md_strike"):
                return True
        return False

    def _selection_struck(self, start, end):
        saw = False
        try:
            index = self.text.index(start)
            end = self.text.index(end)
            while self.text.compare(index, "<", end):
                state = self._index_shows_strike(index)
                if state is not None:
                    if not state:
                        return False
                    saw = True
                nxt = self.text.index(f"{index}+1c")
                if self.text.compare(nxt, "<=", index):
                    break
                index = nxt
        except tk.TclError:
            return False
        return saw

    def _set_selection_strike(self, start, end, on):
        """横线以屏幕上看到的为准。勾选行关掉横线时仍保持勾选。"""
        self._setup_style_tags()
        for line_num in self._selection_lines(start, end):
            span = self._selection_on_line(line_num, start, end)
            if not span:
                continue
            seg_start, seg_end = span
            try:
                checked_line = self.text.get(f"{line_num}.0", f"{line_num}.end").startswith("☑")
            except tk.TclError:
                continue
            if on:
                self.text.tag_remove("style_plain", seg_start, seg_end)
                if not checked_line:
                    self.text.tag_add("style_strike", seg_start, seg_end)
            else:
                self.text.tag_remove("style_strike", seg_start, seg_end)
                self.text.tag_remove("md_strike", seg_start, seg_end)
                if checked_line:
                    self.text.tag_add("style_plain", seg_start, seg_end)
                else:
                    self.text.tag_remove("style_plain", seg_start, seg_end)
        self._raise_style_tags()
        self._raise_ink_tags()

    def _toggle_style(self, kind):
        sel = getattr(self, "_ink_sel", None)
        if kind not in ("bold", "strike") or not sel:
            return "break"
        start, end = sel
        tag = "style_" + kind
        try:
            if not self.text.compare(start, "<", end):
                return "break"
        except tk.TclError:
            return "break"
        self._setup_style_tags()
        if kind == "strike":
            self._set_selection_strike(start, end, not self._selection_struck(start, end))
        elif self._tag_covers(tag, start, end):
            self.text.tag_remove(tag, start, end)
        else:
            self.text.tag_add(tag, start, end)
        self._raise_style_tags()
        self._raise_ink_tags()
        try:
            self.text.tag_add("sel", start, end)
            self.text.mark_set("insert", end)
            self.text.focus_set()
        except tk.TclError:
            pass
        self._ink_sel = (start, end)
        self.app.schedule_save()
        self.top.after(10, self._sync_color_bar)
        return "break"

    def toggle_checklist(self):
        self.checklist_mode = not self.checklist_mode
        transform = prefix_checklist_text if self.checklist_mode else strip_checklist_text
        if self.checklist_mode:
            self._enter_checklist_mode()
        else:
            self._exit_checklist_mode()
        self._capture_active_page()
        for page in self.pages:
            if page["id"] == self.active_page:
                continue
            text, colors, styles = transform(
                page.get("text") or "",
                page.get("font_colors") or [],
                page.get("font_styles") or [],
            )
            page["text"] = text
            page["font_colors"] = colors
            page["font_styles"] = styles
        self._update_status()
        self._sync_placeholder()
        self._apply_markdown()
        self.app.schedule_save()

    def _enter_checklist_mode(self):
        # 在原文字上插入勾选框，字色标签会跟着文字走，不用整段重写。
        content = self.text.get("1.0", "end-1c")
        if not content.strip():
            self.text.insert("1.0", "☐  ")
            return
        end_line = int(self.text.index("end-1c").split(".")[0])
        for line_num in range(1, end_line + 1):
            line_text = self.text.get(f"{line_num}.0", f"{line_num}.end")
            stripped = line_text.lstrip()
            if not stripped:
                if line_text:
                    self.text.delete(f"{line_num}.0", f"{line_num}.end")
                continue
            if stripped.startswith(("☐", "☑")) or is_date_line(line_text):
                continue
            self.text.insert(f"{line_num}.0", "☐  ")
        self._apply_checked_tags()

    def _exit_checklist_mode(self):
        end_line = int(self.text.index("end-1c").split(".")[0])
        for line_num in range(1, end_line + 1):
            line = self.text.get(f"{line_num}.0", f"{line_num}.end")
            if line.startswith("☑  ") or line.startswith("☐  "):
                cut = 3
            elif line.startswith("☑ ") or line.startswith("☐ "):
                cut = 2
            else:
                cut = 0
            if cut:
                self.text.delete(f"{line_num}.0", f"{line_num}.{cut}")
        self.text.tag_remove("checked", "1.0", "end")
        self.text.tag_remove("checkbox_unchecked", "1.0", "end")
        self.text.tag_remove("checkbox_checked", "1.0", "end")
        for name in list(self.text.tag_names()):
            if str(name).startswith("checklist_hang_"):
                self.text.tag_remove(name, "1.0", "end")
        self._raise_ink_tags()

    def _note_font(self, delta=0, weight=""):
        family = self.app.settings["font_family"]
        size = max(8, min(32, int(self.app.settings["font_size"]) + delta))
        if weight:
            return (family, size, weight)
        return (family, size)

    def _setup_markdown_tags(self):
        key = (
            self.app.settings["font_family"], self.app.settings["font_size"],
            self.color, self._text_color,
        )
        if getattr(self, "_md_style_key", None) == key:
            return
        self._md_style_key = key
        muted = self._muted_color
        code_bg = shade(self.color, -0.08 if self._text_color == INK else 0.1)
        specs = {
            "md_h1": {"font": self._note_font(6, "bold")},
            "md_h2": {"font": self._note_font(3, "bold")},
            "md_h3": {"font": self._note_font(1, "bold")},
            "md_bold": {"font": self._note_font(0, "bold")},
            "md_italic": {"font": self._note_font(0, "italic")},
            "md_bold_italic": {"font": self._note_font(0, "bold italic")},
            "md_strike": {"overstrike": True},
            "md_code": {"font": self._note_font(0), "background": code_bg},
            "md_quote": {"foreground": muted, "lmargin1": 14, "lmargin2": 14},
            "md_bullet": {"foreground": BLUE, "font": self._note_font(0, "bold")},
            "md_rule": {"foreground": muted},
            "md_day": {"foreground": muted, "font": self._note_font(-1), "spacing1": 10, "spacing3": 2},
            "md_link": {"foreground": BLUE, "underline": True},
            "md_marker_edit": {"foreground": muted, "elide": 0},
            "md_marker": {"elide": 1},
        }
        for name, options in specs.items():
            try:
                self.text.tag_configure(name, **options)
            except tk.TclError:
                options.pop("elide", None)
                if options:
                    self.text.tag_configure(name, **options)
        for name in ("md_h1", "md_h2", "md_h3", "md_bold", "md_italic", "md_bold_italic",
                     "md_code", "md_link", "md_bullet", "md_day", "md_marker_edit", "md_marker"):
            try:
                self.text.tag_raise(name)
            except tk.TclError:
                pass

    def _line_source(self, line_num):
        parts = []
        for key, value, _index in _dump_pieces(self.text, f"{line_num}.0", f"{line_num}.end"):
            if key == "text":
                parts.append(value)
            elif key == "image":
                parts.append(IMAGE_MARK)
        if parts:
            return "".join(parts)
        try:
            return self.text.get(f"{line_num}.0", f"{line_num}.end")
        except tk.TclError:
            return ""

    def _schedule_markdown(self):
        job = getattr(self, "_md_job", None)
        if job:
            try:
                self.top.after_cancel(job)
            except tk.TclError:
                pass
        try:
            self._md_job = self.top.after(40, self._apply_markdown)
        except tk.TclError:
            self._md_job = None

    def _apply_markdown(self):
        self._md_job = None
        self._md_links = []
        try:
            end_line = int(float(self.text.index("end-1c").split(".")[0]))
            cursor_line = int(float(self.text.index("insert").split(".")[0]))
        except (tk.TclError, ValueError):
            return
        try:
            names = list(self.text.tag_names())
        except tk.TclError:
            return
        for name in names:
            if str(name).startswith("md_"):
                self.text.tag_remove(name, "1.0", "end")
        self._setup_markdown_tags()
        fenced = False
        for line_num in range(1, end_line + 1):
            source = self._line_source(line_num)
            if is_date_line(source):
                try:
                    self.text.tag_add("md_day", f"{line_num}.0", f"{line_num}.end")
                except tk.TclError:
                    pass
                continue
            spans, fenced = markdown_line_spans(source, fenced)
            editing = line_num == cursor_line
            for span in spans:
                if span["start"] >= span["end"]:
                    continue
                start = f"{line_num}.{span['start']}"
                end = f"{line_num}.{span['end']}"
                try:
                    if span["mark"]:
                        self.text.tag_add("md_marker_edit" if editing else "md_marker", start, end)
                    if not span["mark"] or span["style"] == "quote":
                        self.text.tag_add("md_" + span["style"], start, end)
                except tk.TclError:
                    continue
                if span["style"] == "link" and not span["mark"] and span.get("url"):
                    self._md_links.append((start, end, span["url"]))
        self._raise_style_tags()
        self._raise_ink_tags()

    def _link_target(self, index):
        for start, end, url in getattr(self, "_md_links", []):
            try:
                if self.text.compare(start, "<=", index) and self.text.compare(index, "<", end):
                    return url
            except tk.TclError:
                continue
        return ""

    def _open_markdown_link(self, index):
        url = self._link_target(index)
        if not url:
            return False
        webbrowser.open(url)
        return True

    def _on_markdown_motion(self, event):
        try:
            index = self.text.index(f"@{event.x},{event.y}")
        except tk.TclError:
            return
        # Windows 上 xterm 会画成一块很怪的光标，正文用系统的 I 形光标。
        want = "hand2" if self._link_target(index) else "ibeam"
        if getattr(self, "_text_cursor", None) == want:
            return
        self._text_cursor = want
        self.text.configure(cursor=want)

    def _on_markdown_double(self, event):
        try:
            index = self.text.index(f"@{event.x},{event.y}")
        except tk.TclError:
            return
        if self._open_markdown_link(index):
            return "break"

    def _on_keyrelease(self, _event=None):
        if self.checklist_mode:
            self._refresh_checkbox_tags()
        self._schedule_markdown()
        self._sync_placeholder()
        self._update_status()
        self.app.schedule_save()
        self._sync_color_bar()

    def _sync_placeholder(self):
        try:
            empty = not self.text.get("1.0", "end-1c").strip() and not self._widget_has_image()
        except tk.TclError:
            return
        if empty and not self.checklist_mode:
            self.placeholder.place(x=20, y=8)
            self.placeholder.lift()
        else:
            self.placeholder.place_forget()

    def _refresh_checkbox_tags(self):
        end_line = int(self.text.index("end-1c").split(".")[0])
        for line_num in range(1, end_line + 1):
            line_text = self.text.get(f"{line_num}.0", f"{line_num}.end")
            self.text.tag_remove("checkbox_unchecked", f"{line_num}.0", f"{line_num}.1")
            self.text.tag_remove("checkbox_checked", f"{line_num}.0", f"{line_num}.1")
            self.text.tag_remove("checked", f"{line_num}.0", f"{line_num}.end")
            self._sync_line_hang(line_num, line_text)
            prefix = checkbox_prefix(line_text)
            if line_text.startswith("☑"):
                self.text.tag_add("checked", f"{line_num}.{len(prefix)}", f"{line_num}.end")
                self.text.tag_add("checkbox_checked", f"{line_num}.0", f"{line_num}.1")
            elif line_text.startswith("☐"):
                self.text.tag_add("checkbox_unchecked", f"{line_num}.0", f"{line_num}.1")
        self._raise_style_tags()
        self._raise_ink_tags()

    # ==================== 事件绑定 ====================

    def _bind_events(self):
        # 拖拽（锁定时禁止拖动）
        self.handle.bind("<Button-1>", self._drag_start)
        self.handle.bind("<B1-Motion>", self._drag_move)
        self.handle.bind("<ButtonRelease-1>", self._drag_end)
        self.handle.bind("<Double-Button-1>", lambda e: self.toggle_pin())

        # 点击：置顶 + 清单勾选（统一处理）
        self.text.bind("<Button-1>", self._on_text_click, add="+")
        self.text.bind("<Button-1>", lambda _e: self._hide_color_bar(), add="+")
        self.text.bind("<ButtonRelease-1>", lambda _e: self.top.after(10, self._sync_color_bar), add="+")
        self.text.bind("<ButtonRelease-1>", lambda _e: self._schedule_markdown(), add="+")
        self.text.bind("<Double-Button-1>", self._on_markdown_double, add="+")
        self.text.bind("<Control-Button-1>", self._on_markdown_double, add="+")
        self.text.bind("<Motion>", self._on_markdown_motion, add="+")
        self.text.bind("<Return>", self._on_text_return, add="+")

        # 右键菜单
        self.text.bind("<Button-3>", self._context_menu)

        # Ctrl+滚轮 调整字体大小
        self.text.bind("<Control-MouseWheel>", self._on_ctrl_wheel)

    def _on_ctrl_wheel(self, event):
        delta = 1 if event.delta > 0 else -1
        new_size = max(8, min(28, self.app.settings["font_size"] + delta))
        self.app.settings["font_size"] = new_size
        self.app.apply_font_size()
        self.app.schedule_save()

    def _on_text_click(self, event):
        if self._collapsed_dock():
            self.pop_out()
            return "break"
        self.top.lift()
        index = self.text.index(f"@{event.x},{event.y}")
        if event.state & 0x4 and self._open_markdown_link(index):
            return "break"
        if not self.checklist_mode:
            return

        line_num = index.split(".")[0]
        col = int(index.split(".")[1])
        line_text = self.text.get(f"{line_num}.0", f"{line_num}.end")
        prefix = checkbox_prefix(line_text)
        if prefix and col < len(prefix):
            self._set_line_checked(line_num, not line_text.startswith("☑"))
            self._update_status()
            self.app.schedule_save()
            return "break"

    def _on_text_return(self, event):
        if not self.checklist_mode:
            return
        self.text.insert("insert", "\n☐  ")
        current_line = self.text.index("insert").split(".")[0]
        self.text.tag_add("checkbox_unchecked", f"{current_line}.0", f"{current_line}.1")
        self._sync_line_hang(current_line, self.text.get(f"{current_line}.0", f"{current_line}.end"))
        self._schedule_markdown()
        self.app.schedule_save()
        return "break"

    def _drag_start(self, event):
        if self.locked:
            return
        self._dragging = True
        self._cancel_dock_anim()
        self._place_token += 1
        self._drag_x = event.x_root - self.top.winfo_x()
        self._drag_y = event.y_root - self.top.winfo_y()

    def _drag_move(self, event):
        if self.locked:
            return
        x = event.x_root - self._drag_x
        y = event.y_root - self._drag_y
        self._move_inside(x, y, event.x_root, event.y_root)

    def _drag_end(self, event):
        if self.locked:
            return
        self._dragging = False
        x = event.x_root - self._drag_x
        y = event.y_root - self._drag_y
        placed = self._move_inside(x, y, event.x_root, event.y_root)
        if self._maybe_dock(placed, event.x_root, event.y_root):
            return
        if self._adopt_offscreen_dock():
            self._dock_seen = True
            self._slide(self._collapsed_rect(), opened=False, suppress_until_leave=True)
            return
        self._clear_dock()
        token = self._place_token
        self.top.after(20, lambda p=placed, t=token: self._reapply_placed(p, t))
        self.top.after(80, lambda p=placed, t=token: self._reapply_placed(p, t))
        self._refresh_corners_later()

    def _show_colors(self):
        existing = getattr(self, "_color_pop", None)
        if existing is not None:
            self._close_colors()
            return
        pop = tk.Toplevel(self.top)
        pop.withdraw()
        pop.overrideredirect(True)
        pop.attributes("-topmost", True)
        pop.configure(bg=CHROMA, highlightthickness=0, bd=0)
        pop.attributes("-transparentcolor", CHROMA)
        width, height = 328, 68
        sheet = tk.Frame(pop, bg=PAPER, highlightthickness=0, bd=0)
        sheet.pack(fill="both", expand=True)
        row = tk.Frame(sheet, bg=PAPER)
        row.pack(padx=16, pady=18)
        for color in NOTE_COLORS:
            dot = tk.Canvas(row, width=32, height=32, bg=PAPER, highlightthickness=0, cursor="hand2")
            dot.pack(side="left", padx=2)
            selected = color == self.color
            if selected:
                dot.create_oval(1, 1, 31, 31, outline=BLUE, width=2)
            dot.create_oval(6, 6, 26, 26, fill=color, outline=LINE if color == WHITE else color)
            dot.bind("<Button-1>", lambda _e, col=color: self._pick_note_color(col))
        mount_round_corners(pop, PAPER)
        x = self.top.winfo_rootx() + 20
        y = self.top.winfo_rooty() + 52
        pop.geometry(f"{width}x{height}+{x}+{y}")
        _paint_popup_corners(pop)
        finish_round_window(pop)
        pop.bind("<Escape>", lambda _e: self._close_colors())
        pop.focus_force()
        self._color_pop = pop

    def _pick_note_color(self, color):
        self.set_color(color)
        self._close_colors()

    def _close_colors(self):
        pop = getattr(self, "_color_pop", None)
        self._color_pop = None
        if pop is not None:
            try:
                pop.destroy()
            except tk.TclError:
                pass

    def set_color(self, color):
        self.color = color
        self._update_colors()
        self._setup_checklist_tags()
        if self.checklist_mode:
            self.text.tag_remove("checked", "1.0", "end")
            self.text.tag_remove("checkbox_unchecked", "1.0", "end")
            self.text.tag_remove("checkbox_checked", "1.0", "end")
            self._apply_checked_tags()
        # 如果透明度条可见，重建以更新颜色
        if self._alpha_bar:
            self._toggle_alpha_bar()
            self._toggle_alpha_bar()
        self.app.schedule_save()

    def _update_colors(self):
        bc = self._bar_color
        tc = self._text_color
        self.top.configure(bg=CHROMA)
        self.inner.configure(bg=self.color)
        for edge in (self._edge_top, self._edge_bottom, self._edge_left, self._edge_right):
            edge.configure(bg=self.color)
        self.bar.configure(bg=bc)
        self.handle.configure(bg=bc, fg=self._muted_color)
        self.text.configure(bg=self.color, fg=tc, insertbackground=tc,
                            selectbackground=shade(self.color, -0.12))
        self.placeholder.configure(
            bg=self.color, fg=self._muted_color,
            font=(self.app.settings["font_family"], self.app.settings["font_size"]),
        )
        for btn in (self.btn_new, self.btn_more, self.btn_close):
            self._paint_icon(btn, False)
        self._paint_corners()
        self._paint_more_dots()
        self._paint_tabs()
        self._setup_markdown_tags()
        self._apply_markdown()
        self._sync_placeholder()

    def _toggle_alpha_bar(self):
        if self._alpha_bar:
            self._alpha_bar.destroy()
            self._alpha_bar = None
            return

        bc = self._bar_color
        tc = self._text_color

        self._alpha_bar = tk.Frame(self.inner, bg=bc, height=36)
        self._alpha_bar.pack(fill="x", side="top", after=self.bar)
        self._alpha_bar.pack_propagate(False)

        tk.Label(self._alpha_bar, text="透明", bg=bc, fg=self._muted_color,
                font=("Microsoft YaHei UI", 9)).pack(side="left", padx=(16, 2))

        var = tk.DoubleVar(value=self.alpha)
        Slider(self._alpha_bar, var, 0.15, 1.0, 0.05,
               command=lambda v: self._set_alpha(float(v)), length=150, bg=bc).pack(
            side="left", fill="x", expand=True, padx=4)

        pct = tk.Label(self._alpha_bar, text=f"{self.alpha:.0%}", bg=bc, fg=self._muted_color,
                       font=("Microsoft YaHei UI", 9), width=5)
        pct.pack(side="left", padx=(2, 12))
        var.trace("w", lambda *a: pct.configure(text=f"{var.get():.0%}"))

    def _set_alpha(self, value):
        self.alpha = value
        self.top.attributes("-alpha", value)
        self.app.schedule_save()

    def _show_more(self):
        self._hide_color_bar()
        if self._collapsed_dock():
            self.pop_out()
            return
        existing = getattr(self, "_more_top", None)
        if existing is not None:
            try:
                if existing.winfo_exists() and _POPUP is existing:
                    close_popup()
                    return
            except tk.TclError:
                pass
        close_popup()
        self._close_colors()
        top = self._ensure_more_panel()
        if top is None:
            return
        self._sync_more_panel()
        width = 328
        try:
            x = self.btn_more.winfo_rootx() + self.btn_more.winfo_width() - width
            y = self.btn_more.winfo_rooty() + self.btn_more.winfo_height() + 8
        except tk.TclError:
            return
        fit_sheet(top, self._more_sheet, x, y, width)
        adopt_popup(top, owner=self.btn_more, swallow_click=True)
        top.focus_force()

    def _ensure_more_panel(self):
        """面板只建一次。点开时直接挪到按钮下面，不用每次重新画。"""
        try:
            if not self.top.winfo_exists():
                return None
        except tk.TclError:
            return None
        existing = getattr(self, "_more_top", None)
        if existing is not None:
            try:
                if existing.winfo_exists():
                    return existing
            except tk.TclError:
                pass
        top = open_round_top(self.top)
        top._hide_instead = True
        self._more_top = top
        sheet = tk.Frame(top, bg=PAPER, highlightthickness=0, bd=0)
        sheet.pack(fill="both", expand=True)
        self._more_sheet = sheet

        head = tk.Frame(sheet, bg=PAPER, height=48)
        head.pack(fill="x")
        head.pack_propagate(False)
        tk.Label(head, text="便签", bg=PAPER, fg=INK,
                 font=("Microsoft YaHei UI", 13, "bold")).pack(side="left", padx=20)
        close_disc(head, close_popup).pack(side="right", padx=(0, 20), pady=9)

        tk.Label(sheet, text="颜色", bg=PAPER, fg=MUTED,
                 font=("Microsoft YaHei UI", 10)).pack(anchor="w", padx=20, pady=(0, 2))
        dots = tk.Frame(sheet, bg=PAPER)
        dots.pack(padx=16, pady=(0, 2))
        self._more_dots = []
        for color in NOTE_COLORS:
            dot = tk.Canvas(dots, width=34, height=34, bg=PAPER, highlightthickness=0, bd=0, cursor="hand2")
            dot.pack(side="left", padx=1)
            dot.bind("<Button-1>", lambda _e, col=color: self._pick_from_panel(col) or "break")
            self._more_dots.append((dot, color))
        self._paint_more_dots()

        alpha = tk.Frame(sheet, bg=PAPER)
        alpha.pack(fill="x", padx=20, pady=(8, 4))
        tk.Label(alpha, text="透明", bg=PAPER, fg=MUTED,
                 font=("Microsoft YaHei UI", 10)).pack(side="left")
        pct = tk.Label(alpha, text=f"{self.alpha:.0%}", bg=PAPER, fg=INK,
                       font=("Microsoft YaHei UI", 11), anchor="e")
        pct.pack(side="right")
        alpha_var = tk.DoubleVar(value=self.alpha)
        Slider(alpha, alpha_var, 0.15, 1.0, 0.05,
               command=lambda v: self._set_alpha(float(v)), length=180, bg=PAPER).pack(
            side="left", fill="x", expand=True, padx=(10, 8))
        alpha_var.trace_add("write", lambda *_: pct.configure(text=f"{float(alpha_var.get()):.0%}"))

        tk.Frame(sheet, bg="#E4E4E8", height=1).pack(fill="x", padx=20, pady=(10, 12))

        card, rows = inset_card(sheet, radius=14)
        card.pack(fill="x", padx=16)

        flags = {}

        def switch_row(key, label, value, apply, last=False):
            row = tk.Frame(rows, bg=WHITE, height=42, highlightthickness=0, bd=0)
            row.pack(fill="x")
            row.pack_propagate(False)
            name = tk.Label(
                row, text=label, bg=WHITE, fg=INK, cursor="hand2",
                font=("Microsoft YaHei UI", 12),
            )
            name.place(x=4, rely=0.5, anchor="w")
            flag = tk.BooleanVar(value=value)
            flags[key] = flag
            Switch(row, flag, bg=WHITE).place(relx=1.0, x=-2, rely=0.5, anchor="e")
            flag.trace_add("write", lambda *_: apply(bool(flag.get())))

            def toggle(_event, var=flag):
                var.set(not bool(var.get()))
                return "break"

            row.configure(cursor="hand2")
            row.bind("<Button-1>", toggle)
            name.bind("<Button-1>", toggle)
            if not last:
                tk.Frame(rows, bg="#E7E7EC", height=1, highlightthickness=0, bd=0).pack(fill="x", padx=(4, 0))

        switch_row("checklist", "清单", self.checklist_mode, self._apply_checklist)
        switch_row("pin", "置顶", self.pinned, self._apply_pin)
        switch_row("lock", "锁定位置", self.locked, self._apply_lock, last=True)

        actions = tk.Frame(sheet, bg=PAPER, highlightthickness=0, bd=0)
        actions.pack(fill="x", padx=16, pady=(14, 18))
        actions.columnconfigure(0, weight=1, uniform="more-actions")
        actions.columnconfigure(1, weight=1, uniform="more-actions")

        def open_records():
            close_popup()
            self.top.after(10, self.app.show_records)

        def remove():
            close_popup()
            self.top.after(10, self.delete_note)

        ui_button(actions, "便签记录", open_records, "ghost", height=36).grid(
            row=0, column=0, sticky="ew", padx=(0, 5))
        ui_button(actions, "删除", remove, "danger", height=36).grid(
            row=0, column=1, sticky="ew", padx=(5, 0))

        self._more_alpha_var = alpha_var
        self._more_alpha_pct = pct
        self._more_flags = flags
        card._refresh_card(328 - 32)
        mount_round_corners(top, PAPER, 18)
        top.bind("<Destroy>", lambda event, win=top: self._forget_more(event, win))
        try:
            top.attributes("-alpha", 0)
            top.geometry("328x520+-24000+-24000")
            top.update_idletasks()
            top.withdraw()
        except tk.TclError:
            pass
        return top

    def _sync_more_panel(self):
        self._paint_more_dots()
        try:
            alpha_var = self._more_alpha_var
            if abs(float(alpha_var.get()) - float(self.alpha)) > 0.001:
                alpha_var.set(float(self.alpha))
            self._more_alpha_pct.configure(text=f"{self.alpha:.0%}")
            current = {
                "checklist": self.checklist_mode,
                "pin": self.pinned,
                "lock": self.locked,
            }
            for key, flag in self._more_flags.items():
                if bool(flag.get()) != bool(current[key]):
                    flag.set(bool(current[key]))
        except (tk.TclError, ValueError, AttributeError):
            pass

    def _forget_more(self, event, top):
        if event.widget == top:
            self._more_top = None
            self._more_dots = []

    def _paint_more_dots(self):
        for dot, color in getattr(self, "_more_dots", []):
            try:
                if dot.winfo_exists():
                    paint_color_dot(dot, color, color == self.color)
            except tk.TclError:
                pass

    def _pick_from_panel(self, color):
        self.set_color(color)
        self._paint_more_dots()

    def _apply_checklist(self, enabled):
        if bool(enabled) == self.checklist_mode:
            return
        self.toggle_checklist()

    def _apply_pin(self, enabled):
        self.pinned = bool(enabled)
        try:
            self.top.attributes("-topmost", self.pinned)
        except tk.TclError:
            pass
        self.app.schedule_save()

    def _apply_lock(self, enabled):
        self.locked = bool(enabled)
        try:
            self.handle.configure(cursor="circle" if self.locked else "fleur")
        except tk.TclError:
            pass
        self._update_status()
        self.app.schedule_save()

    def toggle_pin(self):
        self._apply_pin(not self.pinned)

    def toggle_lock(self):
        self._apply_lock(not self.locked)

    def _insert_date_stamp(self, line_num):
        """在这一行上面放一个精确到日的时间戳，用来给后面的待办分段。"""
        label = format_day()
        try:
            line_text = self.text.get(f"{line_num}.0", f"{line_num}.end")
        except tk.TclError:
            return
        if is_date_line(line_text):
            return
        if not line_body(line_text).replace(IMAGE_MARK, "").strip():
            self.text.delete(f"{line_num}.0", f"{line_num}.end")
            self.text.insert(f"{line_num}.0", label)
        else:
            self.text.insert(f"{line_num}.0", label + "\n")
        if self.checklist_mode:
            self._apply_checked_tags()
        self._apply_markdown()
        self._sync_placeholder()
        self._update_status()
        self.app.schedule_save()

    def _context_menu(self, event):
        self._hide_color_bar()
        if self._collapsed_dock():
            self.pop_out()
            return
        index = self.text.index(f"@{event.x},{event.y}")
        line_num = index.split(".")[0]
        line_text = self.text.get(f"{line_num}.0", f"{line_num}.end")
        rows = [
            ("粘贴", self._paste_from_menu, False),
            ("插入日期", lambda n=line_num: self._insert_date_stamp(n), False),
            None,
            ("新建便签", self.app.new_note, False),
            ("便签记录", self.app.show_records, False),
            ("颜色和透明度", self._show_more, False),
            None,
            ("取消置顶" if self.pinned else "置顶", self.toggle_pin, False),
            ("解锁位置" if self.locked else "锁定位置", self.toggle_lock, False),
            ("退出清单" if self.checklist_mode else "清单模式", self.toggle_checklist, False),
        ]
        if self.checklist_mode and checkbox_prefix(line_text) and line_body(line_text):
            has = any(item.get("text") == line_body(line_text) for item in self.reminders)
            rows.append(("设置提醒", lambda t=line_text: self._ask_reminder(t), False))
            if has:
                rows.append(("取消这条提醒", lambda t=line_text: self._clear_reminder(t), False))
        rows.append(None)
        rows.append(("删除便签", self.delete_note, True))
        popup_menu(self.top, event.x_root, event.y_root, rows, width=208)

    def _show_native(self):
        """Tk 的 deiconify 在透明圆角窗口上不会真正显示，要补一次系统显示。"""
        try:
            _user32.ShowWindow(self._window_hwnd(), 5)
        except Exception:
            pass

    def _window_hwnd(self):
        wid = self.top.winfo_id()
        parent = _user32.GetParent(wid)
        return parent or wid

    def _strip_native_frame(self):
        """去掉系统残留的粗边框，避免贴屏幕边缘时被这圈不可见边框顶回来。"""
        try:
            hwnd = self._window_hwnd()
            style = _get_window_long(hwnd, -16)  # GWL_STYLE
            style &= ~(0x00C00000 | 0x00040000 | 0x00800000 | 0x00400000)
            _set_window_long(hwnd, -16, style)
            # SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED
            _user32.SetWindowPos(hwnd, 0, 0, 0, 0, 0, 0x0002 | 0x0001 | 0x0004 | 0x0020)
        except Exception:
            pass

    def _apply_rect(self, x, y, w, h):
        x, y, w, h = int(x), int(y), int(w), int(h)
        self.top.geometry(f"{w}x{h}+{x}+{y}")
        try:
            # 直接写窗口位置，避免只靠 geometry 时被系统按不可见边框弹回
            _user32.SetWindowPos(
                self._window_hwnd(), 0, x, y, w, h, 0x0004 | 0x0010)
        except Exception:
            pass

    def _move_inside(self, x, y, anchor_x, anchor_y):
        w = max(self.top.winfo_width(), 160)
        h = max(self.top.winfo_height(), 80)
        rect = clamp_to_work_area(x, y, w, h, anchor_x, anchor_y)
        self._placed = rect
        self._apply_rect(*rect)
        self.app.schedule_save()
        return rect

    def _reapply_placed(self, rect, token):
        if token != self._place_token or not rect:
            return
        try:
            if not self.top.winfo_exists():
                return
        except tk.TclError:
            return
        self._apply_rect(*rect)

    def _collapsed_dock(self):
        return bool(self.dock_edge) and bool(self._dock_area) and not self._dock_open

    def _popup_blocking_dock(self):
        """菜单还开着时不要把便签缩回去，否则弹层会悬在空处。"""
        pop = _POPUP
        if pop is not None:
            try:
                if pop.winfo_exists() and pop.winfo_viewable():
                    return True
            except tk.TclError:
                pass
        try:
            for child in self.top.winfo_children():
                if child.winfo_class() == "Toplevel" and child.winfo_viewable():
                    return True
        except tk.TclError:
            pass
        return False

    def _adopt_offscreen_dock(self):
        """窗口大部分已经在屏幕外时，把它当成贴边便签，移上去才能再弹出。"""
        if self.dock_edge in ("left", "right", "top", "bottom") and self._dock_area:
            return False
        try:
            x, y = self.top.winfo_x(), self.top.winfo_y()
            w = max(self.top.winfo_width(), 160)
            h = max(self.top.winfo_height(), 80)
        except tk.TclError:
            return False
        area = _monitor_work_area(x + w / 2, y + h / 2)
        if not area:
            return False
        left, top, right, bottom = area
        hidden = {
            "left": max(0, left - x),
            "right": max(0, (x + w) - right),
            "top": max(0, top - y),
            "bottom": max(0, (y + h) - bottom),
        }
        edge = max(hidden, key=hidden.get)
        span = h if edge in ("top", "bottom") else w
        if hidden[edge] < span * 0.45:
            return False
        if edge == "top" and y + h < top - 2:
            return False
        if edge == "bottom" and y > bottom + 2:
            return False
        if edge == "left" and x + w < left - 2:
            return False
        if edge == "right" and x > right + 2:
            return False
        if not _is_outer_edge(area, edge):
            return False
        self.dock_edge = edge
        self._dock_area = area
        self._dock_pos = y if edge in ("left", "right") else x
        return True

    def _ensure_visible(self):
        if self.dock_edge and self._dock_area:
            return
        self.top.update_idletasks()
        x, y = self.top.winfo_x(), self.top.winfo_y()
        w, h = self.top.winfo_width(), self.top.winfo_height()
        x, y, w, h = clamp_to_work_area(x, y, w, h)
        self._apply_rect(x, y, w, h)

    def _cancel_dock_anim(self):
        if self._dock_anim:
            try:
                self.top.after_cancel(self._dock_anim)
            except tk.TclError:
                pass
            self._dock_anim = None

    def _clear_dock(self):
        self.dock_edge = None
        self._dock_pos = None
        self._dock_area = None
        self._dock_open = False
        self._dock_suppress_until_leave = False
        self._dock_seen = True
        self._leave_ticks = 0

    def _restore_dock(self):
        if self.dock_edge not in ("left", "right", "top", "bottom"):
            self.dock_edge = None
            return
        x, y = self.top.winfo_x(), self.top.winfo_y()
        w, h = self.top.winfo_width(), self.top.winfo_height()
        area = _monitor_work_area(x + w / 2, y + h / 2)
        if not area or not _is_outer_edge(area, self.dock_edge):
            self._clear_dock()
            return
        self._dock_area = area
        if self._dock_pos is None:
            self._dock_pos = y if self.dock_edge in ("left", "right") else x
        # 重新打开时先完整显示。若一启动就收成边缘细条，内容会看不见，像记录丢了。
        # 鼠标移上这条便签再离开后，才恢复自动收起。
        self._dock_open = True
        self._dock_seen = False
        self._apply_rect(*self._open_rect())

    def _open_rect(self):
        area = self._dock_area
        w = max(self.top.winfo_width(), 160)
        h = max(self.top.winfo_height(), 80)
        if not area:
            return self.top.winfo_x(), self.top.winfo_y(), w, h
        left, top, right, bottom = area
        if self.dock_edge in ("left", "right"):
            y = max(top, min(int(self._dock_pos), bottom - h))
            x = left if self.dock_edge == "left" else right - w
        else:
            x = max(left, min(int(self._dock_pos), right - w))
            y = top if self.dock_edge == "top" else bottom - h
        return int(x), int(y), int(w), int(h)

    def _collapsed_rect(self):
        x, y, w, h = self._open_rect()
        left, top, right, bottom = self._dock_area
        if self.dock_edge == "left":
            x = left - w + DOCK_PEEK
        elif self.dock_edge == "right":
            x = right - DOCK_PEEK
        elif self.dock_edge == "top":
            y = top - h + DOCK_PEEK_TOP
        else:
            y = bottom - DOCK_PEEK
        return int(x), int(y), int(w), int(h)

    def _maybe_dock(self, rect, anchor_x, anchor_y):
        """松手时若贴在屏幕最外缘，就滑出去只留一条。"""
        x, y, w, h = rect
        area = _monitor_work_area(anchor_x, anchor_y)
        if not area:
            return False
        left, top, right, bottom = area
        gaps = {
            "left": x - left,
            "right": right - (x + w),
            "top": y - top,
            "bottom": bottom - (y + h),
        }
        candidates = [
            edge for edge, gap in gaps.items()
            if -6 <= gap <= DOCK_TRIGGER and _is_outer_edge(area, edge)
        ]
        if not candidates:
            return False
        edge = min(candidates, key=lambda item: (gaps[item], item in ("top", "bottom")))
        self.dock_edge = edge
        self._dock_area = area
        self._dock_pos = y if edge in ("left", "right") else x
        self._dock_seen = True
        self._leave_ticks = 0
        self._slide(self._collapsed_rect(), opened=False, suppress_until_leave=True)
        return True

    def _slide(self, target, opened, suppress_until_leave=False):
        self._cancel_dock_anim()
        tx, ty, tw, th = (int(v) for v in target)
        sx, sy = self.top.winfo_x(), self.top.winfo_y()
        if abs(sx - tx) <= 1 and abs(sy - ty) <= 1:
            self._apply_rect(tx, ty, tw, th)
            self._dock_open = opened
            self._dock_suppress_until_leave = suppress_until_leave
            self._refresh_corners_later()
            self.app.schedule_save()
            return
        self._place_token += 1
        token = self._place_token
        steps = 8

        def step(i, token=token):
            if token != self._place_token:
                return
            t = i / steps
            t = 1 - (1 - t) ** 3
            x = int(round(sx + (tx - sx) * t))
            y = int(round(sy + (ty - sy) * t))
            self._apply_rect(x, y, tw, th)
            if i >= steps:
                self._dock_anim = None
                self._dock_open = opened
                self._dock_suppress_until_leave = suppress_until_leave
                self._refresh_corners_later()
                self.app.schedule_save()
                return
            self._dock_anim = self.top.after(16, lambda i=i: step(i + 1))

        if not opened:
            pass
        else:
            self.top.lift()
        step(1)

    def _pointer_hits(self, px, py):
        if self._dock_open:
            x, y, w, h = self._open_rect()
            return (x - 8 <= px <= x + w + 8) and (y - 8 <= py <= y + h + 8)
        left, top, right, bottom = self._dock_area
        ox, oy, ow, oh = self._open_rect()
        if self.dock_edge == "left":
            return px <= left + DOCK_HOVER and oy <= py <= oy + oh
        if self.dock_edge == "right":
            return px >= right - DOCK_HOVER and oy <= py <= oy + oh
        if self.dock_edge == "top":
            return py <= top + DOCK_HOVER_TOP and ox <= px <= ox + ow
        return py >= bottom - DOCK_HOVER and ox <= px <= ox + ow

    def _hold_collapsed(self):
        if not self.dock_edge or self._dock_open or not self._dock_area:
            return
        rect = self._collapsed_rect()
        if (self.top.winfo_x(), self.top.winfo_y()) != (rect[0], rect[1]):
            self._apply_rect(*rect)

    def on_pointer(self, px, py):
        if not self.dock_edge or not self._dock_area or self._dragging or self._dock_anim:
            return
        try:
            if not self.top.winfo_viewable():
                return
        except tk.TclError:
            return
        if self._popup_blocking_dock():
            self._leave_ticks = 0
            if not self._dock_open:
                self._slide(self._open_rect(), opened=True)
            return
        hit = self._pointer_hits(px, py)
        if not self._dock_seen:
            if self._dock_wait_leave:
                if not hit:
                    self._dock_wait_leave = False
                return
            if hit:
                self._dock_seen = True
            return
        if self._dock_suppress_until_leave:
            if not hit:
                self._dock_suppress_until_leave = False
            else:
                self._hold_collapsed()
            return
        if hit and not self._dock_open:
            self._leave_ticks = 0
            self._slide(self._open_rect(), opened=True)
            return
        if not hit and self._dock_open:
            self._leave_ticks += 1
            if self._leave_ticks >= 8:
                self._leave_ticks = 0
                self._slide(self._collapsed_rect(), opened=False)
            return
        self._leave_ticks = 0
        if not self._dock_open:
            self._hold_collapsed()

    def dismiss(self):
        """点 ✕ 只收起窗口，文字留在便签记录里，下次还能打开。"""
        close_popup()
        self._close_colors()
        self._close_due()
        self.hidden = True
        self.hide()
        try:
            self._snapshot = self.to_dict()
        except Exception:
            pass
        self.app.save_data()
        self.app.refresh_records()

    def delete_note(self, confirm=True):
        if confirm and not ask_confirm(
            self.top,
            "删除便签",
            f"把「{self.preview()}」放进回收站？之后还可以从便签记录里恢复。",
            ok_text="删除",
            danger=True,
        ):
            return
        close_popup()
        self._close_due()
        self.app.trash_note(self)
        try:
            self.top.destroy()
        except tk.TclError:
            pass

    def hide(self):
        self.top.withdraw()

    def show(self):
        self.hidden = False
        self.top.deiconify()
        self._show_native()
        self.top.lift()
        if self.dock_edge and self._dock_area:
            self._dock_seen = False
            self._dock_open = True
            self._cancel_dock_anim()
            self._apply_rect(*self._open_rect())
        self.app.schedule_save()

    def pop_out(self):
        """把贴边收起的便签滑出来。鼠标还没移上去之前，不会立刻再缩回去。"""
        try:
            if not self.top.winfo_exists():
                return False
        except tk.TclError:
            return False
        if self.dock_edge not in ("left", "right", "top", "bottom"):
            return False
        if not self._dock_area:
            self._restore_dock()
        if not self._dock_area:
            return False
        self.hidden = False
        self.top.deiconify()
        self._show_native()
        self._dock_seen = False
        self._dock_wait_leave = True
        self._dock_suppress_until_leave = False
        self._leave_ticks = 0
        self._slide(self._open_rect(), opened=True)
        return True

    def full_text(self):
        try:
            return self.text.get("1.0", "end-1c")
        except tk.TclError:
            return (self._snapshot or {}).get("text", "")

    def preview(self):
        title = title_from_text(self.full_text())
        if title == "（空白便签）" and self._widget_has_image():
            return "图片"
        return title

    def _checklist_counts(self):
        return checklist_counts(self.full_text())

    def _next_reminder(self):
        upcoming = []
        for item in self.reminders:
            try:
                upcoming.append(datetime.datetime.strptime(item["at"], "%Y-%m-%dT%H:%M"))
            except (KeyError, TypeError, ValueError):
                continue
        return min(upcoming) if upcoming else None

    def _update_status(self):
        parts = []
        if self.locked:
            parts.append("已锁定")
        if self.checklist_mode:
            done, total = self._checklist_counts()
            if total:
                parts.append(f"完成 {done}/{total}")
        nxt = self._next_reminder()
        if nxt:
            parts.append(nxt.strftime("提醒 %m/%d %H:%M"))
        try:
            self.handle.configure(text="   ·   ".join(parts))
        except tk.TclError:
            pass

    def _ask_reminder(self, line_text):
        body = line_body(line_text)
        if not body:
            return
        close_popup()
        now = datetime.datetime.now()
        later = now + datetime.timedelta(hours=1)
        for item in self.reminders:
            if item.get("text") == body:
                try:
                    later = datetime.datetime.strptime(item["at"], "%Y-%m-%dT%H:%M")
                except (TypeError, ValueError):
                    pass
                break
        dlg = open_round_top(self.top)
        sheet = tk.Frame(dlg, bg=PAPER, highlightthickness=0, bd=0)
        sheet.pack(fill="both", expand=True)
        head = tk.Frame(sheet, bg=PAPER, height=52)
        head.pack(fill="x")
        head.pack_propagate(False)
        title = tk.Label(head, text="提醒", bg=PAPER, fg=INK,
                         font=("Microsoft YaHei UI", 16, "bold"), cursor="fleur")
        title.pack(side="left", padx=22)
        close_disc(head, dlg.destroy).pack(side="right", padx=(0, 20), pady=11)
        bind_drag(dlg, head, title)
        tk.Label(sheet, text=clip_text(body, 22), bg=PAPER, fg=MUTED,
                 font=("Microsoft YaHei UI", 11)).pack(anchor="w", padx=22, pady=(0, 8))

        chips = tk.Frame(sheet, bg=PAPER)
        chips.pack(fill="x", padx=16, pady=(0, 8))
        fields = []

        def fill(when):
            values = (when.month, when.day, when.hour, when.minute)
            for entry, value in zip(fields, values):
                entry.delete(0, "end")
                entry.insert(0, f"{value:02d}")
            refresh_preview()

        def soon():
            fill(datetime.datetime.now() + datetime.timedelta(hours=1))

        def tonight():
            moment = datetime.datetime.now().replace(hour=20, minute=0, second=0, microsecond=0)
            if moment <= datetime.datetime.now():
                moment += datetime.timedelta(days=1)
            fill(moment)

        def morning():
            moment = datetime.datetime.now().replace(hour=9, minute=0, second=0, microsecond=0)
            moment += datetime.timedelta(days=1)
            fill(moment)

        for caption, action in (("1 小时后", soon), ("今晚", tonight), ("明早", morning)):
            ui_button(chips, caption, action, "ghost").pack(side="left", expand=True, fill="x", padx=4)

        row = tk.Frame(sheet, bg=PAPER)
        row.pack(padx=16, pady=(4, 0))
        for caption, value in (
            ("月", later.month), ("日", later.day), ("时", later.hour), ("分", later.minute),
        ):
            cell = tk.Frame(row, bg=PAPER)
            cell.pack(side="left", padx=6)
            tk.Label(cell, text=caption, bg=PAPER, fg=MUTED,
                     font=("Microsoft YaHei UI", 9)).pack()
            holder = tk.Canvas(cell, width=64, height=36, bg=PAPER, highlightthickness=0, bd=0)
            holder.pack(pady=(4, 0))
            paint_pill(holder, 1, 1, 63, 35, WHITE, LINE)
            entry = tk.Entry(holder, font=("Microsoft YaHei UI", 14), bg=WHITE, fg=INK,
                             bd=0, highlightthickness=0, justify="center", insertbackground=INK)
            entry.insert(0, f"{value:02d}")
            entry.place(x=8, y=6, width=48, height=24)
            fields.append(entry)

        preview = tk.Label(sheet, text="", bg=PAPER, fg=INK, font=("Microsoft YaHei UI", 11))
        preview.pack(anchor="w", padx=24, pady=(12, 0))

        def resolve():
            moment = datetime.datetime(
                datetime.datetime.now().year,
                int(fields[0].get()),
                int(fields[1].get()),
                int(fields[2].get()),
                int(fields[3].get()),
            )
            if moment <= datetime.datetime.now():
                moment = moment.replace(year=moment.year + 1)
            return moment

        def refresh_preview(_event=None):
            try:
                when = resolve()
            except (ValueError, TypeError):
                preview.configure(text="日期或时间还不对", fg="#FF3B30")
                return
            preview.configure(text=when.strftime("将在 %Y/%m/%d  %H:%M 提醒"), fg=INK)

        for entry in fields:
            entry.bind("<KeyRelease>", refresh_preview)
        refresh_preview()

        def ok():
            try:
                when = resolve()
            except (ValueError, TypeError):
                preview.configure(text="日期或时间还不对", fg="#FF3B30")
                return
            if when <= datetime.datetime.now():
                preview.configure(text="请选一个还没到的时间", fg="#FF3B30")
                return
            self.reminders = [item for item in self.reminders if item.get("text") != body]
            self.reminders.append({"text": body, "at": when.strftime("%Y-%m-%dT%H:%M")})
            self._update_status()
            self.app.schedule_save()
            dlg.destroy()

        buttons = tk.Frame(sheet, bg=PAPER)
        buttons.pack(fill="x", padx=20, pady=(14, 18))
        ui_button(buttons, "确定", ok, "primary").pack(side="left", expand=True, fill="x", padx=(0, 6))
        ui_button(buttons, "取消", dlg.destroy, "ghost").pack(side="left", expand=True, fill="x", padx=(6, 0))
        mount_round_corners(dlg, PAPER, 18)
        fit_sheet(
            dlg, sheet,
            self.top.winfo_rootx() + 24,
            self.top.winfo_rooty() + 40,
            360, minimum=280,
        )
        dlg.grab_set()
        dlg.focus_force()
        fields[0].focus_set()

    def _clear_reminder(self, line_text):
        body = line_body(line_text)
        self.reminders = [item for item in self.reminders if item.get("text") != body]
        self._update_status()
        self.app.schedule_save()

    def pop_due_reminders(self, now):
        due = []
        keep = []
        for item in self.reminders:
            try:
                at = datetime.datetime.strptime(item["at"], "%Y-%m-%dT%H:%M")
            except (KeyError, TypeError, ValueError):
                keep.append(item)
                continue
            if at <= now:
                due.append(item)
            else:
                keep.append(item)
        if not due:
            return False
        self.reminders = keep
        self._update_status()
        if self.dock_edge and self._dock_area and not self._dock_open:
            self.pop_out()
        else:
            self.show()
        try:
            winsound.MessageBeep(winsound.MB_ICONEXCLAMATION)
        except Exception:
            pass
        self._announce_due(due)
        return True

    def _close_due(self):
        card = getattr(self, "_due_card", None)
        self._due_card = None
        if card is not None:
            try:
                card.destroy()
            except tk.TclError:
                pass

    def _announce_due(self, due):
        self._close_due()
        lines = [item.get("text") or "" for item in due if item.get("text")]
        if not lines:
            return
        card = open_round_top(self.top)
        self._due_card = card
        sheet = tk.Frame(card, bg=PAPER, highlightthickness=0, bd=0)
        sheet.pack(fill="both", expand=True)
        tk.Label(sheet, text="到时间了", bg=PAPER, fg=INK,
                 font=("Microsoft YaHei UI", 15, "bold")).pack(anchor="w", padx=20, pady=(16, 6))
        for line in lines[:4]:
            tk.Label(sheet, text=line, bg=PAPER, fg=MUTED, justify="left", anchor="w",
                     wraplength=260, font=("Microsoft YaHei UI", 11)).pack(anchor="w", padx=20, pady=1)
        if len(lines) > 4:
            tk.Label(sheet, text=f"还有 {len(lines) - 4} 条", bg=PAPER, fg=MUTED,
                     font=("Microsoft YaHei UI", 10)).pack(anchor="w", padx=20, pady=(2, 0))
        ui_button(sheet, "知道了", self._close_due, "primary").pack(fill="x", padx=20, pady=(12, 18))
        mount_round_corners(card, PAPER, 18)
        try:
            x = self.top.winfo_rootx() + 16
            y = self.top.winfo_rooty() + 52
        except tk.TclError:
            x, y = 80, 80
        fit_sheet(card, sheet, x, y, 320, minimum=150)
        card.bind("<Escape>", lambda _e: self._close_due())

    # ==================== 页签 ====================

    def _page(self, page_id):
        for page in self.pages:
            if page["id"] == page_id:
                return page
        return None

    def _fresh_title(self):
        taken = {page["title"] for page in self.pages}
        number = 2
        while f"待办{number}" in taken:
            number += 1
        return f"待办{number}"

    def _build_tab_bar(self, parent):
        self.tab_bar = tk.Frame(parent, bg=self.color, height=PAGE_BAR, highlightthickness=0, bd=0)
        self.tab_bar.pack(fill="x", side="top")
        self.tab_bar.pack_propagate(False)

        self._tab_add = tk.Canvas(
            self.tab_bar, width=28, height=28, bg=self.color,
            highlightthickness=0, bd=0, cursor="hand2",
        )
        self._tab_add.pack(side="right", padx=(2, BAR_EDGE), pady=3)
        self._tab_add.bind("<Enter>", lambda _e: self._paint_tab_add(True), add="+")
        self._tab_add.bind("<Leave>", lambda _e: self._paint_tab_add(False), add="+")
        ToolTip(self._tab_add, "新页签")
        self._tab_add.bind("<Button-1>", self._on_add_page, add="+")

        self._tab_canvas = tk.Canvas(
            self.tab_bar, height=PAGE_BAR, bg=self.color,
            highlightthickness=0, bd=0,
        )
        self._tab_canvas.pack(side="left", fill="both", expand=True)
        self._tab_holder = tk.Frame(self._tab_canvas, bg=self.color, highlightthickness=0, bd=0)
        self._tab_window = self._tab_canvas.create_window((0, 0), window=self._tab_holder, anchor="nw")
        self._tab_holder.bind("<Configure>", self._sync_tab_scroll)
        self._tab_canvas.bind("<Configure>", lambda _e: self._reveal_active_tab(), add="+")
        self._tab_canvas.bind("<MouseWheel>", self._on_tab_wheel, add="+")
        self.tab_bar.bind("<MouseWheel>", self._on_tab_wheel, add="+")

        self._tab_line = tk.Frame(parent, bg=self._tab_line_color(), height=1, highlightthickness=0, bd=0)
        self._tab_line.pack(fill="x", side="top")
        self._tab_line.pack_propagate(False)

    def _tab_line_color(self):
        if self._text_color == INK:
            return shade(self.color, -0.08)
        return shade(self.color, 0.12)

    def _paint_tab_add(self, hover):
        if hover:
            paint_disc_icon(self._tab_add, "plus", BLUE, WHITE, self.color)
        else:
            fill = WHITE if self._text_color == INK else shade(self.color, 0.16)
            paint_disc_icon(self._tab_add, "plus", fill, self._muted_color, self.color)

    def _paint_page_chip(self, canvas):
        try:
            if not int(canvas.winfo_exists()):
                return
            width = int(float(canvas["width"]))
            height = int(float(canvas["height"]))
        except (tk.TclError, TypeError, ValueError):
            return
        scale = 3
        image = Image.new("RGB", (width * scale, height * scale), _rgb(self.color))
        draw = ImageDraw.Draw(image)
        active = bool(canvas._active)
        hover = bool(canvas._hover) and not active
        if active or hover:
            if active and self._text_color == INK:
                fill = WHITE
                outline = shade(self.color, -0.14)
            elif active:
                fill = shade(self.color, 0.18)
                outline = shade(self.color, 0.26)
            else:
                fill = shade(self.color, 0.07 if self._text_color == INK else 0.1)
                outline = fill
            pad = scale
            draw.rounded_rectangle(
                (pad, pad, width * scale - pad - 1, height * scale - pad - 1),
                radius=12 * scale,
                fill=_rgb(fill),
                outline=_rgb(outline),
                width=scale,
            )
        _show_raster(canvas, image.resize((width, height), Image.Resampling.LANCZOS))
        fg = (INK if self._text_color == INK else WHITE) if active else self._muted_color
        canvas.create_text(
            width / 2, height / 2, text=canvas._caption, fill=fg,
            font=("Microsoft YaHei UI", 9),
        )
        canvas.configure(bg=self.color)

    def _paint_tabs(self):
        if getattr(self, "tab_bar", None) is None:
            return
        paper = self.color
        self.tab_bar.configure(bg=paper)
        self._tab_canvas.configure(bg=paper)
        self._tab_holder.configure(bg=paper)
        self._tab_line.configure(bg=self._tab_line_color())
        self._tab_add.configure(bg=paper)
        for child in self._tab_holder.winfo_children():
            child.destroy()
        self._tab_chips = {}
        face = tkfont.Font(family="Microsoft YaHei UI", size=9)
        for index, page in enumerate(self.pages):
            caption = tab_caption(page["title"])
            width = max(52, face.measure(caption) + 24)
            chip = tk.Canvas(
                self._tab_holder, width=width, height=PAGE_BAR - 8,
                bg=paper, highlightthickness=0, bd=0, cursor="hand2",
            )
            chip._caption = caption
            chip._active = page["id"] == self.active_page
            chip._hover = False
            chip.pack(side="left", padx=((BAR_EDGE if index == 0 else 0), 4), pady=4)
            self._paint_page_chip(chip)
            tip = page["title"] if page["title"] != caption else "双击重命名"
            ToolTip(chip, tip)
            page_id = page["id"]
            chip.bind("<Enter>", lambda _e, w=chip: self._hover_tab(w, True), add="+")
            chip.bind("<Leave>", lambda _e, w=chip: self._hover_tab(w, False), add="+")
            chip.bind("<Button-1>", lambda _e, pid=page_id: self._on_tab_click(pid), add="+")
            chip.bind("<Double-Button-1>", lambda _e, pid=page_id: self._on_tab_rename(pid), add="+")
            chip.bind("<Button-3>", lambda e, pid=page_id: self._on_tab_menu(pid, e), add="+")
            chip.bind("<MouseWheel>", self._on_tab_wheel, add="+")
            self._tab_chips[page_id] = chip
        self._paint_tab_add(False)
        try:
            self._tab_holder.update_idletasks()
        except tk.TclError:
            return
        self._sync_tab_scroll()
        self._reveal_active_tab()

    def _hover_tab(self, canvas, inside):
        try:
            if not int(canvas.winfo_exists()):
                return
        except tk.TclError:
            return
        canvas._hover = inside
        self._paint_page_chip(canvas)

    def _sync_tab_scroll(self, _event=None):
        try:
            box = self._tab_canvas.bbox("all")
            if box:
                self._tab_canvas.configure(scrollregion=box)
        except tk.TclError:
            pass

    def _reveal_active_tab(self):
        chip = self._tab_chips.get(self.active_page)
        if chip is None:
            return
        try:
            total = max(1, self._tab_holder.winfo_reqwidth())
            view = self._tab_canvas.winfo_width()
            if view <= 1 or total <= view:
                self._tab_canvas.xview_moveto(0)
                return
            x = chip.winfo_x()
            width = chip.winfo_width()
            left = self._tab_canvas.canvasx(0)
            if x < left:
                self._tab_canvas.xview_moveto(max(0, (x - 8) / total))
            elif x + width > left + view:
                self._tab_canvas.xview_moveto(min(1, (x + width + 8 - view) / total))
        except tk.TclError:
            return

    def _on_tab_wheel(self, event):
        self._tab_canvas.xview_scroll(-1 if event.delta > 0 else 1, "units")
        return "break"

    def _on_tab_click(self, page_id):
        if self._collapsed_dock():
            self.pop_out()
            return "break"
        self._hide_color_bar()
        try:
            self.top.lift()
        except tk.TclError:
            pass
        self._show_page(page_id)
        return "break"

    def _on_tab_rename(self, page_id):
        self._rename_page(page_id)
        return "break"

    def _on_tab_menu(self, page_id, event):
        rows = [("重命名", lambda pid=page_id: self._rename_page(pid), False)]
        if len(self.pages) > 1:
            rows.append(("删除", lambda pid=page_id: self._delete_page(pid), True))
        popup_menu(self.top, event.x_root, event.y_root, rows, width=168)
        return "break"

    def _on_add_page(self, _event=None):
        if self._collapsed_dock():
            self.pop_out()
            return "break"
        if self._add_locked:
            return "break"
        self._add_locked = True
        try:
            self._add_page(rename=True)
        finally:
            try:
                self.top.after(300, self._unlock_add)
            except tk.TclError:
                self._add_locked = False
        return "break"

    def _unlock_add(self):
        self._add_locked = False

    def _image_box_width(self):
        width = 0
        try:
            width = int(self.text.winfo_width())
        except tk.TclError:
            width = 0
        if width < 80:
            try:
                width = int(self.top.winfo_width()) - 56
            except tk.TclError:
                width = 320
        return max(80, width - 48)

    def _widget_has_image(self):
        return any(key == "image" for key, _value, _index in _dump_pieces(self.text))

    def _photo_for(self, image_id, width):
        source = self._image_sources.get(image_id)
        if source is None:
            source = load_saved_image(image_id)
            if source is None:
                return None
            self._image_sources[image_id] = source
        display = source
        if source.width > width:
            height = max(1, int(source.height * width / source.width))
            display = source.resize((width, height), Image.Resampling.LANCZOS)
        photo = ImageTk.PhotoImage(display)
        self._image_photos[image_id] = photo
        return photo

    def _embed_image(self, index, image_id):
        image_id = _safe_image_id(image_id)
        photo = self._photo_for(image_id, self._image_box_width()) if image_id else None
        if photo is None:
            return False
        try:
            self.text.image_create(index, image=photo, name=image_id, align="center", pady=4)
            return True
        except tk.TclError:
            name = "img" + uuid.uuid4().hex[:12]
            self._embed_owner[name] = image_id
            try:
                self.text.image_create(index, image=photo, name=name, align="center", pady=4)
            except tk.TclError:
                return False
            return True

    def _materialize_images(self, images):
        start = "1.0"
        for image_id in _copy_images(images):
            try:
                pos = self.text.search(IMAGE_MARK, start, stopindex="end")
            except tk.TclError:
                return
            if not pos:
                break
            if not self._photo_for(image_id, self._image_box_width()):
                start = f"{pos}+1c"
                continue
            self.text.delete(pos, f"{pos}+1c")
            self._embed_image(pos, image_id)
            start = f"{pos}+1c"
        self._shown_image_width = self._image_box_width()

    def _schedule_image_scale(self, _event=None):
        if self._image_resize_job:
            try:
                self.top.after_cancel(self._image_resize_job)
            except tk.TclError:
                pass
        try:
            self._image_resize_job = self.top.after(80, self._apply_image_scale)
        except tk.TclError:
            self._image_resize_job = None

    def _apply_image_scale(self):
        self._image_resize_job = None
        width = self._image_box_width()
        if abs(width - self._shown_image_width) < 12:
            return
        names = []
        for key, value, _index in _dump_pieces(self.text):
            if key == "image":
                names.append(value)
        self._shown_image_width = width
        for name in names:
            image_id = name if _safe_image_id(name) else self._embed_owner.get(name, "")
            photo = self._photo_for(image_id, width) if image_id else None
            if photo is None:
                continue
            try:
                self.text.image_configure(name, image=photo)
            except tk.TclError:
                pass

    def _export_content(self):
        parts = []
        images = []
        for key, value, _index in _dump_pieces(self.text):
            if key == "text":
                parts.append(value)
            elif key == "image":
                image_id = value if _safe_image_id(value) else self._embed_owner.get(value, "")
                if not image_id:
                    continue
                parts.append(IMAGE_MARK)
                images.append(image_id)
        return "".join(parts), images

    def _line_has_image(self, line):
        try:
            dumped = self.text.dump(f"{line}.0", f"{line}.end", image=True)
        except tk.TclError:
            return False
        if dumped and isinstance(dumped[0], str):
            return "image" in dumped[0::3]
        return any(item[0] == "image" for item in dumped)

    def _insert_saved_image(self, image_id):
        line = self.text.index("insert").split(".")[0]
        line_text = self.text.get(f"{line}.0", f"{line}.end")
        busy = bool(line_body(line_text)) or self._line_has_image(line)
        if self.checklist_mode:
            if busy:
                self.text.mark_set("insert", f"{line}.end")
                self.text.insert("insert", "\n☐  ")
            elif not checkbox_prefix(line_text):
                self.text.insert(f"{line}.0", "☐  ")
                self.text.mark_set("insert", f"{line}.end")
            else:
                self.text.mark_set("insert", f"{line}.end")
        elif busy or line_text.strip():
            self.text.mark_set("insert", f"{line}.end")
            self.text.insert("insert", "\n")
        else:
            self.text.mark_set("insert", f"{line}.end")
        at = self.text.index("insert")
        if not self._embed_image(at, image_id):
            return
        rest = self.text.index(f"{at}+1c")
        following = ""
        try:
            following = self.text.get(rest, f"{rest}+1c")
        except tk.TclError:
            following = ""
        if following != "\n":
            self.text.insert(rest, "\n")
        try:
            self.text.mark_set("insert", f"{at} lineend")
        except tk.TclError:
            self.text.mark_set("insert", "end-1c")
        self.text.see("insert")

    def _paste_images(self, images):
        try:
            self.text.delete("sel.first", "sel.last")
        except tk.TclError:
            pass
        placed = False
        for image in images:
            try:
                image_id = save_pasted_image(image)
            except Exception:
                continue
            self._insert_saved_image(image_id)
            placed = True
        if not placed:
            return False
        if self.checklist_mode:
            self._apply_checked_tags()
        else:
            self._update_status()
        self._sync_placeholder()
        self._schedule_markdown()
        try:
            self.text.focus_set()
        except tk.TclError:
            pass
        self.app.schedule_save()
        return True

    def _on_paste(self, _event=None):
        self._schedule_markdown()
        pasted = clipboard_image()
        if pasted is None:
            return
        if self._collapsed_dock():
            self.pop_out()
        self._hide_color_bar()
        images = pasted if isinstance(pasted, list) else [pasted]
        self._paste_images(images)
        return "break"

    def _paste_from_menu(self):
        if self._on_paste() == "break":
            return
        try:
            self.text.focus_set()
            self.text.event_generate("<<Paste>>")
        except tk.TclError:
            pass

    def _capture_active_page(self):
        page = self._page(self.active_page)
        try:
            text, images = self._export_content()
            colors = self._export_font_colors()
            styles = self._export_font_styles()
        except tk.TclError:
            if page is None:
                return "", []
            return page.get("text") or "", list(page.get("font_colors") or [])
        if page is not None:
            page["text"] = text
            page["images"] = images
            page["font_colors"] = colors
            page["font_styles"] = styles
        return text, colors

    def _pages_payload(self):
        payload = []
        for page in self.pages:
            payload.append({
                "id": page["id"],
                "title": page.get("title") or "待办",
                "text": page.get("text") or "",
                "font_colors": [dict(item) for item in (page.get("font_colors") or [])],
                "font_styles": [dict(item) for item in (page.get("font_styles") or [])],
                "images": list(page.get("images") or []),
            })
        return payload

    def _replace_text(self, body):
        self.text.configure(undo=False)
        try:
            self.text.delete("1.0", "end")
            for name in list(self.text.tag_names()):
                if str(name).startswith(("ink_", "checklist_hang_", "style_")):
                    self.text.tag_delete(name)
            self.text.tag_remove("checked", "1.0", "end")
            self.text.tag_remove("checkbox_unchecked", "1.0", "end")
            self.text.tag_remove("checkbox_checked", "1.0", "end")
            if body:
                self.text.insert("1.0", body)
            self.text.edit_reset()
        finally:
            self.text.configure(undo=True)

    def _present_page(self, page, focus=False):
        self._hide_color_bar()
        self._replace_text(page.get("text") or "")
        self._restore_font_colors(page.get("font_colors"))
        self._restore_font_styles(page.get("font_styles"))
        self._materialize_images(page.get("images"))
        if self.checklist_mode:
            self._enter_checklist_mode()
            self._apply_checked_tags()
        else:
            self._exit_checklist_mode()
            self._update_status()
        self._sync_placeholder()
        self._apply_markdown()
        self._paint_tabs()
        if focus:
            try:
                self.text.focus_set()
                self.text.mark_set("insert", "end-1c")
                self.text.see("insert")
            except tk.TclError:
                pass

    def _show_page(self, page_id):
        if page_id == self.active_page:
            return
        page = self._page(page_id)
        if page is None:
            return
        self._hide_color_bar()
        self._capture_active_page()
        self.active_page = page_id
        self._present_page(page, focus=True)
        self.app.schedule_save()

    def _add_page(self, rename=False):
        self._hide_color_bar()
        self._capture_active_page()
        page = {
            "id": str(uuid.uuid4()),
            "title": self._fresh_title(),
            "text": "☐  " if self.checklist_mode else "",
            "font_colors": [],
            "images": [],
        }
        self.pages.append(page)
        self.active_page = page["id"]
        self._present_page(page, focus=not rename)
        self.app.schedule_save()
        if rename:
            self._rename_page(page["id"])
            try:
                self.text.focus_set()
            except tk.TclError:
                pass

    def _page_text(self, page):
        if page["id"] == self.active_page:
            try:
                return self.text.get("1.0", "end-1c")
            except tk.TclError:
                pass
        return page.get("text") or ""

    def _page_has_content(self, page):
        images = list(page.get("images") or [])
        if page["id"] == self.active_page:
            try:
                text, images = self._export_content()
            except tk.TclError:
                text = page.get("text") or ""
        else:
            text = page.get("text") or ""
        if images:
            return True
        return any(line_body(line).replace(IMAGE_MARK, "").strip() for line in text.splitlines())

    def _delete_page(self, page_id):
        if len(self.pages) <= 1:
            return
        page = self._page(page_id)
        if page is None:
            return
        if self._page_has_content(page):
            if not ask_confirm(
                self.top,
                "删除页签",
                f"「{page['title']}」里的待办会一起删掉。",
                ok_text="删除",
                danger=True,
            ):
                return
        self._remove_page(page_id)

    def _remove_page(self, page_id):
        page = self._page(page_id)
        if page is None or len(self.pages) <= 1:
            return
        index = self.pages.index(page)
        was_active = self.active_page == page_id
        self.pages.remove(page)
        if was_active:
            neighbor = self.pages[min(index, len(self.pages) - 1)]
            self.active_page = neighbor["id"]
            self._present_page(neighbor, focus=True)
        else:
            self._paint_tabs()
        self.app.schedule_save()

    def _rename_page(self, page_id):
        page = self._page(page_id)
        if page is None:
            return
        global _MODAL_DEPTH
        top = open_round_top(self.top)
        sheet = tk.Frame(top, bg=PAPER, highlightthickness=0, bd=0)
        sheet.pack(fill="both", expand=True)
        tk.Label(
            sheet, text="页签名称", bg=PAPER, fg=INK,
            font=("Microsoft YaHei UI", 15, "bold"),
        ).pack(anchor="w", padx=22, pady=(18, 10))
        box = tk.Frame(sheet, bg=WHITE, highlightthickness=1, highlightbackground=LINE)
        box.pack(fill="x", padx=22)
        entry = tk.Entry(
            box, font=("Microsoft YaHei UI", 12), bg=WHITE, fg=INK,
            bd=0, highlightthickness=0, insertbackground=INK,
        )
        entry.pack(fill="x", padx=12, pady=8)
        entry.insert(0, page["title"])
        entry.select_range(0, "end")
        entry.icursor("end")
        buttons = tk.Frame(sheet, bg=PAPER)
        buttons.pack(fill="x", padx=18, pady=(16, 18))

        def close():
            top.destroy()

        def ok(_event=None):
            title = entry.get().strip() or page["title"] or "待办"
            page["title"] = title[:12]
            self._paint_tabs()
            self._update_status()
            self.app.schedule_save()
            close()

        ui_button(buttons, "取消", close, "ghost").pack(side="left", expand=True, fill="x", padx=(0, 6))
        ui_button(buttons, "确定", ok, "primary").pack(side="left", expand=True, fill="x", padx=(6, 0))
        mount_round_corners(top, PAPER, 18)
        width = 320
        try:
            if self.top.winfo_viewable():
                x = self.top.winfo_rootx() + max(0, (self.top.winfo_width() - width) // 2)
                y = self.top.winfo_rooty() + 48
            else:
                raise tk.TclError
        except tk.TclError:
            x = (top.winfo_screenwidth() - width) // 2
            y = (top.winfo_screenheight() - 180) // 2
        fit_sheet(top, sheet, x, y, width, minimum=168)
        top.protocol("WM_DELETE_WINDOW", close)
        top.bind("<Return>", ok)
        top.bind("<Escape>", lambda _e: close())
        _MODAL_DEPTH += 1
        try:
            try:
                top.grab_set()
            except tk.TclError:
                pass
            entry.focus_set()
            top.wait_window()
        finally:
            _MODAL_DEPTH -= 1

    def page_blob(self):
        self._capture_active_page()
        parts = []
        for page in self.pages:
            parts.append(page.get("title") or "")
            parts.append(page.get("text") or "")
        return "\n".join(parts)

    def _all_checklist_counts(self):
        self._capture_active_page()
        done = total = 0
        for page in self.pages:
            page_done, page_total = checklist_counts(page.get("text") or "")
            done += page_done
            total += page_total
        return done, total

    def to_dict(self):
        snap = self._snapshot or {}
        try:
            if self.dock_edge and self._dock_area:
                x, y, w, h = self._open_rect()
            else:
                x, y = self.top.winfo_x(), self.top.winfo_y()
                w, h = self.top.winfo_width(), self.top.winfo_height()
        except Exception:
            x = snap.get("x", 100)
            y = snap.get("y", 80)
            w = snap.get("width", 240)
            h = snap.get("height", 220)
        try:
            text, font_colors = self._capture_active_page()
            pages = self._pages_payload()
            active_page = self.active_page
        except Exception:
            text = snap.get("text", "")
            font_colors = list(snap.get("font_colors") or [])
            pages = list(snap.get("pages") or [])
            active_page = snap.get("active_page") or ""
        data = {
            "id": self.id,
            "x": int(x),
            "y": int(y),
            "width": int(w),
            "height": int(h),
            "color": self.color,
            "alpha": self.alpha,
            "pinned": self.pinned,
            "locked": self.locked,
            "checklist_mode": self.checklist_mode,
            "dock_edge": self.dock_edge,
            "dock_pos": self._dock_pos,
            "hidden": self.hidden,
            "text": text,
            "reminders": self.reminders,
            "font_colors": font_colors,
            "pages": pages,
            "active_page": active_page,
        }
        self._snapshot = data
        return data


# ==================== 设置对话框 ====================

class SettingsDialog:
    """设置窗口"""

    def __init__(self, app):
        self.app = app
        self.top = tk.Toplevel(app.root)
        self.top.withdraw()
        self.top.overrideredirect(True)
        self.top.attributes("-topmost", True)
        self.top.configure(bg=CHROMA, highlightthickness=0, bd=0)
        self.top.attributes("-transparentcolor", CHROMA)
        self.top.geometry("420x680")

        self.body = tk.Frame(self.top, bg=PAPER, highlightthickness=0, bd=0)
        self.body.pack(fill="both", expand=True)
        self._build()
        mount_round_corners(self.top, PAPER)
        self.top.deiconify()
        finish_round_window(self.top)
        self._fit_window()
        self.top.after(60, self._fit_window)
        self._bind_drag()
        self.top.grab_set()
        self.top.focus_force()

    def _fit_window(self):
        self._refresh_cards()
        self.top.update_idletasks()
        height = int(self.body.winfo_reqheight()) + 8
        screen_h = self.top.winfo_screenheight()
        screen_w = self.top.winfo_screenwidth()
        height = min(max(height, 480), max(480, screen_h - 32))
        x = max(8, (screen_w - 420) // 2)
        y = max(8, (screen_h - height) // 2)
        self.top.geometry(f"420x{height}+{x}+{y}")
        _show_top(self.top)

    def _bind_drag(self):
        self._drag = None

        def start(event):
            self._drag = (event.x_root - self.top.winfo_x(), event.y_root - self.top.winfo_y())

        def move(event):
            if not self._drag:
                return
            self.top.geometry(f"+{event.x_root - self._drag[0]}+{event.y_root - self._drag[1]}")

        for widget in (self.header, self.title_label):
            widget.bind("<Button-1>", start)
            widget.bind("<B1-Motion>", move)

    def _refresh_cards(self):
        self.top.update_idletasks()
        for card in getattr(self, "_cards", []):
            card._refresh_card()

    def _build(self):
        self._cards = []
        self.header = tk.Frame(self.body, bg=PAPER, height=56)
        self.header.pack(fill="x")
        self.header.pack_propagate(False)
        self.title_label = tk.Label(self.header, text="设置", bg=PAPER, fg=INK,
                                     font=("Microsoft YaHei UI", 18, "bold"), cursor="fleur")
        self.title_label.pack(side="left", padx=24)
        close_disc(self.header, self.top.destroy).pack(side="right", padx=(0, 24))

        tk.Label(self.body, text="颜色和透明度只影响之后新建的便签", bg=PAPER, fg=MUTED,
                 font=("Microsoft YaHei UI", 11)).pack(anchor="w", padx=24, pady=(0, 12))

        card, inner = make_card(self.body)
        card.pack(fill="x", padx=16, pady=(0, 10))
        self._cards.append(card)
        row = tk.Frame(inner, bg=WHITE)
        row.pack(fill="x")
        tk.Label(row, text="开机自动启动", bg=WHITE, fg=INK,
                 font=("Microsoft YaHei UI", 12)).pack(side="left")
        self.var_autostart = tk.BooleanVar(value=get_auto_start())
        Switch(row, self.var_autostart, bg=WHITE).pack(side="right")

        card, inner = make_card(self.body)
        card.pack(fill="x", padx=16, pady=(0, 10))
        self._cards.append(card)
        tk.Label(inner, text="新建便签的透明度", bg=WHITE, fg=INK,
                 font=("Microsoft YaHei UI", 12)).pack(anchor="w")
        alpha_row = tk.Frame(inner, bg=WHITE)
        alpha_row.pack(fill="x", pady=(6, 0))
        self.var_alpha = tk.DoubleVar(value=self.app.settings["default_alpha"])
        self.lbl_alpha = tk.Label(alpha_row, text=f"{self.var_alpha.get():.0%}", bg=WHITE, fg=MUTED,
                                   font=("Microsoft YaHei UI", 12), width=5)
        Slider(alpha_row, self.var_alpha, 0.15, 1.0, 0.05, length=220, bg=WHITE,
               command=lambda v: self.lbl_alpha.configure(text=f"{float(v):.0%}")).pack(
            side="left", fill="x", expand=True)
        self.lbl_alpha.pack(side="left", padx=(8, 0))

        card, inner = make_card(self.body)
        card.pack(fill="x", padx=16, pady=(0, 10))
        self._cards.append(card)
        tk.Label(inner, text="新建便签的颜色", bg=WHITE, fg=INK,
                 font=("Microsoft YaHei UI", 12)).pack(anchor="w", pady=(0, 8))
        cf = tk.Frame(inner, bg=WHITE)
        cf.pack(fill="x")
        self.sel_color = self.app.settings["default_color"]
        self.color_btns = []
        for c in NOTE_COLORS:
            dot = tk.Canvas(cf, width=32, height=32, bg=WHITE, highlightthickness=0, bd=0, cursor="hand2")
            dot.pack(side="left", padx=2)
            dot.bind("<Button-1>", lambda _e, col=c: self._pick_color(col) or "break")
            self.color_btns.append((dot, c))
        self._paint_swatches()

        card, inner = make_card(self.body)
        card.pack(fill="x", padx=16, pady=(0, 4))
        self._cards.append(card)
        tk.Label(inner, text="字体大小", bg=WHITE, fg=INK,
                 font=("Microsoft YaHei UI", 12)).pack(anchor="w")
        tk.Label(inner, text="会改到已经打开的便签", bg=WHITE, fg=MUTED,
                 font=("Microsoft YaHei UI", 9)).pack(anchor="w", pady=(1, 4))
        font_row = tk.Frame(inner, bg=WHITE)
        font_row.pack(fill="x")
        self.var_fontsize = tk.IntVar(value=self.app.settings["font_size"])
        tk.Label(font_row, textvariable=self.var_fontsize, bg=WHITE, fg=MUTED,
                 font=("Microsoft YaHei UI", 12), width=3).pack(side="right")
        Slider(font_row, self.var_fontsize, 8, 28, 1, length=220, bg=WHITE).pack(
            side="left", fill="x", expand=True, padx=(0, 8))

        bf = tk.Frame(self.body, bg=PAPER)
        bf.pack(fill="x", pady=(16, 18), padx=20)
        ui_button(bf, "取消", self.top.destroy, "ghost").pack(side="left", expand=True, fill="x", padx=(0, 6))
        ui_button(bf, "保存", self._save, "primary").pack(side="left", expand=True, fill="x", padx=(6, 0))
        self.top.update_idletasks()
        self._refresh_cards()

    def _paint_swatches(self):
        for dot, color in self.color_btns:
            paint_color_dot(dot, color, color == self.sel_color)

    def _pick_color(self, color):
        self.sel_color = color
        self._paint_swatches()

    def _save(self):
        self.app.settings["auto_start"] = self.var_autostart.get()
        self.app.settings["default_alpha"] = self.var_alpha.get()
        self.app.settings["default_color"] = self.sel_color
        self.app.settings["font_size"] = self.var_fontsize.get()
        set_auto_start(self.var_autostart.get())
        self.app.apply_settings()
        self.app.save_data()
        self.top.destroy()


# ==================== 便签记录 ====================

class RecordsDialog:
    """已保存的便签列表。关掉的便签从这里重新打开，删掉的可以在回收站恢复。"""

    def __init__(self, app):
        self.app = app
        self._rows = []
        self._row_widgets = []
        self._selected_index = None
        self._trash_mode = False
        self.top = tk.Toplevel(app.root)
        self.top.withdraw()
        self.top.overrideredirect(True)
        self.top.geometry("460x600")
        self.top.configure(bg=CHROMA, highlightthickness=0, bd=0)
        self.top.attributes("-topmost", True)
        self.top.attributes("-transparentcolor", CHROMA)
        self.body = tk.Frame(self.top, bg=PAPER, highlightthickness=0, bd=0)
        self.body.pack(fill="both", expand=True)

        header = tk.Frame(self.body, bg=PAPER, height=56)
        header.pack(fill="x")
        header.pack_propagate(False)
        self.heading = tk.Label(header, text="便签记录", bg=PAPER, fg=INK,
                                 font=("Microsoft YaHei UI", 18, "bold"), cursor="fleur")
        self.heading.pack(side="left", padx=24)
        close_disc(header, self._close).pack(side="right", padx=(0, 24))
        self._drag = None

        def drag_start(event):
            self._drag = (event.x_root - self.top.winfo_x(), event.y_root - self.top.winfo_y())

        def drag_move(event):
            if self._drag:
                self.top.geometry(f"+{event.x_root - self._drag[0]}+{event.y_root - self._drag[1]}")

        header.bind("<Button-1>", drag_start)
        header.bind("<B1-Motion>", drag_move)
        self.heading.bind("<Button-1>", drag_start)
        self.heading.bind("<B1-Motion>", drag_move)

        self.hint = tk.Label(self.body, text="", bg=PAPER, fg=MUTED,
                              font=("Microsoft YaHei UI", 11))
        self.hint.pack(anchor="w", padx=24, pady=(0, 12))

        self.query = tk.StringVar()
        search_host = tk.Canvas(self.body, height=40, bg=PAPER, highlightthickness=0, bd=0)
        search_host.pack(fill="x", padx=24, pady=(0, 12))
        self.search = tk.Entry(search_host, textvariable=self.query, font=("Microsoft YaHei UI", 12),
                               bg=WHITE, fg=INK, insertbackground=INK,
                               bd=0, highlightthickness=0)
        self.search.place(x=16, y=8, width=10, height=24)
        self.search_placeholder = tk.Label(
            search_host, text="搜索标题或内容", bg=WHITE, fg="#AEAEB2",
            font=("Microsoft YaHei UI", 12),
        )

        def sync_placeholder(_event=None):
            focused = False
            try:
                focused = self.top.focus_get() == self.search
            except tk.TclError:
                pass
            if self.query.get() or focused:
                self.search_placeholder.place_forget()
            else:
                self.search_placeholder.place(x=18, y=8)
                self.search_placeholder.tk.call("raise", self.search_placeholder._w)

        def layout_search(_event=None):
            width = search_host.winfo_width()
            if width < 40:
                return
            search_host.delete("pill")
            paint_pill(search_host, 0, 0, width, 40, WHITE, tag="pill")
            self.search.place(x=16, y=8, width=max(10, width - 32), height=24)
            self.search.tk.call("raise", self.search._w)
            sync_placeholder()

        search_host.bind("<Configure>", layout_search)
        self.search.bind("<FocusIn>", sync_placeholder)
        self.search.bind("<FocusOut>", sync_placeholder)
        self.search_placeholder.bind("<Button-1>", lambda _e: self.search.focus_set())
        self.query.trace_add("write", lambda *_: (sync_placeholder(), self.reload()))

        self.list_host = tk.Canvas(self.body, bg=PAPER, highlightthickness=0, bd=0)
        self.list_host.pack(fill="both", expand=True, padx=24, pady=(0, 14))
        self.scroller = tk.Canvas(self.list_host, bg=WHITE, highlightthickness=0, bd=0)
        self.row_holder = tk.Frame(self.scroller, bg=WHITE)
        self._list_window = self.scroller.create_window((0, 0), window=self.row_holder, anchor="nw")

        def layout_list(_event=None):
            width = self.list_host.winfo_width()
            height = self.list_host.winfo_height()
            if width < 40 or height < 40:
                return
            self.list_host.delete("card")
            draw_round_rect(self.list_host, 0, 0, width, height, 18, WHITE, tag="card")
            self.scroller.place(x=8, y=8, width=max(10, width - 16), height=max(10, height - 16))
            self.scroller.tk.call("raise", self.scroller._w)
            self.scroller.itemconfigure(self._list_window, width=max(10, width - 16))

        def hold_rows(_event=None):
            self.scroller.configure(scrollregion=self.scroller.bbox("all") or (0, 0, 0, 0))
            self.scroller.itemconfigure(self._list_window, width=max(10, self.scroller.winfo_width()))

        self.list_host.bind("<Configure>", layout_list)
        self.row_holder.bind("<Configure>", hold_rows)
        self.scroller.bind("<MouseWheel>", self._wheel)
        self.list_host.bind("<MouseWheel>", self._wheel)

        bar = tk.Frame(self.body, bg=PAPER)
        bar.pack(fill="x", padx=24, pady=(0, 22))
        self.btn_open = ui_button(bar, "打开", self.open_selected, "primary")
        self.btn_open.pack(side="left", expand=True, fill="x", padx=(0, 6))
        self.btn_new = ui_button(bar, "新建", self.app.new_note, "ghost")
        self.btn_new.pack(side="left", expand=True, fill="x", padx=(0, 6))
        self.btn_trash = ui_button(bar, "回收站", self.toggle_trash, "ghost")
        self.btn_trash.pack(side="left", expand=True, fill="x", padx=(0, 6))
        self.btn_delete = ui_button(bar, "删除", self.delete_selected, "danger")
        self.btn_delete.pack(side="left", expand=True, fill="x")

        self.reload()
        mount_round_corners(self.top, PAPER)
        self.top.update_idletasks()
        width, height = 460, 600
        x = (self.top.winfo_screenwidth() - width) // 2
        y = max(16, (self.top.winfo_screenheight() - height) // 2)
        self.top.geometry(f"{width}x{height}+{int(x)}+{int(y)}")
        self.top.deiconify()
        finish_round_window(self.top)
        self.top.focus_force()
        self.top.bind("<Escape>", self._on_escape)
        self.top.bind("<Up>", lambda _e: self._move(-1))
        self.top.bind("<Down>", lambda _e: self._move(1))
        self.top.bind("<Return>", self._on_return)
        self.top.bind("<Delete>", self._on_delete)

    def _close(self):
        close_popup()
        self.top.withdraw()

    def _on_escape(self, _event=None):
        if _POPUP is not None:
            close_popup()
            return "break"
        if self.query.get():
            self.query.set("")
            return "break"
        self._close()
        return "break"

    def _on_return(self, event):
        if event.widget == self.search:
            return
        self.open_selected()
        return "break"

    def _on_delete(self, event):
        if event.widget == self.search:
            return
        self.delete_selected()
        return "break"

    def _wheel(self, event):
        self.scroller.yview_scroll(int(-event.delta / 120), "units")
        return "break"

    def toggle_trash(self):
        self._trash_mode = not self._trash_mode
        self.heading.configure(text="回收站" if self._trash_mode else "便签记录")
        self.btn_trash.configure(text="返回记录" if self._trash_mode else "回收站")
        self.btn_open.configure(text="恢复" if self._trash_mode else "打开")
        self.btn_delete.configure(text="彻底删除" if self._trash_mode else "删除")
        self.btn_new.configure(state="disabled" if self._trash_mode else "normal")
        self.reload()

    def reload(self):
        query = self.query.get().strip().lower()
        previous = None
        if self._rows and self._selected_index is not None and 0 <= self._selected_index < len(self._rows):
            previous = self._rows[self._selected_index]
        first = 0
        try:
            first = self.scroller.yview()[0]
        except tk.TclError:
            first = 0
        for child in self.row_holder.winfo_children():
            child.destroy()
        self._rows = []
        self._row_widgets = []
        self._selected_index = None
        entries = []
        if self._trash_mode:
            for item in self.app.trash:
                note = item.get("note") or {}
                text = stored_note_blob(note)
                title = title_from_text(note.get("text") or "")
                if query and query not in text.lower() and query not in title.lower():
                    continue
                when = (item.get("deleted_at") or "")[:16].replace("T", " ")
                done, total = stored_checklist_counts(note)
                meta = f"删除于 {when}" if when else "已删除"
                if total:
                    meta += f"  ·  {done}/{total}"
                page_count = len([p for p in (note.get("pages") or []) if isinstance(p, dict)])
                if page_count > 1:
                    meta += f"  ·  {page_count} 页"
                entries.append((item, note.get("color") or "#FFF6A8", title, meta))
            empty = "没有匹配的记录" if query else "回收站是空的"
            self.hint.configure(text="可以恢复。彻底删除之后就找不回来了" if entries else empty)
        else:
            for note in self.app.notes:
                text = note.page_blob()
                title = note.preview()
                if query and query not in text.lower() and query not in title.lower():
                    continue
                done, total = note._all_checklist_counts()
                bits = ["已收起" if note.hidden else "在桌面上"]
                if total:
                    bits.append(f"{done}/{total}")
                if len(getattr(note, "pages", []) or []) > 1:
                    bits.append(f"{len(note.pages)} 页")
                nxt = note._next_reminder()
                if nxt:
                    bits.append(nxt.strftime("%m/%d %H:%M"))
                entries.append((note, note.color, title, "  ·  ".join(bits)))
            if entries:
                self.hint.configure(text=f"共 {len(entries)} 条。单击选中，双击打开，删除后进回收站")
            else:
                self.hint.configure(text="没有匹配的便签" if query else "还没有便签")
        if not entries:
            tk.Label(self.row_holder, text="没有内容", bg=WHITE, fg=MUTED,
                     font=("Microsoft YaHei UI", 12), pady=36).pack()
        for index, (item, color, title, meta) in enumerate(entries):
            self._rows.append(item)
            self._add_row(index, color, clip_text(title, 16), meta)
            if item is previous:
                self._selected_index = index
        if self._selected_index is None and self._rows:
            self._selected_index = 0
        self._paint_selection()
        self.row_holder.update_idletasks()
        self.scroller.configure(scrollregion=self.scroller.bbox("all") or (0, 0, 0, 0))
        if previous is not None:
            self.scroller.yview_moveto(first)

    def _add_row(self, index, color, title, meta):
        row = tk.Frame(self.row_holder, bg=WHITE, cursor="hand2", takefocus=True)
        row.pack(fill="x", padx=6, pady=2)
        dot = tk.Canvas(row, width=18, height=18, bg=WHITE, highlightthickness=0, bd=0)
        dot.pack(side="left", padx=(10, 8), pady=14)
        outline = LINE if str(color).upper() == "#FFFFFF" else color
        dot.create_oval(1, 1, 17, 17, fill=color, outline=outline)
        text_col = tk.Frame(row, bg=WHITE)
        text_col.pack(side="left", fill="x", expand=True, pady=10, padx=(0, 10))
        title_label = tk.Label(text_col, text=title, bg=WHITE, fg=INK, anchor="w",
                                font=("Microsoft YaHei UI", 12), cursor="hand2")
        title_label.pack(fill="x")
        meta_label = tk.Label(text_col, text=meta, bg=WHITE, fg=MUTED, anchor="w",
                               font=("Microsoft YaHei UI", 9), cursor="hand2")
        meta_label.pack(fill="x", pady=(2, 0))
        widgets = (row, dot, text_col, title_label, meta_label)
        self._row_widgets.append(widgets)

        def select(_event=None, i=index):
            self._select(i, focus=True)

        def activate(_event=None, i=index):
            self._select(i, focus=False)
            self.open_selected()
            return "break"

        def popup(event, i=index):
            self._select(i, focus=False)
            self._popup_at(event.x_root, event.y_root)
            return "break"

        for widget in widgets:
            widget.bind("<Button-1>", select)
            widget.bind("<Double-Button-1>", activate)
            widget.bind("<Button-3>", popup)
            widget.bind("<MouseWheel>", self._wheel)
        row.bind("<Return>", lambda _e, i=index: (self._select(i, focus=False), self.open_selected(), "break")[-1])
        row.bind("<Delete>", lambda _e: self.delete_selected())
        row.bind("<Up>", lambda _e: self._move(-1))
        row.bind("<Down>", lambda _e: self._move(1))

    def _select(self, index, focus=False):
        if index < 0 or index >= len(self._rows):
            return
        self._selected_index = index
        self._paint_selection()
        if focus and self._row_widgets:
            try:
                self._row_widgets[index][0].focus_set()
            except tk.TclError:
                pass

    def _move(self, delta):
        if not self._rows:
            return "break"
        current = -1 if self._selected_index is None else self._selected_index
        self._select(max(0, min(len(self._rows) - 1, current + delta)), focus=True)
        return "break"

    def _paint_selection(self):
        for index, widgets in enumerate(self._row_widgets):
            bg = "#E8F1FF" if index == self._selected_index else WHITE
            for widget in widgets:
                try:
                    widget.configure(bg=bg)
                except tk.TclError:
                    pass

    def _selected(self):
        if self._selected_index is None or not (0 <= self._selected_index < len(self._rows)):
            return None
        return self._rows[self._selected_index]

    def open_selected(self):
        item = self._selected()
        if item is None:
            return
        if self._trash_mode:
            self.app.restore_trash(item)
        else:
            item.show()
            self.top.after(10, self.reload)

    def delete_selected(self):
        item = self._selected()
        if item is None:
            return
        if self._trash_mode:
            title = title_from_text((item.get("note") or {}).get("text"))
            if not ask_confirm(self.top, "彻底删除", f"「{clip_text(title, 18)}」会永久删掉，没法恢复。",
                               ok_text="彻底删除", danger=True):
                return
            self.app.purge_trash(item)
            return
        if not ask_confirm(
            self.top, "删除便签",
            f"把「{clip_text(item.preview(), 18)}」放进回收站？之后还可以恢复。",
            ok_text="删除", danger=True,
        ):
            return
        item.delete_note(confirm=False)

    def _popup_at(self, x, y):
        if self._selected() is None:
            return
        popup_menu(self.top, x, y, [
            ("恢复" if self._trash_mode else "打开", self.open_selected, False),
            ("彻底删除" if self._trash_mode else "删除", self.delete_selected, True),
        ], width=168)


# ==================== 主应用 ====================

class StickyNotesApp:
    """便签主应用"""

    def __init__(self):
        ensure_dir()
        self.settings = dict(DEFAULT_SETTINGS)
        self.notes = []
        self.trash = []
        self._save_id = None
        self._new_note_hotkey = False
        self._reminder_ticks = 0
        self._tray = None
        self._records = None
        self._quit_requested = False
        self._quitting = False

        self.root = tk.Tk()
        self.root.withdraw()

        self._had_saved_notes = False
        self._load()

        if not self.notes and not self._had_saved_notes:
            self.new_note()

        self._setup_tray()

    def _load(self):
        data = None
        try:
            with open(DATA_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
        except FileNotFoundError:
            data = None
        except json.JSONDecodeError:
            try:
                os.replace(DATA_FILE, DATA_FILE + ".bad")
            except OSError:
                pass
            data = None
        except OSError:
            data = None
        if data:
            self.settings.update(data.get("settings", {}))
            self.trash = list(data.get("trash") or [])
            saved = data.get("notes") or []
            self._had_saved_notes = bool(saved)
            for nd in saved:
                try:
                    self._create_note(nd)
                except tk.TclError:
                    continue
        self.settings["auto_start"] = get_auto_start()
        if getattr(sys, "frozen", False) and self.settings["auto_start"]:
            set_auto_start(True)

    def save_data(self):
        notes = []
        for note in list(self.notes):
            try:
                notes.append(note.to_dict())
            except tk.TclError:
                if note._snapshot:
                    notes.append(note._snapshot)
        data = {
            "settings": self.settings,
            "notes": notes,
            "trash": self.trash[:100],
        }
        try:
            ensure_dir()
            if os.path.exists(DATA_FILE):
                shutil.copyfile(DATA_FILE, DATA_FILE + ".bak")
            tmp = DATA_FILE + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, DATA_FILE)
            sweep_unused_images(data)
        except Exception as e:
            print(f"Save error: {e}")

    def schedule_save(self):
        if self._save_id:
            self.root.after_cancel(self._save_id)
        self._save_id = self.root.after(500, self.save_data)

    def _create_note(self, data=None):
        note = NoteWindow(self, data)
        self.notes.append(note)
        return note

    def new_note(self):
        if self._quitting:
            return None
        close_popup()
        self._create_note()
        self.schedule_save()
        self.refresh_records()

    def trash_note(self, note):
        try:
            payload = note.to_dict()
        except Exception:
            payload = dict(note._snapshot or {})
        if payload:
            self.trash.insert(0, {
                "deleted_at": datetime.datetime.now().isoformat(timespec="minutes"),
                "note": payload,
            })
            self.trash = self.trash[:100]
        if note in self.notes:
            self.notes.remove(note)
        self.save_data()
        self.refresh_records()

    def restore_trash(self, item):
        if item not in self.trash:
            return
        self.trash.remove(item)
        note_data = dict(item.get("note") or {})
        note_data["hidden"] = False
        note = self._create_note(note_data)
        note.show()
        self.save_data()
        self.refresh_records()

    def purge_trash(self, item):
        if item in self.trash:
            self.trash.remove(item)
        self.save_data()
        self.refresh_records()

    def remove_note(self, note):
        self.trash_note(note)

    def show_all(self):
        for n in self.notes:
            n.show()
        self.refresh_records()

    def reveal_docked(self):
        """托盘左键：展开贴边收起的便签。没有收起的便签时，打开记录列表。"""
        opened = False
        for note in self.notes:
            edge_hidden = bool(note.dock_edge) and (note.hidden or not note._dock_open)
            if edge_hidden and note.pop_out():
                opened = True
        if opened:
            self.save_data()
            self.refresh_records()
            return
        self.show_records()

    def show_records(self):
        close_popup()
        dlg = self._records
        if dlg is not None:
            try:
                if dlg.top.winfo_exists():
                    dlg.reload()
                    dlg.top.deiconify()
                    finish_round_window(dlg.top)
                    dlg.top.lift()
                    dlg.top.focus_force()
                    return
            except tk.TclError:
                pass
        self._records = RecordsDialog(self)

    def refresh_records(self):
        dlg = self._records
        if dlg is None:
            return
        try:
            if dlg.top.winfo_exists():
                dlg.reload()
        except tk.TclError:
            pass

    def hide_all(self):
        for n in self.notes:
            n.hidden = True
            n.hide()
        self.save_data()
        self.refresh_records()

    def show_settings(self):
        close_popup()
        dlg = getattr(self, "_settings", None)
        if dlg is not None:
            try:
                if dlg.top.winfo_exists():
                    dlg.top.deiconify()
                    finish_round_window(dlg.top)
                    dlg.top.lift()
                    dlg.top.focus_force()
                    return
            except tk.TclError:
                pass
        self._settings = SettingsDialog(self)

    def apply_font_size(self):
        font_tuple = (self.settings["font_family"], self.settings["font_size"])
        for n in self.notes:
            n.text.configure(font=font_tuple)
            try:
                n.placeholder.configure(font=font_tuple)
            except tk.TclError:
                pass
            n._setup_checklist_tags()
            n._setup_style_tags()
            n._setup_markdown_tags()
            if n.checklist_mode:
                n._apply_checked_tags()
            n._apply_markdown()

    def apply_settings(self):
        """字体作用于已有便签。颜色和透明度只作为之后新建便签的默认值。"""
        self.apply_font_size()

    def _setup_tray(self):
        menu = pystray.Menu(
            pystray.MenuItem("展开靠边便签", lambda *a: self._call_on_ui(self.reveal_docked), default=True),
            pystray.MenuItem("便签记录", lambda *a: self._call_on_ui(self.show_records)),
            pystray.MenuItem("新建便签", lambda *a: self._call_on_ui(self.new_note)),
            pystray.MenuItem("显示全部", lambda *a: self._call_on_ui(self.show_all)),
            pystray.MenuItem("收起全部", lambda *a: self._call_on_ui(self.hide_all)),
            pystray.MenuItem("设置", lambda *a: self._call_on_ui(self.show_settings)),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem("退出", lambda *a: self.request_quit()),
        )
        self._tray = pystray.Icon(APP_NAME, make_tray_icon_image(), "桌面便签", menu)

    def _call_on_ui(self, func):
        """托盘菜单跑在别的线程里，转到窗口线程再动界面。"""
        try:
            self.root.after(0, func)
        except Exception:
            pass

    def request_quit(self, *args):
        self._quit_requested = True
        self._call_on_ui(self.quit)

    def quit(self):
        if self._quitting:
            return
        self._quitting = True
        self._quit_requested = False
        try:
            if self._save_id:
                self.root.after_cancel(self._save_id)
                self._save_id = None
        except Exception:
            pass
        try:
            self.save_data()
        except Exception:
            pass
        try:
            if self._tray:
                self._tray._stop()
        except Exception:
            pass
        try:
            self.root.quit()
        except Exception:
            pass
        try:
            self.root.destroy()
        except Exception:
            pass
        os._exit(0)

    def _check_show_request(self):
        if not os.path.exists(SHOW_FLAG):
            return
        try:
            os.remove(SHOW_FLAG)
        except OSError:
            return
        self.show_all()

    def _check_reminders(self):
        now = datetime.datetime.now().replace(second=0, microsecond=0)
        fired = False
        for note in list(self.notes):
            try:
                if note.pop_due_reminders(now):
                    fired = True
            except tk.TclError:
                continue
        if fired:
            self.save_data()
            self.refresh_records()

    def _poll_pointer(self):
        if self._quit_requested:
            self.quit()
            return
        if self._new_note_hotkey:
            self._new_note_hotkey = False
            self.new_note()
        self._reminder_ticks += 1
        if self._reminder_ticks >= 250:
            self._reminder_ticks = 0
            self._check_reminders()
        try:
            self._check_show_request()
            x = self.root.winfo_pointerx()
            y = self.root.winfo_pointery()
        except tk.TclError:
            return
        for note in self.notes:
            note.on_pointer(x, y)
        self.root.after(40, self._poll_pointer)

    def _start_hotkey(self):
        def loop():
            user32 = ctypes.WinDLL("user32", use_last_error=True)
            user32.RegisterHotKey.argtypes = [wintypes.HWND, ctypes.c_int, wintypes.UINT, wintypes.UINT]
            user32.RegisterHotKey.restype = wintypes.BOOL
            user32.GetMessageW.argtypes = [
                ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT,
            ]
            user32.GetMessageW.restype = ctypes.c_int
            # Ctrl+Alt+N。注册失败就放弃，不影响便签本身。
            if not user32.RegisterHotKey(None, 0x5100, 0x0002 | 0x0001, 0x4E):
                return
            msg = wintypes.MSG()
            while True:
                code = user32.GetMessageW(ctypes.byref(msg), None, 0, 0)
                if code == 0 or code == -1:
                    break
                if msg.message == 0x0312:
                    self._new_note_hotkey = True

        threading.Thread(target=loop, daemon=True).start()

    def run(self):
        t = threading.Thread(target=self._tray.run, daemon=True)
        t.start()
        self._start_hotkey()
        self.root.after(1500, self._check_reminders)
        self._poll_pointer()
        self.root.mainloop()


def main():
    if not acquire_single_instance():
        return
    app = StickyNotesApp()
    app.run()


if __name__ == "__main__":
    main()
