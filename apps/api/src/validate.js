// Request validation with zod: parse(schema, req.body) returns clean data or throws a 400.
import { badRequest } from './errors.js';

export function parse(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success) {
    const details = result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    throw badRequest(details[0]?.message || 'Invalid request', details);
  }
  return result.data;
}
