import fs from 'node:fs';
import path from 'node:path';

// Replace a generated directory only after the new one is complete. Overlaying
// a previous build can leave stale guide pages or Defold archive chunks behind.
export async function stageBuild(output, populate) {
  const parent = path.dirname(output);
  fs.mkdirSync(parent, {recursive:true});
  const temp = fs.mkdtempSync(path.join(parent, '.threefold-build-'));
  const previous = path.join(temp, 'previous');
  const next = path.join(temp, 'next');
  let keepBackup = false;
  try {
    fs.mkdirSync(next);
    await populate(next);
    if (fs.existsSync(output)) fs.renameSync(output, previous);
    try {
      fs.renameSync(next, output);
    } catch (error) {
      if (fs.existsSync(previous)) {
        keepBackup = true;
        fs.renameSync(previous, output);
        keepBackup = false;
      }
      throw error;
    }
    return output;
  } finally {
    if (!keepBackup) fs.rmSync(temp, {recursive:true,force:true});
  }
}
