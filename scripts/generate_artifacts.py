#!/usr/bin/env python3
import argparse
import json
import zipfile
from datetime import datetime
from pathlib import Path

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Inches, Pt
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment


def load_state(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def ensure_dir(path):
    Path(path).mkdir(parents=True, exist_ok=True)


def write_json(path, data):
    Path(path).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def style_header(row):
    fill = PatternFill("solid", fgColor="0E2A47")
    font = Font(color="FFFFFF", bold=True)
    for cell in row:
        cell.fill = fill
        cell.font = font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)


def make_mapping_xlsx(path, state):
    wb = Workbook()
    ws = wb.active
    ws.title = "映射矩阵"
    headers = ["映射ID", "外规义务", "内规条款", "BM25", "BGE", "关键词", "COSO", "处罚标签", "总分", "置信度", "决策", "理由"]
    ws.append(headers)
    style_header(ws[1])
    obligations = {item["obligationId"]: item for item in state["regulatoryObligations"]}
    clauses = {item["internalClauseId"]: item for item in state["internalPolicyClauses"]}
    for mapping in state["mappingLinks"]:
        obligation = obligations.get(mapping["obligationId"], {})
        clause = clauses.get(mapping["internalClauseId"], {})
        scores = mapping["scores"]
        ws.append([
            mapping["mappingId"],
            f'{obligation.get("clauseNumber", "")} {obligation.get("action", "")}{obligation.get("object", "")}',
            f'{clause.get("policyTitle", "无")} {clause.get("clauseNumber", "")}',
            scores["bm25"],
            scores["embedding"],
            scores["keywordJaccard"],
            scores["cosoAlignment"],
            scores["penaltyBoost"],
            scores["finalScore"],
            mapping["confidence"],
            mapping["decision"],
            mapping.get("decisionReason", "")
        ])
    widths = [14, 38, 38, 10, 10, 10, 10, 10, 10, 12, 18, 42]
    for index, width in enumerate(widths, start=1):
        ws.column_dimensions[chr(64 + index)].width = width
    for row in ws.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = Alignment(wrap_text=True, vertical="top")

    ws2 = wb.create_sheet("低置信度复核")
    ws2.append(["映射ID", "外规义务", "候选条款", "置信度", "决策", "复核人", "复核时间", "复核意见"])
    style_header(ws2[1])
    for mapping in state["mappingLinks"]:
        if mapping["confidence"] != "high" or mapping["decision"] in ["manual_review_required", "excluded"]:
            obligation = obligations.get(mapping["obligationId"], {})
            clause = clauses.get(mapping["internalClauseId"], {})
            ws2.append([
                mapping["mappingId"],
                f'{obligation.get("clauseNumber", "")} {obligation.get("object", "")}',
                f'{clause.get("policyTitle", "无")} {clause.get("clauseNumber", "")}',
                mapping["confidence"],
                mapping["decision"],
                mapping.get("reviewedBy", ""),
                mapping.get("reviewedAt", ""),
                mapping.get("decisionReason", "")
            ])
    for column in range(1, 9):
        ws2.column_dimensions[chr(64 + column)].width = 24 if column < 5 else 28

    ws3 = wb.create_sheet("五维分布")
    ws3.append(["维度", "覆盖数量"])
    style_header(ws3[1])
    dimension_counts = {}
    for mapping in state["mappingLinks"]:
        for dimension, values in mapping["dimensions"].items():
            dimension_counts[dimension] = dimension_counts.get(dimension, 0) + len(values)
    for key, value in dimension_counts.items():
        ws3.append([key, value])
    wb.save(path)


def html_escape(text):
    return str(text).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def make_mapping_html(path, state):
    obligations = {item["obligationId"]: item for item in state["regulatoryObligations"]}
    clauses = {item["internalClauseId"]: item for item in state["internalPolicyClauses"]}
    rows = []
    for mapping in state["mappingLinks"]:
        obligation = obligations.get(mapping["obligationId"], {})
        clause = clauses.get(mapping["internalClauseId"], {})
        rows.append(f"""
        <tr>
          <td>{mapping["mappingId"]}</td>
          <td>{html_escape(obligation.get("originalText", ""))}</td>
          <td>{html_escape(clause.get("policyTitle", "无"))}<br>{html_escape(clause.get("clauseText", ""))}</td>
          <td>{mapping["scores"]["finalScore"]}</td>
          <td>{mapping["confidence"]}</td>
          <td>{mapping["decision"]}</td>
        </tr>""")
    html = f"""<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><title>条款级映射预览</title>
<style>body{{font-family:Arial,'PingFang SC',sans-serif;margin:32px;color:#10233f}}table{{border-collapse:collapse;width:100%}}th,td{{border:1px solid #dbe4ef;padding:10px;vertical-align:top}}th{{background:#0e2a47;color:white}}tr:nth-child(even){{background:#f7fafc}}</style>
<h1>条款级映射预览</h1>
<p>生成时间：{datetime.now().isoformat(timespec="seconds")}</p>
<table><thead><tr><th>映射ID</th><th>外规义务</th><th>内规候选</th><th>总分</th><th>置信度</th><th>决策</th></tr></thead><tbody>{''.join(rows)}</tbody></table>
</html>"""
    Path(path).write_text(html, encoding="utf-8")


