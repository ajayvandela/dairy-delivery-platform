// Sign in. Consumers and riders use phone + OTP (a fixed mock OTP for this demo);
// the admin uses email + password.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query } from '../db.js';
import { config } from '../config.js';
import { parse } from '../validate.js';
import { AppError, forbidden, unauthorized } from '../errors.js';
import { requireRole, signToken } from '../middleware/auth.js';

export const router = Router();

// Accepts "98765 43210", "+91 9876543210", etc. Stores the 10-digit Indian mobile number.
const phoneSchema = z
  .string()
  .transform((v) => v.replace(/\D/g, '').slice(-10))
  .refine((v) => /^[6-9]\d{9}$/.test(v), 'Enter a valid 10-digit mobile number');

function publicUser(user) {
  return { id: user.id, role: user.role, name: user.name, phone: user.phone, email: user.email };
}

router.post('/otp/request', (req, res) => {
  parse(z.object({ phone: phoneSchema }), req.body);
  // A real app would send an SMS here. This demo uses a fixed OTP (see README).
  res.json({ ok: true, message: 'OTP sent. (Demo: the OTP is always the one in the README.)' });
});

router.post('/otp/verify', async (req, res) => {
  const { phone, otp } = parse(z.object({ phone: phoneSchema, otp: z.string().trim() }), req.body);
  if (otp !== config.MOCK_OTP) throw new AppError(401, 'invalid_otp', 'That OTP is incorrect');

  let user = (await query('SELECT * FROM users WHERE phone = $1', [phone])).rows[0];
  if (!user) {
    // First sign-in with a new number creates a consumer account; onboarding collects the rest.
    user = (await query(
      `INSERT INTO users (role, name, phone) VALUES ('consumer', 'New customer', $1)
       ON CONFLICT (phone) DO UPDATE SET phone = EXCLUDED.phone
       RETURNING *`,
      [phone],
    )).rows[0];
  }
  if (user.role === 'admin') throw forbidden('Admins sign in with email and password');
  if (!user.is_active) throw forbidden('This account is disabled');

  let needsOnboarding = false;
  if (user.role === 'consumer') {
    const profile = await query('SELECT 1 FROM customers WHERE user_id = $1', [user.id]);
    needsOnboarding = profile.rowCount === 0;
  }

  res.json({ token: signToken(user), user: publicUser(user), needsOnboarding });
});

router.post('/admin/login', async (req, res) => {
  const { email, password } = parse(
    z.object({ email: z.string().trim().toLowerCase().email('Enter a valid email'), password: z.string().min(1) }),
    req.body,
  );
  const user = (await query(`SELECT * FROM users WHERE email = $1 AND role = 'admin'`, [email])).rows[0];
  const ok = user && user.is_active && user.password_hash && (await bcrypt.compare(password, user.password_hash));
  if (!ok) throw unauthorized('Wrong email or password');
  res.json({ token: signToken(user), user: publicUser(user) });
});

router.get('/me', requireRole(), async (req, res) => {
  const user = (await query('SELECT * FROM users WHERE id = $1', [req.user.id])).rows[0];
  if (!user) throw unauthorized();
  res.json({ user: publicUser(user) });
});
