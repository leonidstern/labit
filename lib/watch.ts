// A folder and everything under it, watched. fs.watch(dir, { recursive: true }) does it on macOS and Windows; on Linux,
// Node's own version follows each file, so a file replaced by a rename (how the lab writes a board, and how many editors
// and tools save) is seen once and never again: the second save of a page, or of a board, is silent. There each folder gets
// its own plain watcher, which sees every rename, and one is added as a folder appears (and let go as it goes). Folders
// that skip() names are not watched at all (a project's node_modules would be thousands). A computer out of watchers
// (Linux allows 8192 per user by default, and an editor or a dev server may hold them all) lets the first folders
// through and refuses the rest, which used to be silent: lost(n) is told once, after the first sweep, how many.
import fs from 'node:fs';
import path from 'node:path';

type Handler = (event: string, file: string) => void;

/** A file under root (in a skipped folder) the watcher writes now and then to know it still hears; healed() is told when it
 *  had stopped and was started again. */
type Probe = { file: string; healed: () => void; every?: number; wait?: number };

/** onEvent(event, file): file is relative to root, as fs.watch's recursive watcher reports it. */
export function watchTree(root: string, onEvent: Handler, skip: (rel: string) => boolean = () => false, lost: (n: number) => void = () => {}, probe?: Probe): { close: () => void } {
  const skipped = (rel: string) => rel.split(path.sep).some((_, i, parts) => skip(parts.slice(0, i + 1).join(path.sep)));
  if (process.platform !== 'linux') {
    // The native watcher sees everything under root: what skip() names is dropped here, as on Linux it is never watched.
    // On macOS it can stop hearing anything, with no error, while the lab runs on (Leo, 30 Nov: the pages lab, up for half
    // an hour, reloaded no page on a save; a lab started on a copy of the folder did). So it writes its probe file every
    // 15 s, and one it doesn't hear within 5 s means it has stopped: it is made again, and healed() said.
    let w: fs.FSWatcher;
    let heard = 0;
    let closed = false;
    const start = () => {
      w = fs.watch(root, { recursive: true }, (event, file) => {
        if (!file) return;
        const rel = String(file);
        if (probe && path.resolve(root, rel) === probe.file) return void (heard = Date.now());
        if (!skipped(rel)) onEvent(event, rel);
      });
      w.on('error', () => !closed && heal()); // (unheard, an error closed it for good)
    };
    const heal = () => {
      try {
        w.close();
      } catch {}
      start();
      probe?.healed();
    };
    start();
    let timer: NodeJS.Timeout | undefined;
    if (probe) {
      timer = setInterval(() => {
        const at = Date.now();
        try {
          fs.writeFileSync(probe.file, String(at));
        } catch {
          return; // its folder is gone: nothing to tell by
        }
        setTimeout(() => !closed && heard < at && heal(), probe.wait ?? 5000).unref();
      }, probe.every ?? 15_000);
      timer.unref();
    }
    return {
      close: () => {
        closed = true;
        clearInterval(timer);
        w.close();
      },
    };
  }
  const watchers = new Map<string, fs.FSWatcher>();
  let refused = 0;
  const drop = (dir: string) => {
    watchers.get(dir)?.close();
    watchers.delete(dir);
  };
  const add = (dir: string, fresh = false) => {
    if (watchers.has(dir)) return;
    const rel = path.relative(root, dir);
    if (rel && skip(rel)) return;
    let w: fs.FSWatcher;
    try {
      w = fs.watch(dir, (event, name) => {
        if (!name) return;
        const sub = path.join(dir, String(name));
        onEvent(event, path.join(rel, String(name)));
        if (event !== 'rename') return;
        // A folder that went, or was replaced: its old watchers, and those of every folder in it, follow what is gone.
        for (const d of Array.from(watchers.keys())) if (d === sub || d.startsWith(sub + path.sep)) drop(d);
        try {
          if (fs.statSync(sub).isDirectory()) add(sub, true);
        } catch {}
      });
    } catch (e) {
      if (!rel) throw e; // the folder itself can't be watched (it isn't there): the caller says so, as fs.watch does
      if (/^(ENOSPC|EMFILE|ENFILE)$/.test((e as NodeJS.ErrnoException).code || '')) refused++;
      return;
    }
    w.on('error', () => drop(dir));
    watchers.set(dir, w);
    try {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        // A folder that has just appeared may already hold files, written before its watcher was there: say so.
        if (fresh) onEvent('rename', path.join(rel, e.name));
        if (e.isDirectory()) add(path.join(dir, e.name), fresh);
      }
    } catch {}
  };
  add(root);
  if (refused) lost(refused);
  return { close: () => [...watchers.keys()].forEach(drop) };
}