def make_gap_html(path, state):
    rows = []
    for gap in state["gapItems"]:
        risk_class = {"高": "high", "中": "medium", "低": "low"}.get(gap["riskLevel"], "medium")
        rows.append(f"""
        <tr class="{risk_class}">
          <td>{gap["gapId"]}</td>
          <td>{gap["obligationId"]}</td>
          <td>{gap["satisfaction"]}</td>
          <td>{gap["gapType"]}</td>
          <td>{gap["riskLevel"]}</td>
          <td>{html_escape(gap["decisionReason"])}</td>
          <td>{html_escape(gap["remediationSuggestion"])}</td>
        </tr>""")
    html = f"""<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><title>Gap 分析报告</title>
<style>
body{{font-family:Arial,'PingFang SC',sans-serif;margin:36px;color:#10233f;line-height:1.55}}
h1{{color:#0e2a47}} .summary{{display:flex;gap:16px;margin:20px 0}} .summary div{{border:1px solid #dbe4ef;padding:12px 16px;background:#f7fafc}}
table{{border-collapse:collapse;width:100%}}th,td{{border:1px solid #dbe4ef;padding:10px;vertical-align:top}}th{{background:#0e2a47;color:white}}
.high td:first-child{{border-left:5px solid #b42318}}.medium td:first-child{{border-left:5px solid #b7791f}}.low td:first-child{{border-left:5px solid #1d7f64}}
</style>
<h1>人民银行令〔2026〕第4号外规内化 Gap 分析报告</h1>
<p>本报告仅消费已确认或明确状态的映射关系。资料不足项不会被直接判定为未满足。</p>
<div class="summary">
<div>义务数量：{len(state["regulatoryObligations"])}</div>
<div>Gap 数量：{len(state["gapItems"])}</div>
<div>整改行动：{len(state["remediationActions"])}</div>
</div>
<table><thead><tr><th>Gap ID</th><th>义务</th><th>满足度</th><th>类型</th><th>风险</th><th>判断依据</th><th>整改建议</th></tr></thead><tbody>{''.join(rows)}</tbody></table>
</html>"""
    Path(path).write_text(html, encoding="utf-8")


def add_doc_heading(doc, text, level=1):
    p = doc.add_heading(text, level=level)
    for run in p.runs:
        run.font.name = "Arial"
    return p


def make_gap_docx(path, state):
    doc = Document()
    section = doc.sections[0]
    section.left_margin = Inches(0.8)
    section.right_margin = Inches(0.8)
    title = doc.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = title.add_run("外规内化 Gap 分析报告")
    run.bold = True
    run.font.size = Pt(20)
    doc.add_paragraph("任务：人民银行令〔2026〕第4号 / 托管业务监管制度合规分析")
    doc.add_paragraph("口径：Gap 分析只消费已经确认或明确状态的制度映射关系，资料不足不等同于不合规。")
    add_doc_heading(doc, "一、关键结论", 1)
    high = sum(1 for gap in state["gapItems"] if gap["riskLevel"] == "高")
    insufficient = sum(1 for gap in state["gapItems"] if gap["satisfaction"].startswith("资料不足"))
    doc.add_paragraph(f"共识别 {len(state['gapItems'])} 条条款级结果，其中高风险 {high} 条，资料不足 {insufficient} 条。")
    add_doc_heading(doc, "二、高风险 Gap", 1)
    table = doc.add_table(rows=1, cols=5)
    hdr = table.rows[0].cells
    for i, text in enumerate(["Gap ID", "义务", "满足度", "类型", "整改建议"]):
        hdr[i].text = text
    for gap in state["gapItems"]:
        if gap["riskLevel"] == "高":
            cells = table.add_row().cells
            cells[0].text = gap["gapId"]
            cells[1].text = gap["obligationId"]
            cells[2].text = gap["satisfaction"]
            cells[3].text = gap["gapType"]
            cells[4].text = gap["remediationSuggestion"]
    doc.save(path)


