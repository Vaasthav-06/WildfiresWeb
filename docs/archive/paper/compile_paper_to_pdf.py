import os
import re
import subprocess
import markdown

def compile_pdf():
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    md_path = os.path.join(base_dir, "research.md")
    html_path = os.path.join(base_dir, "research_ieee.html")
    pdf_path = os.path.join(base_dir, "wildfire_ieee_paper.pdf")

    with open(md_path, "r", encoding="utf-8") as f:
        md_text = f.read()

    # Convert markdown to html with tables and fenced_code
    html_body = markdown.markdown(
        md_text,
        extensions=["tables", "fenced_code", "nl2br", "sane_lists"]
    )

    template = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Wildfire Prediction and Encroachment Detection System</title>
<!-- MathJax for rendering TeX formulas -->
<script>
window.MathJax = {{
  tex: {{
    inlineMath: [['$', '$'], ['\\\\(', '\\\\)']],
    displayMath: [['$$', '$$'], ['\\\\[', '\\\\]']],
    processEscapes: true
  }}
}};
</script>
<script id="MathJax-script" async src="https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-chtml.js"></script>

<style>
@page {{
  size: A4 portrait;
  margin: 18mm 16mm 20mm 16mm;
}}

body {{
  font-family: "Times New Roman", Times, "Nimbus Roman No9 L", serif;
  font-size: 9.5pt;
  line-height: 1.35;
  color: #111;
  background: #fff;
  margin: 0;
  padding: 0;
  text-align: justify;
}}

.journal-header {{
  font-size: 8.5pt;
  color: #444;
  border-bottom: 0.75pt solid #888;
  padding-bottom: 4px;
  margin-bottom: 16px;
  display: flex;
  justify-content: space-between;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}}

h1 {{
  font-size: 17pt;
  font-weight: bold;
  text-align: center;
  margin: 0 0 10px 0;
  line-height: 1.25;
}}

p b {{
  font-weight: bold;
}}

h2 {{
  font-size: 11pt;
  font-weight: bold;
  text-transform: uppercase;
  margin-top: 14px;
  margin-bottom: 6px;
  border-bottom: 0.75pt solid #000;
  padding-bottom: 2px;
  break-after: avoid;
  letter-spacing: 0.03em;
}}

h3 {{
  font-size: 10pt;
  font-weight: bold;
  margin-top: 10px;
  margin-bottom: 4px;
  break-after: avoid;
}}

h4 {{
  font-size: 9.5pt;
  font-weight: bold;
  font-style: italic;
  margin-top: 8px;
  margin-bottom: 3px;
  break-after: avoid;
}}

p {{
  margin: 0 0 6px 0;
}}

/* Pre / Code Blocks */
pre {{
  background: #f4f5f7;
  border: 0.5pt solid #d1d5db;
  border-radius: 3px;
  padding: 6px 8px;
  font-family: "Courier New", Courier, monospace;
  font-size: 7pt;
  line-height: 1.2;
  overflow-x: auto;
  break-inside: avoid;
  margin: 8px 0;
}}

code {{
  font-family: "Courier New", Courier, monospace;
  font-size: 8pt;
  background: #f1f3f5;
  padding: 1px 3px;
  border-radius: 2px;
}}

/* Tables (IEEE Booktabs style) */
table {{
  width: 100%;
  border-collapse: collapse;
  font-size: 8pt;
  line-height: 1.25;
  margin: 10px 0 14px 0;
  break-inside: avoid;
  border-top: 1.2pt solid #000;
  border-bottom: 1.2pt solid #000;
}}

th {{
  border-bottom: 0.75pt solid #000;
  padding: 4px 6px;
  font-weight: bold;
  text-align: left;
  background: #f8fafc;
}}

td {{
  padding: 4px 6px;
  border-bottom: 0.25pt solid #e5e7eb;
}}

tr:last-child td {{
  border-bottom: none;
}}

ul, ol {{
  margin: 0 0 6px 0;
  padding-left: 20px;
}}

li {{
  margin-bottom: 3px;
}}

ol li {{
  font-size: 8.5pt;
  line-height: 1.25;
  margin-bottom: 4px;
}}

hr {{
  border: none;
  border-top: 0.5pt solid #cbd5e1;
  margin: 14px 0;
}}
</style>
</head>
<body>

<div class="journal-header">
  <span>IEEE Transactions on Geoscience and Remote Sensing</span>
  <span>Research Article · Computational Environmental Intelligence</span>
</div>

{html_body}

</body>
</html>
"""

    with open(html_path, "w", encoding="utf-8") as f:
        f.write(template)

    print(f"Generated HTML at: {html_path}")

    # Use Google Chrome or Edge to print to PDF
    chrome_exe = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
    edge_exe = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
    browser = chrome_exe if os.path.exists(chrome_exe) else edge_exe

    file_url = f"file:///{html_path.replace(os.sep, '/')}"
    cmd = [
        browser,
        "--headless=new",
        "--disable-gpu",
        "--run-all-compositor-stages-before-draw",
        "--virtual-time-budget=9000",
        "--no-pdf-header-footer",
        f"--print-to-pdf={pdf_path}",
        file_url
    ]

    print("Running headless browser to compile PDF...")
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode == 0 and os.path.exists(pdf_path):
        size_kb = os.path.getsize(pdf_path) / 1024
        print(f"SUCCESS: Compiled PDF to {pdf_path} ({size_kb:.1f} KB)")
    else:
        print(f"ERROR: {res.stderr}")

if __name__ == "__main__":
    compile_pdf()
