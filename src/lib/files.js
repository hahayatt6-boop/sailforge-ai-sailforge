import path from 'node:path';

import { ValidationError } from './errors.js';

export function safeFileName(name) {
  const base = path.basename(String(name ?? '')).normalize('NFKC');
  const safe = base
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 120);

  return safe || 'file';
}

export function resolveInside(root, name) {
  const resolvedRoot = path.resolve(root);
  const target = path.resolve(resolvedRoot, name);
  const relative = path.relative(resolvedRoot, target);

  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new ValidationError('Path is outside data directory');
  }

  return target;
}
