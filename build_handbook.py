from docx import Document
from docx.shared import Cm, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_ALIGN_VERTICAL
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
import os

PRIMARY = "0B5D57"
PRIMARY_DARK = "08423E"
ACCENT = "D95F43"
ACCENT_SOFT = "FBEFE8"
MINT = "EAF5F1"
MINT_2 = "F4FAF8"
INK = "243238"
MUTED = "5F7074"
LINE = "D8E6E1"
WHITE = "FFFFFF"
FONT_CN = "微软雅黑"
FONT_EN = "Arial"

OUT_DIR = "/Volumes/samsung-9100-pro/developer/ai/dsh-workspace/outputs"
os.makedirs(OUT_DIR, exist_ok=True)
OUT_PATH = os.path.join(OUT_DIR, "洁牙师医生转诊介绍话术手册.docx")


def rgb(hexstr):
    return RGBColor.from_string(hexstr)


def set_run_font(run, size=None, bold=None, color=None, italic=None, name_cn=FONT_CN, name_en=FONT_EN):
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
    if italic is not None:
        run.italic = italic
    if color is not None:
        run.font.color.rgb = rgb(color)
    return run


def fmt_para(p, before=0, after=0, line=1.2, align=None, keep_with_next=False, left_indent=None, first_line_indent=None):
    pf = p.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = line
    if align is not None:
        p.alignment = align
    pf.keep_with_next = keep_with_next
    if left_indent is not None:
        pf.left_indent = Cm(left_indent)
    if first_line_indent is not None:
        pf.first_line_indent = Cm(first_line_indent)
    return p


def add_run(p, text, size=10, bold=False, color=INK, italic=False, name_cn=FONT_CN, name_en=FONT_EN):
    r = p.add_run(text)
    set_run_font(r, size=size, bold=bold, color=color, italic=italic, name_cn=name_cn, name_en=name_en)
    return r


def shade_cell(cell, fill):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = tcPr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tcPr.append(shd)
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)


def set_cell_margins(cell, top=100, bottom=100, left=140, right=140):
    tc = cell._tc
    tcPr = tc.get_or_add_tcPr()
    tcMar = tcPr.find(qn("w:tcMar"))
    if tcMar is None:
        tcMar = OxmlElement("w:tcMar")
        tcPr.append(tcMar)
    for m, v in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        node = tcMar.find(qn(f"w:{m}"))
        if node is None:
            node = OxmlElement(f"w:{m}")
            tcMar.append(node)
        node.set(qn("w:w"), str(v))
        node.set(qn("w:type"), "dxa")


def set_cell_borders(cell, top=None, bottom=None, left=None, right=None):
    tcPr = cell._tc.get_or_add_tcPr()
    tcBorders = tcPr.find(qn("w:tcBorders"))
    if tcBorders is None:
        tcBorders = OxmlElement("w:tcBorders")
        tcPr.append(tcBorders)
    for edge, spec in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        if spec is None:
            continue
        val, sz, color = spec
        el = tcBorders.find(qn(f"w:{edge}"))
        if el is None:
            el = OxmlElement(f"w:{edge}")
            tcBorders.append(el)
        el.set(qn("w:val"), val)
        el.set(qn("w:sz"), str(sz))
        el.set(qn("w:space"), "0")
        el.set(qn("w:color"), color)


def clear_table_borders(table):
    for row in table.rows:
        for cell in row.cells:
            set_cell_borders(
                cell,
                top=("nil", 0, "auto"),
                bottom=("nil", 0, "auto"),
                left=("nil", 0, "auto"),
                right=("nil", 0, "auto"),
            )


def set_col_width(cell, cm):
    cell.width = Cm(cm)


def set_row_cant_split(row):
    trPr = row._tr.get_or_add_trPr()
    el = OxmlElement("w:cantSplit")
    trPr.append(el)


def set_row_repeat_header(row):
    trPr = row._tr.get_or_add_trPr()
    el = OxmlElement("w:tblHeader")
    el.set(qn("w:val"), "true")
    trPr.append(el)


def add_single_box(doc, width_cm, fill, pad=(110, 110, 170, 170), border_color=None):
    tbl = doc.add_table(rows=1, cols=1)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    tbl.autofit = False
    cell = tbl.cell(0, 0)
    set_col_width(cell, width_cm)
    shade_cell(cell, fill)
    set_cell_margins(cell, *pad)
    clear_table_borders(tbl)
    if border_color:
        set_cell_borders(cell, left=("single", 24, border_color))
    return tbl, cell


