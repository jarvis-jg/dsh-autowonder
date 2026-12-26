from docx import Document
from docx.shared import Cm, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_ALIGN_VERTICAL
from docx.enum.section import WD_SECTION, WD_ORIENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
import os

PRIMARY = "0B5D57"
PRIMARY_DARK = "073D39"
ACCENT = "D85536"
ACCENT_BRIGHT = "FF8A66"
SOFT = "EDF7F3"
WARM = "FFF1E9"
INK = "223033"
MUTED = "5C7071"
WHITE = "FFFFFF"
LINE = "C7DED7"
FONT_CN = "微软雅黑"
FONT_EN = "Arial"

OUT_DIR = "/Volumes/samsung-9100-pro/developer/ai/dsh-workspace/outputs"
os.makedirs(OUT_DIR, exist_ok=True)
OUT_PATH = os.path.join(OUT_DIR, "录音区域提示牌_可编辑.docx")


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
        rPr_spacing = OxmlElement("w:spacing")
        rPr_spacing.set(qn("w:val"), str(spacing))
        rPr.append(rPr_spacing)
    return run


def fmt(p, before=0, after=0, line=1.2, align=None, keep=False):
    pf = p.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = line
    if align is not None:
        p.alignment = align
    if keep:
        pf.keep_with_next = True
    return p


def add_run(p, text, size=10, bold=False, color=INK, spacing=None, name_en=FONT_EN):
    r = p.add_run(text)
    set_font(r, size=size, bold=bold, color=color, spacing=spacing, name_en=name_en)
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


def cell_margins(cell, top=80, bottom=80, left=120, right=120):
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


def borders(cell, top=None, bottom=None, left=None, right=None):
    tcPr = cell._tc.get_or_add_tcPr()
    tcB = tcPr.find(qn("w:tcBorders"))
    if tcB is None:
        tcB = OxmlElement("w:tcBorders")
        tcPr.append(tcB)
    for edge, spec in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        if spec is None:
            continue
        val, sz, color = spec
        el = tcB.find(qn(f"w:{edge}"))
        if el is None:
            el = OxmlElement(f"w:{edge}")
            tcB.append(el)
        el.set(qn("w:val"), val)
        el.set(qn("w:sz"), str(sz))
        el.set(qn("w:space"), "0")
        el.set(qn("w:color"), color)


def no_borders(table):
    for row in table.rows:
        for c in row.cells:
            borders(c, top=("nil", 0, "auto"), bottom=("nil", 0, "auto"), left=("nil", 0, "auto"), right=("nil", 0, "auto"))


def box(doc, width_cm, fill, pad=(100, 100, 150, 150), left_bar=None):
    t = doc.add_table(rows=1, cols=1)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = False
    c = t.cell(0, 0)
    c.width = Cm(width_cm)
    shade(c, fill)
    cell_margins(c, *pad)
    no_borders(t)
    if left_bar:
        borders(c, left=("single", 30, left_bar))
    return t, c


def paragraph_border_bottom(p, color=ACCENT, sz=14):
    pPr = p._p.get_or_add_pPr()
    pBdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), str(sz))
    bottom.set(qn("w:space"), "2")
    bottom.set(qn("w:color"), color)
    pBdr.append(bottom)
    pPr.append(pBdr)


def spacer(doc, pts=2):
    p = doc.add_paragraph()
    fmt(p, before=0, after=0, line=1.0)
    p.paragraph_format.space_after = Pt(pts)
    r = p.add_run("")
    r.font.size = Pt(1)


def set_doc_defaults(doc):
    normal = doc.styles["Normal"]
    normal.font.name = FONT_EN
    normal.font.size = Pt(10)
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), FONT_CN)
    normal.paragraph_format.space_after = Pt(0)
    normal.paragraph_format.space_before = Pt(0)
    normal.paragraph_format.line_spacing = 1.2


doc = Document()
set_doc_defaults(doc)

# ============================================================
# PAGE 1 — A5 portrait door sign
# ============================================================
sec = doc.sections[0]
sec.page_width = Cm(14.8)
sec.page_height = Cm(21.0)
sec.orientation = WD_ORIENT.PORTRAIT
sec.top_margin = Cm(1.0)
sec.bottom_margin = Cm(0.9)
sec.left_margin = Cm(1.4)
sec.right_margin = Cm(1.4)
W = 12.0

# top micro line
p = doc.add_paragraph()
fmt(p, 0, 3, 1.0)
add_run(p, "患者知情提示", size=8.8, bold=True, color=PRIMARY, spacing=30)
add_run(p, "   ｜   请进入前阅读", size=8.8, bold=True, color=ACCENT)

p = doc.add_paragraph()
fmt(p, 0, 0, 1.0)
add_run(p, "录音提示", size=39, bold=True, color=PRIMARY_DARK, spacing=15)

p = doc.add_paragraph()
fmt(p, 3, 0, 1.0)
paragraph_border_bottom(p, color=ACCENT, sz=22)
add_run(p, "", size=1)

spacer(doc, 3)

# Accent pill
t, c = box(doc, W, ACCENT, pad=(65, 65, 120, 120))
p = c.paragraphs[0]
fmt(p, 0, 0, 1.0, align=WD_ALIGN_PARAGRAPH.CENTER)
add_run(p, "本诊间为录音区域", size=17.5, bold=True, color=WHITE, spacing=20)

spacer(doc, 5)

p = doc.add_paragraph()
fmt(p, 0, 0, 1.32)
add_run(p, "进入本诊间后，", size=12.4, bold=True, color=PRIMARY_DARK)
add_run(p, "医师问诊及诊疗沟通过程将同步录音。", size=12.4, bold=True, color=INK)

spacer(doc, 4)

