/**
 * WhatsApp Cloud API notifications.
 * Reserved for: settle-up requests (template-based, approved messages only).
 * If credentials are missing, logs a warning and no-ops.
 *
 * Requirements to enable:
 *  1. Meta developer account at developers.facebook.com
 *  2. WhatsApp Business account + phone number
 *  3. Approved message template named "settle_up_request"
 *  4. WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_ACCESS_TOKEN in .env
 */

function isConfigured(): boolean {
  if (!process.env.WHATSAPP_PHONE_NUMBER_ID || !process.env.WHATSAPP_ACCESS_TOKEN) {
    console.warn(
      "[WhatsApp] Notifications disabled — set WHATSAPP_PHONE_NUMBER_ID and " +
        "WHATSAPP_ACCESS_TOKEN in your .env file."
    );
    return false;
  }
  return true;
}

export interface WhatsAppPayload {
  to: string; // phone number with country code, e.g. "+14155551234"
  templateName: string; // must be an approved template in your Meta account
  parameters: string[]; // positional parameters for the template body
}

export async function sendWhatsApp(payload: WhatsAppPayload): Promise<void> {
  if (!isConfigured()) return;

  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID!;
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN!;

  const body = {
    messaging_product: "whatsapp",
    to: payload.to.replace(/\D/g, ""), // strip non-digits
    type: "template",
    template: {
      name: payload.templateName,
      language: { code: "en" },
      components: [
        {
          type: "body",
          parameters: payload.parameters.map((text) => ({ type: "text", text })),
        },
      ],
    },
  };

  const response = await fetch(
    `https://graph.facebook.com/v19.0/${phoneNumberId}/messages`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(body),
    }
  );

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`WhatsApp API error ${response.status}: ${error}`);
  }
}