def add_tag_pill(doc, text, width_cm=17.4, route=None):
    tbl, cell = add_single_box(doc, width_cm, ACCENT_SOFT, pad=(80, 80, 160, 160))
    p = cell.paragraphs[0]
    fmt_para(p, before=0, after=0, line=1.2)
    if route:
        add_run(p, "★ " + route + "      ", size=10, bold=True, color=PRIMARY)
    add_run(p, "一句话记忆点  ", size=9, bold=True, color=ACCENT)
    add_run(p, text, size=10.5, bold=True, color=PRIMARY_DARK)
    return tbl


def add_spacer(doc, pts=4):
    p = doc.add_paragraph()
    fmt_para(p, before=0, after=0, line=1.0)
    p.paragraph_format.space_after = Pt(pts)
    r = p.add_run("")
    r.font.size = Pt(1)
    return p


def add_page_number_footer(section):
    footer = section.footer
    p = footer.paragraphs[0]
    fmt_para(p, before=0, after=0, line=1.0, align=WD_ALIGN_PARAGRAPH.CENTER)
    add_run(p, "洁牙师医生转诊介绍话术手册   ·   ", size=8, color=MUTED)
    for field_name, placeholder in (("PAGE", "1"), ("NUMPAGES", "9")):
        run = p.add_run()
        set_run_font(run, size=8, color=MUTED)
        fld_begin = OxmlElement("w:fldChar")
        fld_begin.set(qn("w:fldCharType"), "begin")
        instr = OxmlElement("w:instrText")
        instr.set(qn("xml:space"), "preserve")
        instr.text = field_name
        fld_sep = OxmlElement("w:fldChar")
        fld_sep.set(qn("w:fldCharType"), "separate")
        txt = OxmlElement("w:t")
        txt.text = placeholder
        fld_end = OxmlElement("w:fldChar")
        fld_end.set(qn("w:fldCharType"), "end")
        run._r.append(fld_begin)
        run._r.append(instr)
        run._r.append(fld_sep)
        run._r.append(txt)
        run._r.append(fld_end)
        if field_name == "PAGE":
            add_run(p, "   /   ", size=8, color=MUTED)
    add_run(p, " 页", size=8, color=MUTED)


# ------------------------- Content -------------------------
GROUP_KEY = "种植 / 正畸 · 优先转诊"
GROUP_OTHER = "其他专科问题"