# Body blocks
blocks = [
    ("录音目的", "保障医疗质量与医患双方合法权益，用于医疗质量管理、服务改进、医患沟通记录及必要的争议处理。"),
    ("隐私保护", "严格保护您的个人信息和病情隐私，不擅自对外提供或用于其他用途。保存期限按本机构制度执行，相关权利请联系工作人员。"),
    ("您的选择", "如您不同意录音，请在进入诊间前告知医护人员；我们将说明并安排替代方式。"),
]
for i, (label, text) in enumerate(blocks):
    p = doc.add_paragraph()
    fmt(p, 0, 1, 1.0, keep=True)
    add_run(p, "▍", size=9.5, bold=True, color=ACCENT)
    add_run(p, label, size=9.2, bold=True, color=ACCENT, spacing=15)
    p = doc.add_paragraph()
    fmt(p, 0, 0, 1.28)
    add_run(p, text, size=9.6, color=INK)
    if i < len(blocks) - 1:
        spacer(doc, 2.5)

spacer(doc, 4)

# Contact box
t, c = box(doc, W, SOFT, pad=(75, 75, 140, 140), left_bar=PRIMARY)
p = c.paragraphs[0]
fmt(p, 0, 1, 1.05)
add_run(p, "咨询 / 异议", size=8.7, bold=True, color=PRIMARY, spacing=15)
p = c.add_paragraph()
fmt(p, 0, 0, 1.3)
add_run(p, "如需咨询或提出异议，请联系前台工作人员。", size=9.2, color=INK)

spacer(doc, 3)
p = doc.add_paragraph()
fmt(p, 0, 0, 1.0, align=WD_ALIGN_PARAGRAPH.CENTER)
add_run(p, "企鹅口腔门诊部", size=9.2, bold=True, color=PRIMARY, spacing=30)

# ============================================================
# PAGE 2 — A5 landscape desk status card
# ============================================================
sec2 = doc.add_section(WD_SECTION.NEW_PAGE)
sec2.orientation = WD_ORIENT.LANDSCAPE
sec2.page_width = Cm(21.0)
sec2.page_height = Cm(14.8)
sec2.top_margin = Cm(1.15)
sec2.bottom_margin = Cm(1.05)
sec2.left_margin = Cm(1.25)
sec2.right_margin = Cm(1.25)
W2 = 18.5

# Header band (dark teal)
t, c = box(doc, W2, PRIMARY, pad=(170, 170, 230, 230))
p = c.paragraphs[0]
fmt(p, 0, 2, 1.0)
add_run(p, "本诊间患者知情提示", size=9.2, bold=True, color="BDE7DD", spacing=40)
p = c.add_paragraph()
fmt(p, 0, 2, 1.0)
add_run(p, "● ", size=34, bold=True, color=ACCENT_BRIGHT)
add_run(p, "录音进行中", size=41, bold=True, color=WHITE, spacing=15)
p = c.add_paragraph()
fmt(p, 0, 0, 1.15)
add_run(p, "医师问诊及诊疗沟通过程正在同步录音", size=13.0, bold=True, color="E1F3EE")

spacer(doc, 8)

# Two-column body
body = doc.add_table(rows=1, cols=2)
body.alignment = WD_TABLE_ALIGNMENT.CENTER
body.autofit = False
left, right = body.cell(0, 0), body.cell(0, 1)
left.width, right.width = Cm(11.45), Cm(6.75)
for c in (left, right):
    borders(c, top=("nil", 0, "auto"), bottom=("nil", 0, "auto"), left=("nil", 0, "auto"), right=("nil", 0, "auto"))

cell_margins(left, 0, 0, 0, 120)
p = left.paragraphs[0]
fmt(p, 0, 2, 1.0)
add_run(p, "录音目的", size=9.2, bold=True, color=ACCENT, spacing=25)
p = left.add_paragraph()
fmt(p, 0, 7, 1.32)
add_run(p, "保障医疗质量与医患双方合法权益，用于医疗质量管理、服务改进、医患沟通记录及必要的争议处理。", size=10.3, color=INK)

p = left.add_paragraph()
fmt(p, 0, 2, 1.0)
add_run(p, "隐私保护", size=9.2, bold=True, color=ACCENT, spacing=25)
p = left.add_paragraph()
fmt(p, 0, 0, 1.32)
add_run(p, "严格保护您的个人信息和病情隐私，不擅自对外提供或用于其他用途。", size=10.3, color=INK)

cell_margins(right, 115, 115, 155, 155)
shade(right, WARM)
borders(right, left=("single", 24, ACCENT))
p = right.paragraphs[0]
fmt(p, 0, 3, 1.0)
add_run(p, "您的选择", size=9.5, bold=True, color=ACCENT, spacing=25)
p = right.add_paragraph()
fmt(p, 0, 8, 1.35)
add_run(p, "如您不同意录音，请在就诊前告知医护人员，我们将为您说明并安排替代方式。", size=11.0, bold=True, color=PRIMARY_DARK)
p = right.add_paragraph()
fmt(p, 0, 0, 1.35)
add_run(p, "咨询 / 异议请联系前台工作人员。", size=9.3, color=INK)

spacer(doc, 8)
# bottom strip with contact and institution
t, c = box(doc, W2, SOFT, pad=(70, 70, 170, 170))
p = c.paragraphs[0]
fmt(p, 0, 0, 1.1)
add_run(p, "如需了解录音保存期限或行使相关权利，请联系前台工作人员。", size=8.8, color=PRIMARY_DARK)
add_run(p, "          ", size=8.8)
add_run(p, "企鹅口腔门诊部", size=8.8, bold=True, color=PRIMARY, spacing=20)

doc.save(OUT_PATH)
print("Saved:", OUT_PATH)
