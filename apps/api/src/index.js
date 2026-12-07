import { createApp } from './app.js';
import { config } from './config.js';

createApp().listen(config.PORT, () => {
  console.log(`Worli Dairy API listening on port ${config.PORT}`);
});