doctors = [
    {
        "name": "卜茂茂",
        "en": "Bu Maomao",
        "title": "口腔执业医师",
        "group": GROUP_KEY,
        "route": "种植 · 优先转诊",
        "tag": "白俄口腔修复硕士 · 微创 + 注重感受 · 四语沟通",
        "scene": "单颗、多颗缺牙的种植评估（种植客户优先转诊）；微创拔牙、牙周治疗、美学修复；怕拔牙、怕看牙、希望沟通细致；需要粤语、普通话、俄语或英语沟通的客户。",
        "facts": [
            "本科、硕士均毕业于白俄罗斯国立医科大学，硕士为口腔修复专业；曾就职于白俄罗斯国立医科大学附属口腔医院。",
            "擅长口腔种植、微创拔牙、牙周治疗、美学修复；专注简单及中度种植病例（单牙/多牙缺失），复杂病例联合资深种植专家会诊；注重患者诉求与感受。",
            "会讲俄语、粤语、英语、普通话；多次参加国内外技术研讨会和学术交流会。",
        ],
        "script": "刚才您提到缺牙的问题，我建议请卜茂茂医生帮您做个种植评估。卜医生本科和硕士都毕业于白俄罗斯国立医科大学，硕士学的是口腔修复，也曾在白俄罗斯国立医科大学附属口腔医院工作，擅长口腔种植、微创拔牙、牙周治疗和美学修复。单颗、多颗缺牙，他都可以先帮您拍片评估；如果情况比较复杂，他会联合资深种植专家一起会诊。他看诊时很注重患者的诉求和感受，还会讲粤语、普通话、俄语和英语，沟通很方便。您先听医生把方案讲清楚，再决定怎么做。",
        "short": "给您推荐卜茂茂医生：白俄罗斯国立医科大学口腔修复硕士，曾就职于该校附属口腔医院，擅长口腔种植、微创拔牙、牙周治疗和美学修复，会讲粤语、普通话、俄语、英语；单颗/多颗缺牙可先请他拍片评估，复杂病例联合资深种植专家会诊。",
        "ttag": "种植优先 · 白俄口腔修复硕士 · 微创+注重感受",
        "tscene": "单颗/多颗缺牙种植评估、微创拔牙、怕看牙的客户、多语种沟通",
    },
    {
        "name": "白小洁",
        "en": "Bai Xiaojie",
        "title": "正畸资深主治医师",
        "group": GROUP_KEY,
        "route": "正畸 · 优先转诊",
        "tag": "正畸全日制硕士 · 原三甲口腔医院 · 1000+案例",
        "scene": "矫牙客户优先转诊：成人、青少年各类错颌畸形；骨性错颌、正畸正颌联合等疑难病例；隐形矫正、个性化舌侧矫正、传统固定托槽；儿童颅颌面发育监测、替牙期早期干预、口呼吸阻断；正畸联合贴面的颜面美学设计。",
        "facts": [
            "正畸资深主治医师，暨南大学口腔正畸全日制硕士；曾在广东省武警总队医院参加口腔规范化医师培训。",
            "原任职西安交通大学口腔医院（三甲口腔专科医院）；深耕口腔临床10余年，已完成正畸案例1000+；世界牙科医师协会会员，先后赴多国参加国际学术交流。",
            "擅长成人及青少年各类错颌畸形综合矫治、正畸正颌联合等高难度疑难病例、DSD美学微笑正畸、正畸+贴面联合颜面美学修复、骨性错颌掩饰矫正、隐形矫治、个性化舌侧及传统固定托槽全品类矫正；儿童颅颌面发育监测、替牙期早期干预、“口呼吸”阻断矫治、儿童龋病防控及常见口腔病规范化诊疗。",
        ],
        "script": "刚才您提到想矫正牙齿，我建议先请白小洁医生面诊。白医生是正畸资深主治医师，暨南大学口腔正畸全日制硕士，原来在西安交通大学口腔医院工作，临床已经10多年，累计完成正畸案例超过1000例，也是世界牙科医师协会会员。她擅长成人和青少年各类错颌畸形矫治，对骨性错颌、正畸正颌联合这类疑难病例，以及隐形、个性化舌侧矫正、儿童替牙期早期干预和口呼吸阻断都有经验，也做正畸联合贴面的笑容美学设计。您先让白医生检查，听听她给您的方案。",
        "short": "推荐白小洁医生：正畸资深主治医师、暨南大学口腔正畸全日制硕士、原西安交通大学口腔医院工作，10余年完成1000+正畸案例，擅长隐形/舌侧/托槽矫正、疑难错颌矫治及儿童早期干预。",
        "ttag": "正畸优先 · 正畸全日制硕士 · 原三甲口腔医院 · 1000+案例",
        "tscene": "疑难/骨性错颌、舌侧/隐形/托槽矫正、儿童早矫与口呼吸",
    },
    {
        "name": "付甜甜",
        "en": "Fu Tiantian",
        "title": "口腔科 主治医师",
        "group": GROUP_KEY,
        "route": "正畸 · 优先转诊",
        "tag": "10年临床 · 隐适美+时代天使双认证 · 正畸+全瓷美学",
        "scene": "矫牙客户优先转诊：儿童青少年早期矫治；成人隐形矫正、传统托槽矫正；想同时改善牙齿排列与前牙美观；贴面、全瓷冠、嵌体、美学树脂、根管、牙周刮治、拔牙等综合需求。",
        "facts": [
            "10年口腔临床实践经验；中华口腔医学会会员、中华口腔医学会正畸专委会会员。",
            "时代天使隐形矫正认证医师、隐适美隐形矫正认证医师；曾赴深圳市人民医院正畸科进修学习；3M LAVA全瓷修复星级医生认证、E.MAX义获嘉全瓷认证医师。",
            "擅长儿童青少年早期矫治、成人正畸（不含正畸正颌联合治疗，此类病例转白小洁医生）、隐形矫正及传统托槽矫正；贴面前牙美学修复、全瓷牙冠及嵌体修复；美学树脂充填、根管治疗、牙周刮治、拔牙等。",
        ],
        "script": "刚才您提到想矫牙，也比较在意美观，我建议请付甜甜医生评估。付医生有10年口腔临床经验，是中华口腔医学会正畸专委会会员，也是时代天使和隐适美的隐形矫正认证医师，曾到深圳市人民医院正畸科进修。她既做儿童青少年早期矫治、成人隐形矫正和传统托槽矫正，也做贴面、全瓷冠、嵌体和美学树脂修复。像您这种既想把牙齿排齐、又在意笑容美观的情况，可以请付医生把矫正和美学修复一起评估。",
        "short": "推荐付甜甜医生：10年口腔临床经验，中华口腔医学会正畸专委会会员，时代天使+隐适美隐形矫正认证医师，曾赴深圳市人民医院正畸科进修；擅长隐形/托槽矫正及贴面、全瓷冠等美学修复。",
        "ttag": "正畸优先 · 10年临床 · 隐适美+时代天使双认证",
        "tscene": "隐形/传统矫正、儿童早矫、矫正同时改善前牙美观",
    },
    {
        "name": "李坤明",
        "en": "Li Kunming",
        "title": "口腔科 主治医师",
        "group": GROUP_OTHER,
        "route": None,
        "tag": "华西颌面外科博士 · 市人民医院 · 微博“牙扒叔”",
        "scene": "阻生智齿、长歪或埋得较深的复杂牙；智齿反复发炎、清洁困难；对拔牙比较紧张、希望找专科医生评估的客户。",
        "facts": [
            "四川大学华西口腔医学院颌面外科博士，现就职于深圳市人民医院。",
            "微博达人“牙扒叔”，擅长复杂阻生牙的拔除。",
            "出诊号源有限，预约以门诊当日排班为准；可提前帮客户确认出诊时间。",
        ],
        "script": "刚才聊到您这颗智齿的情况，我建议请李坤明医生帮您看看。李医生是四川大学华西口腔医学院颌面外科博士，现在在深圳市人民医院工作，也是微博上大家熟悉的“牙扒叔”，专门做复杂阻生牙的拔除。如果拍片确认是长歪、埋得比较深的智齿，交给他这样专攻阻生牙的医生评估更合适。先让李医生看片子，具体怎么处理听医生安排；他的号源有限，我帮您核对最近的出诊时间，您看可以吗？",
        "short": "推荐李坤明医生：四川大学华西口腔医学院颌面外科博士、现就职于深圳市人民医院，微博“牙扒叔”，专攻复杂阻生牙拔除。先拍片评估；号源有限，需要提前预约。",
        "ttag": "华西颌面外科博士 · 市人民医院 · 微博“牙扒叔”",
        "tscene": "复杂阻生智齿、埋得深或长歪的智齿、拔牙紧张客户",
    },
    {
        "name": "黄华峰",
        "en": "Huang Huafeng",
        "title": "口腔科 主治医师",
        "group": GROUP_OTHER,
        "route": None,
        "tag": "武大口腔 · 近30年临床 · 修复/种植/矫正综合",
        "scene": "多颗、半口或全口缺牙的种植与固定修复评估；缺牙同时合并牙齿排列不齐；需要修复、种植或疑难矫正综合方案的中老年客户。",
        "facts": [
            "毕业于武汉大学口腔医学院，拥有近三十年临床实践经验。",
            "擅长口腔固定修复、口腔种植（单颗、半口、全口种植）。",
            "擅长口腔矫正（各种疑难牙齿矫正等），可做修复、种植与矫正的综合评估。",
        ],
        "script": "刚才看了您口里的情况，缺牙比较多、牙齿也不太齐，我建议请黄华峰医生做一个综合评估。黄医生毕业于武汉大学口腔医学院，临床经验近30年了，固定修复、种植和矫正都做，单颗、半口、全口种植，以及各种疑难牙矫正都能评估。像您这种既有缺牙又合并牙齿排列不齐的情况，让他把修复、种植和矫正一起考虑，方案会更完整。先面诊听听医生怎么安排，不用急着一次做完。",
        "short": "推荐黄华峰医生：武汉大学口腔医学院毕业，近30年临床经验，擅长固定修复、单颗/半口/全口种植及各类疑难牙矫正，适合需要综合方案的多颗缺牙客户。",
        "ttag": "武大口腔 · 近30年临床 · 修复/种植/矫正综合",
        "tscene": "多颗/半口/全口缺牙、缺牙合并牙齿不齐的综合评估",
    },
    {
        "name": "毕妍",
        "en": "Bi Yan",
        "title": "口腔科 主治医师",
        "group": GROUP_OTHER,
        "route": None,
        "tag": "吉大口腔 · 牙周+牙体牙髓 · 多项美学认证",
        "scene": "牙龈红肿出血、牙周治疗；牙体缺损、根管或显微根管治疗；前牙贴面、嵌体、固定/活动义齿修复；牙齿美白、树脂美学修复需求。",
        "facts": [
            "毕业于吉林大学口腔医学系，15年以上口腔临床实践经验。",
            "中华口腔医学会牙周委员会会员、中华口腔医学会牙体牙髓病学专业委员会委员；2016年参加“临床牙周病学精粹”培训成绩优异。",
            "DSD美学修复认证医师、英国专利牙齿美白认证专家、美国3M树脂美学修复认证医师；擅长牙周治疗、显微根管、前牙美学贴面、嵌体、固定及活动义齿修复。",
        ],
        "script": "刚才洗牙时发现您的牙龈有些红肿、容易出血，同时您也比较在意前牙的美观，我建议请毕妍医生系统评估一下。毕医生毕业于吉林大学口腔医学系，有15年以上临床经验，是中华口腔医学会牙周委员会会员、牙体牙髓病学专业委员会委员，还取得了DSD美学修复、英国专利牙齿美白、美国3M树脂美学修复等认证。她做牙周治疗、显微根管、牙体充填，也做前牙贴面、嵌体和固定、活动义齿修复。像您这种情况，建议先让毕医生把牙周和牙体问题查清楚，再讨论美学修复方案。",
        "short": "推荐毕妍医生：吉林大学口腔医学系毕业，15年以上临床经验，中华口腔医学会牙周委员会会员、牙体牙髓病学专委会委员，擅长牙周、显微根管、前牙贴面/嵌体及义齿修复，兼具多项美学认证。",
        "ttag": "吉大口腔 · 牙周委员会会员 · 牙体牙髓专委会委员",
        "tscene": "牙龈出血/牙周、根管、前牙贴面、嵌体、义齿修复、美白",
    },
    {
        "name": "周捷宇",
        "en": "Zhou Jieyu",
        "title": "口腔科 副主任医师",
        "group": GROUP_OTHER,
        "route": None,
        "tag": "副主任医师 · 全国病例前三 · 种植美学/咬合重建",
        "scene": "种植修复、全瓷冠、微创超薄贴面、前牙美学修复；既关注美观又关注咬合功能的客户；对病例品质和方案设计有较高要求者。",
        "facts": [
            "副主任医师，研究生毕业于中山大学口腔医学专业，就职于深圳市人民医院种植修复科。",
            "维也纳大学“VIESID跨学科咬合重建”学员；广东省精准医学应用学会种植分会委员；深圳市卫生健康能力建设和继续教育中心讲师。",
            "广东省医学会全科口腔医学专科委员会2020年病例竞赛一等奖；中华口腔医学会第二届口腔全科优秀病例全国前三；优秀病例被DENTSPLY SIRONA全球峰会及第十届粤港澳台口腔种植高峰论坛等多个会议收录展示。",
        ],
        "script": "刚才聊到您希望前牙修复得自然，同时还要兼顾咬合，我建议请周捷宇医生评估。周医生是副主任医师，研究生毕业于中山大学口腔医学专业，现在在深圳市人民医院种植修复科工作，擅长种植修复、全瓷冠、微创超薄贴面和前牙美学修复。他学习过维也纳大学的VIESID跨学科咬合重建课程，病例获得过广东省全科口腔病例竞赛一等奖、中华口腔医学会全国全科优秀病例前三，也曾在DENTSPLY SIRONA全球峰会等会议上展示。您这种情况，让他把美学和咬合一起看会更稳妥。",
        "short": "推荐周捷宇医生：副主任医师、中山大学口腔医学研究生，现就职于深圳市人民医院种植修复科，擅长种植修复、全瓷冠、微创超薄贴面、前牙美学修复；曾获全国全科优秀病例前三，学习过维也纳大学咬合重建课程。",
        "ttag": "副主任医师 · 全国病例前三 · 种植美学/咬合重建",
        "tscene": "种植修复、全瓷冠、微创超薄贴面、前牙美学与咬合要求高",
    },
]

