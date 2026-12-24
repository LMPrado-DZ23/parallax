import fs from 'node:fs';
import path from 'node:path';

/** Scan each PATH directory once and retain the original per-command PATH order. */
export function locateCommandsOnPath(names, env = process.env) {
  const uniqueNames = [...new Set(names)];
  const dirs = String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean);
  const extensions = process.platform === 'win32'
    ? [...new Set([...String(env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';'), '.PS1'].filter(Boolean).map(ext => ext.toLowerCase()))]
    : [''];
  const candidates = new Map(uniqueNames.map(name => [name, process.platform === 'win32' && path.extname(name)
    ? [name] : extensions.map(ext => `${name}${ext}`)]));
  const matches = new Map(uniqueNames.map(name => [name, []]));
  const seen = new Map(uniqueNames.map(name => [name, new Set()]));

  for (const dir of dirs) {
    let files;
    try {
      files = new Map(fs.readdirSync(dir).map(file => {
        const name = typeof file === 'string' ? file : file.name;
        return [process.platform === 'win32' ? name.toLowerCase() : name, name];
      }));
    } catch { continue; }
    for (const name of uniqueNames) {
      for (const candidate of candidates.get(name)) {
        const file = files.get(process.platform === 'win32' ? candidate.toLowerCase() : candidate);
        if (!file) continue;
        const full = path.join(dir, file);
        try {
          if (!fs.statSync(full).isFile()) continue;
          if (process.platform !== 'win32') fs.accessSync(full, fs.constants.X_OK);
          const resolved = path.resolve(full);
          const identity = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
          if (!seen.get(name).has(identity)) {
            seen.get(name).add(identity);
            matches.get(name).push(resolved);
          }
        } catch { /* continue search */ }
      }
    }
  }
  return matches;
}
