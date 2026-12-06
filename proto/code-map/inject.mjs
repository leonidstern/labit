// node inject.mjs data.json review.json out.json — puts an agent's review notes into the map data, dropping any whose file or line doesn't exist
import fs from 'node:fs';
const [, , dataF, revF, outF] = process.argv; const D = JSON.parse(fs.readFileSync(dataF, 'utf8')); const R = JSON.parse(fs.readFileSync(revF, 'utf8'));
const notes = Array.isArray(R) ? R : R.notes, sha = R.sha || '';
const byP = new Map(D.files.map((f) => [f.p, f])); let drop = 0;
const ok = notes.filter((n) => { const fs_ = (n.files || []).filter((x) => { const f = byP.get(x.p); return f && x.l >= 1 && x.l <= (f.L || f.lines || []).length + 1; }); if (!fs_.length) { drop++; console.error('drop', n.part, n.title, JSON.stringify(n.files)); return false; } n.files = fs_; return true; });
D.meta.review = { sha, notes: ok }; fs.writeFileSync(outF, JSON.stringify(D)); console.log(`${ok.length} notes in, ${drop} dropped`);
