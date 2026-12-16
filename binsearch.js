const fs = require('fs');
const { execSync } = require('child_process');

const pyContent = fs.readFileSync('test_rich_state.py', 'utf8');
const full = pyContent.split('test_rich = """')[1].split('"""')[0];
const lines = full.split('\n').filter(l => l.trim());

function check(slice) {
  const code = slice.join('\n');
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><script src="mermaid.min.js"></script></head><body><div id="diagram" class="mermaid">${code}</div><script>mermaid.initialize({ startOnLoad: true });</script></body></html>`;
  fs.writeFileSync('test_sub.html', html);
  try {
    const cwd = process.cwd().replace(/\\/g, '/');
    const out = execSync(`"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --headless=new --disable-gpu --dump-dom "file:///${cwd}/test_sub.html"`, { encoding: 'utf8' });
    return !out.includes('Syntax error in text');
  } catch (e) {
    return false;
  }
}

let low = 1, high = lines.length, best = 1;
while (low <= high) {
  let mid = Math.floor((low + high) / 2);
  console.log(`Checking mid=${mid}...`);
  if (check(lines.slice(0, mid))) {
    best = mid;
    low = mid + 1;
  } else {
    high = mid - 1;
  }
}
console.log('Passed up to line:', best);
console.log('Failing line:', lines[best]);
