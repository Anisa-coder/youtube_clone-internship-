import "dotenv/config";
import { createServer } from "node:http";
import { readConfig } from "./config/env.js";
import { connectDatabase } from "./database/connection.js";
import { prepareUploads } from "./routes/api.js";
import { createApp } from "./app.js";
import { recoverOperations } from "./services/operations.js";
import { recoverEmailOutbox } from "./services/email.js";
import { queueExistingVideos, recoverMediaJobs } from "./services/media.js";
import { reconcileExpiredSubscriptions } from "./services/subscriptions.js";

const config = readConfig();
const store = await connectDatabase(config);
await prepareUploads(config);
await recoverOperations();
await queueExistingVideos();
await Promise.allSettled([recoverEmailOutbox(config), recoverMediaJobs(config), reconcileExpiredSubscriptions()]);
setInterval(() => recoverOperations().catch(console.error), 60000).unref();
setInterval(() => recoverEmailOutbox(config).catch(console.error), 60000).unref();
setInterval(() => recoverMediaJobs(config).catch(console.error), 15000).unref();
setInterval(() => reconcileExpiredSubscriptions().catch(console.error), 60000).unref();
const app = createApp({ config, store });
const server = createServer(app);
app.locals.attachMeetings(server);
server.listen(config.port, () => {
  console.log(`Server running on port ${config.port}`);
});
