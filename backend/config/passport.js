import passportLibrary from "passport";
import { google } from "googleapis";
import User from "../model/user.js";
import AuthSession from "../model/auth-session.js";

export function createGoogleClient(config) {
  return new google.auth.OAuth2(
    config.clientId,
    config.clientSecret,
    config.redirectUri,
  );
}

export function configurePassport() {
  const passport = new passportLibrary.Passport();

  passport.serializeUser((user, done) => {
    const authSessionId = user.$locals?.authSessionId;
    if (!authSessionId) return done(new Error("Verified authentication session is required"));
    done(null, { userId: user._id.toString(), authSessionId: String(authSessionId) });
  });

  passport.deserializeUser(async (payload, done) => {
    try {
      if (!payload?.userId || !payload?.authSessionId) return done(null, false);
      const authSession = await AuthSession.findOne({
        _id: payload.authSessionId, user: payload.userId, revokedAt: null, expiresAt: { $gt: new Date() },
      });
      if (!authSession) return done(null, false);
      const user = await User.findById(payload.userId);
      if (user) {
        user.$locals.authSessionId = authSession._id;
        if (Date.now() - new Date(authSession.lastSeenAt).getTime() > 5 * 60 * 1000) {
          await AuthSession.updateOne({ _id: authSession._id, revokedAt: null }, { $set: { lastSeenAt: new Date() } });
        }
      }
      done(null, user || false);
    } catch (error) {
      done(error);
    }
  });

  return passport;
}