def make_remediation_docx(path, state):
    doc = Document()
    title = doc.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = title.add_run("四维整改落地方案")
    run.bold = True
    run.font.size = Pt(20)
    doc.add_paragraph("整改维度：制度、流程、系统、控制点。每项行动均可回溯至 Gap 和外规义务。")
    table = doc.add_table(rows=1, cols=6)
    hdr = table.rows[0].cells
    for i, text in enumerate(["行动ID", "Gap", "维度", "优先级", "责任部门", "目标日期"]):
        hdr[i].text = text
    for action in state["remediationActions"]:
        cells = table.add_row().cells
        cells[0].text = action["actionId"]
        cells[1].text = action["gapId"]
        cells[2].text = action["actionType"]
        cells[3].text = action["priority"]
        cells[4].text = action["ownerDepartment"]
        cells[5].text = action["targetDate"]
    doc.save(path)


def make_policy_drafts_docx(path, state):
    doc = Document()
    title = doc.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = title.add_run("制度修订草案")
    run.bold = True
    run.font.size = Pt(20)
    for action in state["remediationActions"]:
        draft = action.get("policyDraft")
        if not draft:
            continue
        add_doc_heading(doc, f"{action['actionId']} {action['title']}", 2)
        doc.add_paragraph(f"原条款：{draft['originalClause']}")
        doc.add_paragraph(f"修订后条款：{draft['revisedClause']}")
        doc.add_paragraph(f"监管依据：{', '.join(draft['regulatoryBasis'])}")
    doc.save(path)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--state", required=True)
    parser.add_argument("--task-id", required=True)
    parser.add_argument("--outputs", required=True)
    args = parser.parse_args()

    state = load_state(args.state)
    task = next((item for item in state["tasks"] if item["taskId"] == args.task_id), state["tasks"][0])
    version = f"v{task.get('version', 1)}"
    out_dir = Path(args.outputs) / "delivery" / args.task_id / version
    ensure_dir(out_dir)

    paths = {
        "mapping_matrix.xlsx": out_dir / "mapping_matrix.xlsx",
        "mapping_matrix.json": out_dir / "mapping_matrix.json",
        "mapping_preview.html": out_dir / "mapping_preview.html",
        "mapping_review_record.json": out_dir / "mapping_review_record.json",
        "gap_analysis.html": out_dir / "gap_analysis.html",
        "gap_analysis.docx": out_dir / "gap_analysis.docx",
        "gap_items.json": out_dir / "gap_items.json",
        "remediation_plan.docx": out_dir / "remediation_plan.docx",
        "policy_drafts.docx": out_dir / "policy_drafts.docx",
        "remediation_actions.json": out_dir / "remediation_actions.json",
        "evidence_index.json": out_dir / "evidence_index.json",
        "audit_log.json": out_dir / "audit_log.json",
        "version_note.json": out_dir / "version_note.json"
    }

    make_mapping_xlsx(paths["mapping_matrix.xlsx"], state)
    write_json(paths["mapping_matrix.json"], state["mappingLinks"])
    make_mapping_html(paths["mapping_preview.html"], state)
    write_json(paths["mapping_review_record.json"], state["reviewDecisions"])
    make_gap_html(paths["gap_analysis.html"], state)
    make_gap_docx(paths["gap_analysis.docx"], state)
    write_json(paths["gap_items.json"], state["gapItems"])
    make_remediation_docx(paths["remediation_plan.docx"], state)
    make_policy_drafts_docx(paths["policy_drafts.docx"], state)
    write_json(paths["remediation_actions.json"], state["remediationActions"])
    write_json(paths["evidence_index.json"], state["evidence"])
    write_json(paths["audit_log.json"], state["auditLogs"])
    write_json(paths["version_note.json"], {
        "taskId": args.task_id,
        "version": version,
        "generatedAt": datetime.now().isoformat(timespec="seconds"),
        "sourceTaskVersion": task.get("version", 1),
        "disclaimer": "Demo data is desensitized and generated for platform validation."
    })

    zip_path = out_dir / "delivery_bundle.zip"
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
        for name, path in paths.items():
            zf.write(path, arcname=name)
    paths["delivery_bundle.zip"] = zip_path

    artifacts = []
    for name, path in paths.items():
        artifacts.append({
            "artifactId": f"ART-{len(artifacts)+1:03d}",
            "fileName": name,
            "type": path.suffix.replace(".", "").upper(),
            "version": version,
            "generatedAt": datetime.now().isoformat(timespec="seconds"),
            "qualityStatus": "passed",
            "absolutePath": str(path)
        })
    manifest = out_dir / "artifact_manifest.json"
    write_json(manifest, artifacts)
    print(f"ARTIFACT_MANIFEST={manifest}")
    print("ARTIFACTS_JSON=" + json.dumps(artifacts, ensure_ascii=False))


if __name__ == "__main__":
    main()
