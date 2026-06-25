/**
 * FCM push notifications via Firebase Admin SDK.
 * If credentials are missing, logs a warning and no-ops.
 */

let firebaseApp: import("firebase-admin/app").App | null = null;

function getFirebaseApp() {
  if (firebaseApp) return firebaseApp;

  const json = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (!json && (!projectId || !clientEmail || !privateKey)) {
    console.warn(
      "[FCM] Push notifications disabled — set FIREBASE_SERVICE_ACCOUNT_JSON or " +
        "FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY."
    );
    return null;
  }

  try {
    const { initializeApp, getApps, cert } = require("firebase-admin/app");

    if (getApps().length > 0) {
      firebaseApp = getApps()[0];
      return firebaseApp;
    }

    const credential = json
      ? cert(JSON.parse(json))
      : cert({ projectId, clientEmail, privateKey });

    firebaseApp = initializeApp({ credential });
    return firebaseApp;
  } catch (err) {
    console.error("[FCM] Failed to initialize Firebase:", err);
    return null;
  }
}

export interface PushPayload {
  token: string;
  title: string;
  body: string;
  data?: Record<string, string>;
}

export async function sendPush(payload: PushPayload): Promise<void> {
  const app = getFirebaseApp();
  if (!app) return; // gracefully disabled

  const { getMessaging } = require("firebase-admin/messaging");
  const messaging = getMessaging(app);

  await messaging.send({
    token: payload.token,
    notification: {
      title: payload.title,
      body: payload.body,
    },
    data: payload.data,
    android: { priority: "high" },
    apns: { payload: { aps: { sound: "default" } } },
  });
}