total = len(doctors)

# ------------------------- Build Document -------------------------
doc = Document()

# Base styles
normal = doc.styles["Normal"]
normal.font.name = FONT_EN
normal.font.size = Pt(10)
normal.element.rPr.rFonts.set(qn("w:eastAsia"), FONT_CN)
normal.paragraph_format.line_spacing = 1.2
normal.paragraph_format.space_after = Pt(0)

section = doc.sections[0]
section.page_width = Cm(21.0)
section.page_height = Cm(29.7)
section.left_margin = Cm(1.8)
section.right_margin = Cm(1.8)
section.top_margin = Cm(1.6)
section.bottom_margin = Cm(1.5)
section.header_distance = Cm(0.8)
section.footer_distance = Cm(0.8)
add_page_number_footer(section)

CONTENT_W = 17.4

# ===== Page 1 Banner =====
banner, cell = add_single_box(doc, CONTENT_W, PRIMARY, pad=(130, 130, 260, 260))
p = cell.paragraphs[0]
fmt_para(p, before=0, after=4, line=1.0)
add_run(p, "内部培训 · 转诊沟通工具", size=8.5, bold=True, color="BDE8DE")

p = cell.add_paragraph()
fmt_para(p, before=0, after=3, line=1.05)
add_run(p, "洁牙师医生转诊介绍话术手册", size=25, bold=True, color=WHITE)

