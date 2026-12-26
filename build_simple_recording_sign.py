from docx import Document
from docx.shared import Cm, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.section import WD_ORIENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
import os

TEAL = "0B5D57"
TEAL_DARK = "073D39"
ORANGE = "D85536"
INK = "243235"
MUTED = "66797A"
LINE = "D8E6E1"
FONT_CN = "微软雅黑"
FONT_EN = "Arial"
OUT_DIR = "/Volumes/samsung-9100-pro/developer/ai/dsh-workspace/outputs"
OUT_PATH = os.path.join(OUT_DIR, "录音区域提示牌_极简版_A5.docx")


def rgb(h):
    return RGBColor.from_string(h)


def set_font(run, size=None, bold=None, color=None, name_cn=FONT_CN, name_en=FONT_EN, spacing=None):
    run.font.name = name_en
    rPr = run._element.get_or_add_rPr()
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = OxmlElement("w:rFonts")
        rPr.append(rFonts)
    rFonts.set(qn("w:ascii"), name_en)
    rFonts.set(qn("w:hAnsi"), name_en)
    rFonts.set(qn("w:eastAsia"), name_cn)
    if size is not None:
        run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold
    if color is not None:
        run.font.color.rgb = rgb(color)
    if spacing is not None:
        rPr_sp = OxmlElement("w:spacing")
        rPr_sp.set(qn("w:val"), str(spacing))
        rPr.append(rPr_sp)
    return run


def fmt(p, before=0, after=0, line=1.2, align=None):
    pf = p.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = line
    if align is not None:
        p.alignment = align
    return p


def add_run(p, text, size=10, bold=False, color=INK, spacing=None):
    r = p.add_run(text)
    set_font(r, size=size, bold=bold, color=color, spacing=spacing)
    return r


def shade(cell, fill):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = tcPr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tcPr.append(shd)
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)


def cell_margins(cell, top=0, bottom=0, left=0, right=0):
    tcPr = cell._tc.get_or_add_tcPr()
    tcMar = tcPr.find(qn("w:tcMar"))
    if tcMar is None:
        tcMar = OxmlElement("w:tcMar")
        tcPr.append(tcMar)
    for edge, val in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        n = tcMar.find(qn(f"w:{edge}"))
        if n is None:
            n = OxmlElement(f"w:{edge}")
            tcMar.append(n)
        n.set(qn("w:w"), str(val))
        n.set(qn("w:type"), "dxa")


def clear_borders(table):
    for row in table.rows:
        for c in row.cells:
            tcPr = c._tc.get_or_add_tcPr()
            tcB = OxmlElement("w:tcBorders")
            for edge in ("top", "bottom", "left", "right"):
                el = OxmlElement(f"w:{edge}")
                el.set(qn("w:val"), "nil")
                el.set(qn("w:sz"), "0")
                el.set(qn("w:space"), "0")
                el.set(qn("w:color"), "auto")
                tcB.append(el)
            tcPr.append(tcB)


def set_para_bottom_border(p, color=LINE, sz=8):
    pPr = p._p.get_or_add_pPr()
    pBdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), str(sz))
    bottom.set(qn("w:space"), "4")
    bottom.set(qn("w:color"), color)
    pBdr.append(bottom)
    pPr.append(pBdr)


doc = Document()
normal = doc.styles["Normal"]
normal.font.name = FONT_EN
normal.font.size = Pt(10)
normal.element.rPr.rFonts.set(qn("w:eastAsia"), FONT_CN)
normal.paragraph_format.space_before = Pt(0)
normal.paragraph_format.space_after = Pt(0)

sec = doc.sections[0]
sec.page_width = Cm(14.8)
sec.page_height = Cm(21.0)
sec.orientation = WD_ORIENT.PORTRAIT
sec.top_margin = Cm(1.35)
sec.bottom_margin = Cm(1.2)
sec.left_margin = Cm(1.45)
sec.right_margin = Cm(1.45)

# header micro-row: 温馨提示 / REC
p = doc.add_paragraph()
fmt(p, 0, 0, 1.0)
add_run(p, "温馨提示", size=10, bold=True, color=TEAL, spacing=35)
add_run(p, "      ", size=10)
add_run(p, "●  REC", size=8.5, bold=True, color=ORANGE, spacing=20)

p = doc.add_paragraph()
fmt(p, 5, 0, 1.0)
set_para_bottom_border(p, color=LINE, sz=8)
add_run(p, "", size=1)

# vertical breathing room
for _ in range(3):
    p = doc.add_paragraph()
    fmt(p, 0, 0, 1.0)
    r = p.add_run("")
    set_font(r, size=1)

# Main message
p = doc.add_paragraph()
fmt(p, 0, 0, 1.12, align=WD_ALIGN_PARAGRAPH.CENTER)
add_run(p, "您已进入", size=38, bold=True, color=TEAL_DARK, spacing=45)

p = doc.add_paragraph()
fmt(p, 4, 0, 1.12, align=WD_ALIGN_PARAGRAPH.CENTER)
add_run(p, "录音区域", size=55, bold=True, color=ORANGE, spacing=60)

# small divider
p = doc.add_paragraph()
fmt(p, 22, 0, 1.0, align=WD_ALIGN_PARAGRAPH.CENTER)
r = add_run(p, "━━━", size=10, bold=True, color=ORANGE)
r.font.color.rgb = rgb(ORANGE)

p = doc.add_paragraph()
fmt(p, 14, 0, 1.3, align=WD_ALIGN_PARAGRAPH.CENTER)
add_run(p, "本诊间诊疗沟通过程将同步录音", size=13.5, bold=True, color=TEAL_DARK, spacing=20)

p = doc.add_paragraph()
fmt(p, 4, 0, 1.35, align=WD_ALIGN_PARAGRAPH.CENTER)
add_run(p, "如您有疑问或不同意录音，请告知医护人员", size=10.3, color=MUTED, spacing=10)

# push brand to bottom
for _ in range(7):
    p = doc.add_paragraph()
    fmt(p, 0, 0, 1.0)
    r = p.add_run("")
    set_font(r, size=1)

p = doc.add_paragraph()
fmt(p, 0, 0, 1.0, align=WD_ALIGN_PARAGRAPH.CENTER)
add_run(p, "──────────────────", size=8, color=LINE).font.color.rgb = rgb(LINE)

p = doc.add_paragraph()
fmt(p, 10, 0, 1.0, align=WD_ALIGN_PARAGRAPH.CENTER)
add_run(p, "企鹅口腔门诊部", size=11.5, bold=True, color=TEAL, spacing=45)

doc.save(OUT_PATH)
print("Saved:", OUT_PATH)
