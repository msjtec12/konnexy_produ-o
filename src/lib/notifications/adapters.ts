import crypto from "crypto";

export interface AdapterDeliveryResult {
  status: "SENT" | "SKIPPED_UNCONFIGURED" | "FAILED";
  details: string;
}

export async function sendWhatsAppMessage(params: {
  toPhone: string;
  body: string;
  idempotencyKey: string;
}): Promise<AdapterDeliveryResult> {
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const apiVersion = process.env.WHATSAPP_API_VERSION || "v22.0";

  if (!accessToken || !phoneNumberId) {
    return {
      status: "SKIPPED_UNCONFIGURED",
      details:
        "WhatsApp Business Platform não configurado (defina WHATSAPP_ACCESS_TOKEN e WHATSAPP_PHONE_NUMBER_ID).",
    };
  }

  try {
    const normalizedPhone = params.toPhone.replace(/\D/g, "");
    const response = await fetch(
      `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          "X-Idempotency-Key": params.idempotencyKey,
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: normalizedPhone,
          type: "text",
          text: { body: params.body },
        }),
      }
    );

    if (!response.ok) {
      const text = await response.text();
      return {
        status: "FAILED",
        details: `WhatsApp API HTTP ${response.status}: ${text.slice(0, 300)}`,
      };
    }

    return {
      status: "SENT",
      details: `Mensagem enviada via WhatsApp Business Platform (${apiVersion}).`,
    };
  } catch (err) {
    return {
      status: "FAILED",
      details: err instanceof Error ? err.message : "Erro ao chamar WhatsApp API.",
    };
  }
}

export async function sendEmailMessage(params: {
  toEmail: string;
  subject: string;
  body: string;
}): Promise<AdapterDeliveryResult> {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.EMAIL_FROM;

  if (!host || !user || !pass || !from) {
    return {
      status: "SKIPPED_UNCONFIGURED",
      details:
        "Adaptador de E-mail não configurado (defina SMTP_HOST, SMTP_USER, SMTP_PASS e EMAIL_FROM).",
    };
  }

  // Adaptador preparado para relay HTTP/SMTP configurado em ambiente de produção.
  // Não simula sucesso se o endpoint de envio real não estiver provisionado.
  const relayUrl = process.env.EMAIL_RELAY_WEBHOOK_URL;
  if (!relayUrl) {
    return {
      status: "SKIPPED_UNCONFIGURED",
      details:
        "Credenciais SMTP presentes, mas EMAIL_RELAY_WEBHOOK_URL (ou provedor transacional HTTPS compatível com Vercel Serverless) não configurado.",
    };
  }

  try {
    const response = await fetch(relayUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${pass}`,
      },
      body: JSON.stringify({
        from,
        to: params.toEmail,
        subject: params.subject,
        text: params.body,
      }),
    });

    if (!response.ok) {
      return {
        status: "FAILED",
        details: `Email relay HTTP ${response.status}`,
      };
    }

    return {
      status: "SENT",
      details: "E-mail encaminhado ao relay transacional.",
    };
  } catch (err) {
    return {
      status: "FAILED",
      details: err instanceof Error ? err.message : "Erro ao enviar e-mail.",
    };
  }
}

export async function sendWebPushMessage(params: {
  title: string;
  body: string;
  subscriptionEndpoint?: string | null;
}): Promise<AdapterDeliveryResult> {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;

  if (!publicKey || !privateKey || !subject) {
    return {
      status: "SKIPPED_UNCONFIGURED",
      details:
        "Web Push não configurado (defina VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY e VAPID_SUBJECT).",
    };
  }

  if (!params.subscriptionEndpoint) {
    return {
      status: "SKIPPED_UNCONFIGURED",
      details: "Destinatário sem assinatura Web Push registrada.",
    };
  }

  return {
    status: "SKIPPED_UNCONFIGURED",
    details:
      "Chaves VAPID definidas; requer biblioteca de assinatura RFC 8291 (web-push) habilitada no worker.",
  };
}

export async function forwardToActivepieces(params: {
  eventName: string;
  payload: Record<string, unknown>;
  idempotencyKey: string;
}): Promise<AdapterDeliveryResult> {
  const webhookUrl = process.env.ACTIVEPIECES_WEBHOOK_URL;
  if (!webhookUrl) {
    return {
      status: "SKIPPED_UNCONFIGURED",
      details:
        "Activepieces não configurado (camada opcional — defina ACTIVEPIECES_WEBHOOK_URL se desejar encaminhamento).",
    };
  }

  try {
    const body = JSON.stringify({
      eventName: params.eventName,
      idempotencyKey: params.idempotencyKey,
      payload: params.payload,
      sentAt: new Date().toISOString(),
    });
    const secret = process.env.ACTIVEPIECES_WEBHOOK_SECRET || "";
    const signature = secret
      ? crypto.createHmac("sha256", secret).update(body).digest("hex")
      : "";

    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(signature ? { "X-Konnexy-Signature": signature } : {}),
        "X-Idempotency-Key": params.idempotencyKey,
      },
      body,
    });

    if (!response.ok) {
      return {
        status: "FAILED",
        details: `Activepieces webhook HTTP ${response.status}`,
      };
    }

    return {
      status: "SENT",
      details: "Evento encaminhado ao Activepieces (integração opcional).",
    };
  } catch (err) {
    return {
      status: "FAILED",
      details:
        err instanceof Error ? err.message : "Erro ao encaminhar ao Activepieces.",
    };
  }
}

export function getIntegrationHealth() {
  return {
    inngest: Boolean(process.env.INNGEST_EVENT_KEY && process.env.INNGEST_SIGNING_KEY),
    whatsapp: Boolean(
      process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
    ),
    email: Boolean(
      process.env.SMTP_HOST &&
        process.env.SMTP_USER &&
        process.env.SMTP_PASS &&
        process.env.EMAIL_FROM &&
        process.env.EMAIL_RELAY_WEBHOOK_URL
    ),
    webPush: Boolean(
      process.env.VAPID_PUBLIC_KEY &&
        process.env.VAPID_PRIVATE_KEY &&
        process.env.VAPID_SUBJECT
    ),
    activepieces: Boolean(process.env.ACTIVEPIECES_WEBHOOK_URL),
  };
}