p = cell.add_paragraph()
fmt_para(p, before=0, after=2, line=1.15)
add_run(p, f"{total}位医生 · 一医一标志 · 种植 / 正畸优先转诊 · 椅旁口语版 + 企微短版", size=11, bold=True, color="E6F5F1")

p = cell.add_paragraph()
fmt_para(p, before=0, after=0, line=1.15)
add_run(p, "使用提示：", size=8.5, bold=True, color="FFD3C4")
add_run(p, "每次只围绕客户当前最在意的一件事，挑1—2个医生亮点讲；先让客户安心，再谈预约。", size=8.5, color="C7E7E0")

add_spacer(doc, 5)

# ===== Guide: one-row 4-step formula =====
p = doc.add_paragraph()
fmt_para(p, before=2, after=4, line=1.1, keep_with_next=True)
add_run(p, "先记住这个转诊介绍公式", size=13, bold=True, color=PRIMARY)

guide_tbl = doc.add_table(rows=1, cols=4)
guide_tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
guide_tbl.autofit = False
steps = [
    ("01", "说发现", "从洁牙发现、客户主诉切入"),
    ("02", "说需要", "说明为什么要找医生评估"),
    ("03", "亮标志", "只讲1—2个最贴合的亮点"),
    ("04", "约面诊", "先检查听方案，不催成交"),
]
for i, (num, title, desc) in enumerate(steps):
    c = guide_tbl.cell(0, i)
    set_col_width(c, 4.35)
    set_cell_margins(c, 85, 85, 120, 90)
    shade_cell(c, MINT)
    if i > 0:
        set_cell_borders(c, left=("single", 12, WHITE))
    p = c.paragraphs[0]
    fmt_para(p, before=0, after=2, line=1.0)
    add_run(p, num + "  ", size=10.5, bold=True, color=ACCENT)
    add_run(p, title, size=10, bold=True, color=PRIMARY_DARK)
    p = c.add_paragraph()
    fmt_para(p, before=0, after=0, line=1.15)
    add_run(p, desc, size=8.6, color=INK)
