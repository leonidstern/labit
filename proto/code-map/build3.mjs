import fs from 'node:fs';
const [data, map, head, body, out] = process.argv.slice(2);
const esc = (s) => s.replace(/<\//g, '<\\/');
const html = fs.readFileSync(head, 'utf8').replace('__DATA__', () => esc(fs.readFileSync(data, 'utf8'))).replace('__MAP__', () => esc(JSON.stringify(JSON.parse(fs.readFileSync(map, 'utf8'))))) + fs.readFileSync(body, 'utf8');
fs.writeFileSync(out, html.replace(/�/g, '◇'));
