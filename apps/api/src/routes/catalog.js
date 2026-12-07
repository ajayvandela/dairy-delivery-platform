// Product catalogue for the apps (active products only; the admin panel has its own list).
import { Router } from 'express';
import { query } from '../db.js';

export const router = Router();

router.get('/products', async (_req, res) => {
  const { rows } = await query(
    `SELECT id, name, category, unit_label, price_paise, description, image_url, is_returnable_bottle
       FROM products WHERE is_active ORDER BY sort_order, name`,
  );
  res.json({ products: rows });
});