set_row_cant_split(guide_tbl.rows[0])

add_spacer(doc, 4)

# ===== Quick reference heading =====
p = doc.add_paragraph()
fmt_para(p, before=2, after=4, line=1.1, keep_with_next=True)
add_run(p, f"{total}位医生速查：客户是什么问题，先想到谁？", size=13, bold=True, color=PRIMARY)

# ===== Routing strip =====
route_specs = [
    (
        "缺牙 / 种植",
        "先转 卜茂茂医生",
        [
            ("单颗、多颗缺牙", "卜茂茂医生先评估"),
            ("复杂种植病例", "卜医生联合资深种植专家会诊"),
            ("半口 / 全口种植", "也可请黄华峰医生评估"),
            ("怕拔牙、怕看牙、需多语种沟通", "卜茂茂医生"),
        ],
    ),
    (
        "矫牙 / 正畸",
        "先转 白小洁、付甜甜医生",
        [
            ("疑难错颌、正畸正颌联合、舌侧矫正", "白小洁医生"),
            ("儿童口呼吸、发育监测、替牙期干预", "白小洁医生"),
            ("常规隐形 / 托槽矫正、儿童早矫", "两位均可"),
            ("合并贴面、全瓷冠、根管等需求", "付甜甜医生"),
        ],
    ),
]
route_tbl = doc.add_table(rows=1, cols=2)
route_tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
route_tbl.autofit = False
for i, (topic, first, bullets) in enumerate(route_specs):
    c = route_tbl.cell(0, i)
    set_col_width(c, 8.7)
    shade_cell(c, ACCENT_SOFT)
    set_cell_margins(c, 70, 70, 150, 150)
    if i > 0:
        set_cell_borders(c, left=("single", 12, WHITE))
    p = c.paragraphs[0]
    fmt_para(p, before=0, after=2, line=1.0)
    add_run(p, topic + "   ", size=9.2, bold=True, color=ACCENT)
    add_run(p, first, size=10.5, bold=True, color=PRIMARY_DARK)
    for label, target in bullets:
        p = c.add_paragraph()
        fmt_para(p, before=0, after=0, line=1.10)
        add_run(p, "• ", size=8.6, bold=True, color=ACCENT)
        add_run(p, label + " → ", size=8.6, color=INK)
        add_run(p, target, size=8.6, bold=True, color=PRIMARY)
set_row_cant_split(route_tbl.rows[0])

add_spacer(doc, 3)

# ===== Quick reference table =====
headers = ["医生 / 职称", "一句话标志", "优先转诊场景"]
q = doc.add_table(rows=1, cols=3)
q.alignment = WD_TABLE_ALIGNMENT.CENTER
q.autofit = False
q_widths = [4.0, 6.3, 7.1]
for j, h in enumerate(headers):
    cell = q.cell(0, j)
    set_col_width(cell, q_widths[j])
    shade_cell(cell, PRIMARY)
    set_cell_margins(cell, 80, 80, 110, 100)
    cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
    p = cell.paragraphs[0]
    fmt_para(p, before=0, after=0, line=1.0)
    add_run(p, h, size=9.2, bold=True, color=WHITE)
