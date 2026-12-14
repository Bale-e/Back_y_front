const fs = require('fs');
const { execSync } = require('child_process');

function check(code) {
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><script src="mermaid.min.js"></script></head><body><div id="diagram" class="mermaid">${code}</div><script>mermaid.initialize({ startOnLoad: true });</script></body></html>`;
  fs.writeFileSync('test_sub.html', html);
  const cwd = process.cwd().replace(/\\/g, '/');
  const out = execSync(`"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --headless=new --disable-gpu --dump-dom "file:///${cwd}/test_sub.html"`, { encoding: 'utf8' });
  return !out.includes('Syntax error in text');
}

console.log("With colon in label:", check(`stateDiagram-v2
A --> B : [Cache Hit: En RAM]
`));

console.log("Without colon in label:", check(`stateDiagram-v2
A --> B : [Cache Hit - En RAM]
`));
