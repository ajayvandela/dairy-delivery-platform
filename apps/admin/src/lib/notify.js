import { notifications } from '@mantine/notifications';

export const ok = (message, title) => notifications.show({ color: 'leaf', title, message });
export const fail = (err, title = "That didn't work") => notifications.show({ color: 'chilli', title, message: err.message, autoClose: 8000 });
