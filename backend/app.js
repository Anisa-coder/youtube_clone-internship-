import express from "express";
import cors from "cors";
import session from "express-session";
import { configurePassport, createGoogleClient } from "./config/passport.js";
import { createAuthRouter } from "./routes/auth.js";
import { createApiRouter } from "./routes/api.js";
import { createWebhookRouter } from "./routes/webhooks.js";
import { createMeetings } from "./services/meetings.js";

export function createApp({ config, store, passport = configurePassport() }) {
  const app = express();
  app.locals.sessionSecret = config.sessionSecret;
  const cookie = { httpOnly: true, secure: config.production, sameSite: config.sameSite, path: "/" };
  if (config.trustedProxies) app.set("trust proxy", config.trustedProxies);
  app.use(cors({ origin: config.frontendOrigin, credentials: true }));
  app.use("/api/webhooks", express.raw({ type: "application/json", limit: "1mb" }), createWebhookRouter(config));
  app.use(express.json());
  const sessionMiddleware = session({
    name: "sid", secret: config.sessionSecret, store,
    resave: false, saveUninitialized: false,
    cookie: { ...cookie, maxAge: 7 * 24 * 60 * 60 * 1000 },
  });
  const authentication = [sessionMiddleware, passport.initialize(), passport.session()];
  app.use(...authentication);
  const meetings = createMeetings(config);
  app.locals.attachMeetings = server => meetings.attach(server, authentication);
  app.get("/health", (req, res) => res.json({ status: "ok" }));
  app.use("/auth", createAuthRouter({ config, cookie, createOAuthClient: () => createGoogleClient(config) }));
  app.use("/api/meetings", meetings.router);
  app.use("/api", createApiRouter(config));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    console.error(error);
    res.status(500).json({ error: "Something went wrong" });
  });
  return app;
}
