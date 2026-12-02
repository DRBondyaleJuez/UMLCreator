/**
 * Turns Zod schema errors into Issues.
 */
import type { ZodError } from 'zod';
import { formatPath, type Issue } from './issues.js';

export function schemaIssues(
  error: ZodError,
  _input: unknown,
  prefix: (string | number)[] = [],
): Issue[] {
  return error.issues.map((zi) => ({
    severity: 'error',
    code: 'schema',
    path: formatPath([...prefix, ...zi.path]),
    message: `${formatPath([...prefix, ...zi.path])}: ${zi.message}`,
  }));
}
