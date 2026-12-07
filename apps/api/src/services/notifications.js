// In-app notifications (shown in the app's notification feed).
export async function notify(db, userId, { type, title, body, data = {} }) {
  await db.query(
    `INSERT INTO notifications (user_id, type, title, body, data) VALUES ($1, $2, $3, $4, $5)`,
    [userId, type, title, body, data],
  );
}
