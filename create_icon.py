#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成便签应用图标 icon.ico"""

from PIL import Image, ImageDraw


def create_icon():
    size = 256
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # 便签主体
    margin = 32
    d.rounded_rectangle(
        [margin, margin - 8, size - margin, size - margin + 8],
        radius=12, fill="#FFF89A", outline="#C8A800", width=4
    )
    # 顶部条
    d.rounded_rectangle(
        [margin, margin - 8, size - margin, margin + 24],
        radius=12, fill="#FFD8A8"
    )
    d.rectangle([margin, margin + 16, size - margin, margin + 24], fill="#FFD8A8")

    # 文字线条
    line_y = margin + 48
    for i in range(4):
        end_x = size - margin - 20 if i < 3 else size - margin - 60
        d.line([margin + 16, line_y, end_x, line_y], fill="#888888", width=5)
        line_y += 28

    return img


if __name__ == "__main__":
    icon = create_icon()
    icon.save("icon.ico", format="ICO", sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)])
    print("icon.ico 已生成")
