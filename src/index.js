import { getConfig } from './config.js';
import { createApp } from './server.js';

const config = getConfig();
const { app } = createApp({ config });

app.listen(config.port, '0.0.0.0', () => {
  console.log(`Lost & Found Detective listening on http://0.0.0.0:${config.port}`);
});