set_row_repeat_header(q.rows[0])

current_group = None
group_rows = []
doc_idx = 0
for d in doctors:
    if d["group"] != current_group:
        current_group = d["group"]
        doc_idx = 0
        grow = q.add_row()
        group_rows.append(grow)
        gcell = grow.cells[0].merge(grow.cells[1]).merge(grow.cells[2])
        for extra in gcell.paragraphs[1:]:
            extra._p.getparent().remove(extra._p)
        shade_cell(gcell, MINT)
        set_cell_margins(gcell, 40, 40, 110, 100)
        p = gcell.paragraphs[0]
        fmt_para(p, before=0, after=0, line=1.0)
        add_run(p, current_group, size=8.8, bold=True, color=PRIMARY)
        set_row_cant_split(grow)

    doc_idx += 1
    row = q.add_row()
    fill = WHITE if doc_idx % 2 else MINT_2
    for j in range(3):
        cell = row.cells[j]
        set_col_width(cell, q_widths[j])
        shade_cell(cell, fill)
        set_cell_margins(cell, 30, 30, 100, 90)
        cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
        p = cell.paragraphs[0]
        fmt_para(p, before=0, after=0, line=1.15)
        if j == 0:
            add_run(p, d["name"], size=9.6, bold=True, color=PRIMARY_DARK)
            add_run(p, "\n" + d["title"], size=8.0, color=MUTED)
        elif j == 1:
            add_run(p, d["ttag"], size=8.7, bold=True, color=ACCENT)
        else:
            add_run(p, d["tscene"], size=8.6, color=INK)
    set_row_cant_split(row)

for j in range(3):
    set_cell_borders(q.cell(0, j), bottom=("single", 8, PRIMARY))
for row in q.rows[1:]:
    if row in group_rows:
        for j in range(3):
            set_cell_borders(row.cells[j], bottom=("single", 0, LINE))
    else:
        for j in range(3):
            set_cell_borders(row.cells[j], bottom=("single", 4, LINE))

# ===== Doctor pages =====
for idx, d in enumerate(doctors, start=1):
    doc.add_page_break()

    p = doc.add_paragraph()
    fmt_para(p, before=0, after=2, line=1.0)
    add_run(p, f"{idx:02d} / {total:02d}  医生转诊话术", size=8.8, bold=True, color=ACCENT)

    p = doc.add_paragraph()
    fmt_para(p, before=0, after=0, line=1.05)
    add_run(p, d["name"], size=27, bold=True, color=PRIMARY_DARK)
    add_run(p, "  " + d["en"], size=10.5, color=MUTED, name_en="Georgia")
    add_run(p, "    " + d["title"], size=11.5, bold=True, color=PRIMARY)

    # thin accent line
    p = doc.add_paragraph()
    fmt_para(p, before=2, after=5, line=1.0)
    pPr = p._p.get_or_add_pPr()
    pBdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), "18")
    bottom.set(qn("w:space"), "1")
    bottom.set(qn("w:color"), ACCENT)
    pBdr.append(bottom)
    pPr.append(pBdr)
    add_run(p, "", size=1)

    add_tag_pill(doc, d["tag"], CONTENT_W, route=d["route"])

    add_spacer(doc, 3)

    p = doc.add_paragraph()
    fmt_para(p, before=0, after=2, line=1.2)
    add_run(p, "推荐转诊场景  ", size=9.2, bold=True, color=PRIMARY)
    add_run(p, d["scene"], size=9.2, color=INK)

    add_spacer(doc, 2)

    p = doc.add_paragraph()
    fmt_para(p, before=0, after=2, line=1.0, keep_with_next=True)
    add_run(p, "标志性信息", size=10.5, bold=True, color=PRIMARY)
    add_run(p, "   （洁牙师记忆备查，客户面前只挑最贴合的1—2点讲）", size=8.3, color=MUTED)

    for fact in d["facts"]:
        p = doc.add_paragraph()
        fmt_para(p, before=0, after=1.5, line=1.22, left_indent=0.38, first_line_indent=-0.32)
        add_run(p, "• ", size=9.5, bold=True, color=ACCENT)
        add_run(p, fact, size=9.2, color=INK)

    add_spacer(doc, 4)

    # Chairside script box
    tbl, cell = add_single_box(doc, CONTENT_W, MINT, pad=(150, 150, 210, 210), border_color=PRIMARY)
    p = cell.paragraphs[0]
    fmt_para(p, before=0, after=4, line=1.0)
    add_run(p, "椅旁话术", size=10.5, bold=True, color=PRIMARY_DARK)
    add_run(p, "   ｜   对客户说（约30—45秒）", size=8.5, color=MUTED)
    p = cell.add_paragraph()
    fmt_para(p, before=0, after=0, line=1.42)
    add_run(p, "“" + d["script"] + "”", size=10.8, color=INK)

    add_spacer(doc, 5)

    # Short version box
    tbl, cell = add_single_box(doc, CONTENT_W, ACCENT_SOFT, pad=(130, 130, 210, 210))
    p = cell.paragraphs[0]
    fmt_para(p, before=0, after=3, line=1.0)
    add_run(p, "企微 / 短信短版", size=9.5, bold=True, color=ACCENT)
    add_run(p, "   ｜   发给客户或写进预约备注", size=8.3, color=MUTED)
    p = cell.add_paragraph()
    fmt_para(p, before=0, after=0, line=1.3)
    add_run(p, d["short"], size=9.1, color=PRIMARY_DARK)

