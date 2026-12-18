import datetime
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import sticky_notes as notes


class ChecklistTests(unittest.TestCase):
    def test_counts_only_checkbox_lines(self):
        text = "☑  已完成\n☐  未完成\n普通文字\n2026年12月18日"
        self.assertEqual(notes.checklist_counts(text), (1, 2))

    def test_prefix_shifts_color_and_skips_dates(self):
        text = "整理会议\n2026年12月18日"
        colors = [{"start": "1.0", "end": "1.2", "color": "#FF3B30"}]
        updated, shifted = notes.prefix_checklist_text(text, colors)
        self.assertTrue(updated.startswith("☐  整理会议"))
        self.assertIn("\n2026年12月18日", updated)
        self.assertEqual(shifted[0]["start"], "1.3")
        self.assertEqual(shifted[0]["color"], "#FF3B30")

    def test_strip_restores_text_and_keeps_style_kind(self):
        text = "☐  付款流程"
        styles = [{"start": "1.3", "end": "1.5", "kind": "bold"}]
        plain, _colors, shifted = notes.strip_checklist_text(text, [], styles)
        self.assertEqual(plain, "付款流程")
        self.assertEqual(shifted[0]["start"], "1.0")
        self.assertEqual(shifted[0]["kind"], "bold")

    def test_date_line_is_not_a_task_title(self):
        self.assertTrue(notes.is_date_line("☑  2026年12月18日"))
        self.assertFalse(notes.is_date_line("☐  2026年12月18日再看"))
        self.assertEqual(notes.format_day(datetime.date(2026, 12, 18)), "2026年12月18日")
        self.assertEqual(notes.title_from_text("2026-12-18\n**整理会议**"), "整理会议")


class PageTests(unittest.TestCase):
    def test_old_note_becomes_one_page(self):
        pages, active = notes.normalize_pages({
            "text": "☐  待办",
            "font_styles": [
                {"start": "1.3", "end": "1.5", "kind": "strike"},
                {"start": "1.3", "end": "1.5", "kind": "plain"},
                {"start": "1.0", "end": "1.1", "kind": "unknown"},
            ],
        })
        self.assertEqual(len(pages), 1)
        self.assertEqual(pages[0]["text"], "☐  待办")
        self.assertEqual(active, pages[0]["id"])
        kinds = [item["kind"] for item in pages[0]["font_styles"]]
        self.assertEqual(kinds, ["strike", "plain"])

    def test_long_tab_title_is_shortened(self):
        self.assertEqual(notes.tab_caption("费控"), "费控")
        self.assertEqual(notes.tab_caption("这是一个很长的页签名"), "这是一个很长的…")


class MarkdownTests(unittest.TestCase):
    def test_bold_markers_are_separate_from_the_word(self):
        spans, fenced = notes.markdown_line_spans("**整理会议**", False)
        self.assertFalse(fenced)
        words = [span for span in spans if span["style"] == "bold" and not span["mark"]]
        self.assertEqual(len(words), 1)
        word = words[0]
        self.assertEqual("**整理会议**"[word["start"]:word["end"]], "整理会议")

    def test_checked_line_only_styles_the_body(self):
        spans, _fenced = notes.markdown_line_spans("☑  **付款**", False)
        self.assertTrue(all(span["start"] >= 3 for span in spans))

    def test_light_corner_ignores_a_black_sample(self):
        image = notes._round_corner_image(22, "#F5F5F7", "tl", (0, 0, 0))
        chroma = notes._rgb(notes.CHROMA)
        dark = 0
        for y in range(image.size[1]):
            for x in range(image.size[0]):
                pixel = image.getpixel((x, y))
                if pixel == chroma:
                    continue
                if sum(pixel) < 400:
                    dark += 1
        self.assertEqual(dark, 0)

    def test_link_keeps_the_url(self):
        spans, _fenced = notes.markdown_line_spans("[说明](https://example.com)", False)
        links = [span for span in spans if span["style"] == "link" and not span["mark"]]
        self.assertEqual(links[0]["url"], "https://example.com")


if __name__ == "__main__":
    unittest.main()
