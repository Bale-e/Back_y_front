import subprocess, os

def test_string(s):
    html = f"""<!DOCTYPE html><html><head><meta charset="utf-8"><script src="mermaid.min.js"></script></head><body><div id="diagram" class="mermaid">{s}</div><script>mermaid.initialize({{ startOnLoad: true }});</script></body></html>"""
    with open("test_sub.html", "w", encoding="utf-8") as f:
        f.write(html)
    cmd = [r'C:\Program Files\Google\Chrome\Application\chrome.exe', '--headless=new', '--disable-gpu', '--dump-dom', f'file:///{os.path.abspath("test_sub.html")}']
    res = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8')
    return "Syntax error in text" not in res.stdout

print("Testing title:", test_string("""stateDiagram-v2
title Universo del Sistema
[*] --> A
A --> [*]
"""))

print("Testing brackets in label:", test_string("""stateDiagram-v2
[*] --> A : [Parametros validos]
A --> [*]
"""))

print("Testing composite states:", test_string("""stateDiagram-v2
[*] --> A
state A {
    [*] --> SubA
    SubA --> [*]
}
A --> [*]
"""))
