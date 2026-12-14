import subprocess, os

lines = [l for l in open("test_rich_state.py", encoding="utf-8").read().split('test_rich = """')[1].split('"""')[0].splitlines() if l.strip()]

def test_lines(sub_lines):
    content = "\n".join(sub_lines)
    html = f"""<!DOCTYPE html><html><head><meta charset="utf-8"><script src="mermaid.min.js"></script></head><body><div id="diagram" class="mermaid">{content}</div><script>mermaid.initialize({{ startOnLoad: true }});</script></body></html>"""
    with open("test_sub.html", "w", encoding="utf-8") as f:
        f.write(html)
    cmd = [r'C:\Program Files\Google\Chrome\Application\chrome.exe', '--headless=new', '--disable-gpu', '--dump-dom', f'file:///{os.path.abspath("test_sub.html")}']
    res = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8')
    return "Syntax error in text" not in res.stdout

curr = [lines[0]]
for i in range(1, len(lines)):
    test = curr + [lines[i]]
    if not test_lines(test):
        print(f"Failed at line {i}: {lines[i]}")
        break
    curr = test
