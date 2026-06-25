/**
 * Notification service — pluggable per-channel architecture.
 *
 * Channels:
 *   push  — FCM (primary, all events)
 *   email — Gmail API (settle-up + weekly digest only)
 *   whatsapp — Meta Cloud API (settle-up only, template-based)
 *
 * If a channel's credentials are missing, it logs a clear warning and skips —
 * never silently fails or crashes.
 */

import { sendPush } from "./fcm";
import { sendEmail } from "./email";
import { sendWhatsApp } from "./whatsapp";
import { prisma } from "../prisma";

export type NotificationType =
  | "NEW_EXPENSE"
  | "RECURRING_CHARGE"
  | "SETTLE_UP_REQUEST"
  | "SETTLE_UP_CONFIRMED"
  | "MEMBER_JOINED"
  | "AMOUNT_CHANGED"
  | "WEEKLY_DIGEST";

export interface NotificationPayload {
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, string>;
}

export interface NotifyOptions {
  userId: string;
  payload: NotificationPayload;
  channels?: Array<"push" | "email" | "whatsapp">;
}

/**
 * Send a notification to a user via all requested channels.
 * Always persists to the in-app Notification table first.
 */
export async function notify(options: NotifyOptions): Promise<void> {
  const { userId, payload, channels = ["push"] } = options;

  // 1. Persist in-app notification (always)
  await prisma.notification.create({
    data: {
      userId,
      type: payload.type,
      title: payload.title,
      body: payload.body,
      data: payload.data ? JSON.stringify(payload.data) : null,
    },
  });

  // 2. Fetch user details for channel dispatch
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, fcmToken: true, phone: true },
  });

  if (!user) return;

  const errors: string[] = [];

  // 3. Dispatch per channel
  for (const channel of channels) {
    try {
      if (channel === "push" && user.fcmToken) {
        await sendPush({
          token: user.fcmToken,
          title: payload.title,
          body: payload.body,
          data: payload.data,
        });
      }

      if (channel === "email" && user.email) {
        await sendEmail({
          to: user.email,
          subject: payload.title,
          text: payload.body,
          html: `<p>${payload.body}</p>`,
        });
      }

      if (channel === "whatsapp" && user.phone) {
        await sendWhatsApp({
          to: user.phone,
          templateName: "settle_up_request",
          parameters: [payload.body],
        });
      }
    } catch (err) {
      errors.push(
        `[notify] Channel ${channel} failed for user ${userId}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  if (errors.length > 0) {
    console.error(errors.join("\n"));
  }
}

/**
 * Notify all members of a group (except the triggering user).
 */
export async function notifyGroupMembers(
  groupId: string,
  excludeUserId: string,
  payload: NotificationPayload,
  channels?: Array<"push" | "email" | "whatsapp">
): Promise<void> {
  const members = await prisma.groupMember.findMany({
    where: { groupId, userId: { not: excludeUserId } },
    select: { userId: true },
  });

  await Promise.allSettled(
    members.map((m) =>
      notify({ userId: m.userId, payload, channels })
    )
  );
}
