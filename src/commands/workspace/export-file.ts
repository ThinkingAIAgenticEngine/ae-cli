import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CliValidationError } from '../../core/errors.js';

export function newExportPath(filename: string) {
  const output = path.resolve(filename);
  if (fs.existsSync(output)) throw new CliValidationError('The output path already exists; choose another file.');
  return output;
}
export function writeNewExport(output: string, bytes: Buffer) {
  const temporary = path.join(path.dirname(output), '.ae-export-' + randomUUID() + '.tmp');
  const fd = fs.openSync(temporary, 'wx', 0o600);
  try {
    try { fs.writeFileSync(fd, bytes); } finally { fs.closeSync(fd); }
    fs.linkSync(temporary, output);
  } finally { fs.rmSync(temporary, { force: true }); }
}
