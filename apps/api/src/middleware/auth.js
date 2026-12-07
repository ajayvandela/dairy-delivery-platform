// JWT sessions. The token carries the user id and role; routes declare which roles may call them.
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { forbidden, unauthorized } from '../errors.js';

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, config.JWT_SECRET, { expiresIn: '30d' });
}

// Usage: router.get('/x', requireRole('consumer'), handler)  ->  req.user = { id, role }
export function requireRole(...roles) {
  return (req, _res, next) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return next(unauthorized('Missing sign-in token'));

    try {
      const payload = jwt.verify(token, config.JWT_SECRET);
      if (roles.length && !roles.includes(payload.role)) return next(forbidden());
      req.user = { id: payload.sub, role: payload.role };
      return next();
    } catch {
      return next(unauthorized());
    }
  };
}