# ===== Final page: Handoff + Compliance =====
doc.add_page_break()

final_no = total + 1

p = doc.add_paragraph()
fmt_para(p, before=0, after=2, line=1.0)
add_run(p, f"{final_no:02d} / {final_no:02d}  转诊交接与合规提醒", size=8.8, bold=True, color=ACCENT)

p = doc.add_paragraph()
fmt_para(p, before=0, after=8, line=1.1)
add_run(p, "说完医生，别忘了把“下一步”接稳", size=22, bold=True, color=PRIMARY_DARK)

# Handoff box
tbl, cell = add_single_box(doc, CONTENT_W, MINT, pad=(160, 160, 210, 210), border_color=PRIMARY)
p = cell.paragraphs[0]
fmt_para(p, before=0, after=5, line=1.0)
add_run(p, "转诊交接三句话", size=11.5, bold=True, color=PRIMARY_DARK)
handoff = [
    ("记录交接：", "“我把今天洗牙发现的情况和您的顾虑，整理给医生和前台。”"),
    ("预约确认：", "“我先帮您核对医生的出诊时间，和您确认一个方便的面诊时段。”"),
    ("降低压力：", "“今天只是先检查和听方案，具体怎么治疗，由医生当面和您商量。”"),
]
for label, text in handoff:
    p = cell.add_paragraph()
    fmt_para(p, before=0, after=5, line=1.32)
    add_run(p, label, size=9.8, bold=True, color=ACCENT)
    add_run(p, text, size=10, color=INK)

add_spacer(doc, 10)

p = doc.add_paragraph()
fmt_para(p, before=0, after=4, line=1.0)
add_run(p, "合规与边界提醒", size=13, bold=True, color=PRIMARY)

rules = [
    ("只讲事实，不编造资历", "所有介绍均来自所给医生简介，不添加“主任”“教授”“学科带头人”等未注明的头衔，不虚构案例数或学会任职。"),
    ("不替医生下诊断", "洁牙师只负责说明观察到的现象和转诊建议；具体诊断、术式、费用、疗程由医生面诊和拍片后判断。"),
    ("不承诺疗效、不拔高", "避免“保证治好、绝对不痛、零风险、一次解决、最好、第一”等绝对化或保证性表述；手册中的“优先转诊”仅用于内部安排，对客户不使用“首选”“最好”等说法；用“先评估、听方案”替代。"),
    ("保护隐私与合规宣传", "不在朋友圈或群聊擅自发布客户牙齿照片、病例和聊天记录；引用医生病例时遵守门诊及医疗广告合规要求。"),
    ("出诊与费用以当日为准", "医生出诊时间、号源、价格与优惠以门诊当日排班和正式告知为准；客户追问细节时，回答“我帮您记录，由医生当面详细解答”。"),
]
for i, (title, desc) in enumerate(rules, start=1):
    p = doc.add_paragraph()
    fmt_para(p, before=0, after=5, line=1.3, left_indent=0.1)
    add_run(p, f"{i:02d}  ", size=9.2, bold=True, color=ACCENT)
    add_run(p, title + "｜", size=9.8, bold=True, color=PRIMARY_DARK)
    add_run(p, desc, size=9.3, color=INK)

add_spacer(doc, 8)

# Source note
tbl, cell = add_single_box(doc, CONTENT_W, MINT_2, pad=(120, 120, 180, 180))
p = cell.paragraphs[0]
fmt_para(p, before=0, after=3, line=1.3)
add_run(p, "资料来源：", size=8.6, bold=True, color=PRIMARY)
add_run(
    p,
    f"本手册根据2026年12月提供的医生简介图片（其中李坤明医生含一张出诊海报）整理，共{total}位医生。"
    "未对医生资历进行外部核验；如简介更新或与门诊最新公示不一致，以门诊正式发布及医生本人确认的信息为准。",
    size=8.5,
    color=MUTED,
)

doc.save(OUT_PATH)
print("Saved:", OUT_PATH, "| doctors:", total)
