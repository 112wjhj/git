# -*- coding: utf-8 -*-
"""全量 OCR：333 页扫描版词汇书 → _ocr_pages.jsonl（每页一行 JSON）"""
import json, fitz
from rapidocr_onnxruntime import RapidOCR

PDF = r'D:\BaiduNetdiskDownload\27刘晓艳《你还在背单词吗？》.pdf'
OUT = r'd:\七遍词\_ocr_pages.jsonl'
LOG = r'd:\七遍词\_ocr_progress.log'

ocr = RapidOCR()
doc = fitz.open(PDF)
total = doc.page_count

with open(OUT, 'w', encoding='utf-8') as out:
    for pno in range(total):
        try:
            pix = doc[pno].get_pixmap(dpi=200)
            result, _ = ocr(pix.tobytes('png'))
            lines = []
            if result:
                for box, text, conf in result:
                    lines.append([int(box[0][0]), int(box[0][1]), int(box[2][0]), int(box[2][1]), text])
            out.write(json.dumps({'p': pno, 'lines': lines}, ensure_ascii=False) + '\n')
        except Exception as e:
            out.write(json.dumps({'p': pno, 'lines': [], 'err': str(e)}, ensure_ascii=False) + '\n')
        out.flush()
        if pno % 5 == 0:
            with open(LOG, 'w', encoding='utf-8') as lg:
                lg.write(f'{pno + 1}/{total}')

with open(LOG, 'w', encoding='utf-8') as lg:
    lg.write('DONE')
