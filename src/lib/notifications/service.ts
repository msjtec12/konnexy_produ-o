import type { UserRole } from "@/generated/prisma/client";
import { getDb } from "@/lib/db";
import {
  sendEmailMessage,
  sendWebPushMessage,
  sendWhatsAppMessage,
} from "./adapters";

export async function createInternalNotification(params: {
  tenantId: string;
  recipientUserId?: string | null;
  recipientRole?: UserRole | null;
  title: string;
  body: string;
  linkUrl?: string | null;
}) {
  const db = await getDb();
  return db.notification.create({
    data: {
      tenantId: params.tenantId,
      recipientUserId: params.recipientUserId ?? null,
      recipientRole: params.recipientRole ?? null,
      channel: "INTERNAL",
      title: params.title,
      body: params.body,
      linkUrl: params.linkUrl ?? null,
      status: "UNREAD",
    },
  });
}

export async function dispatchCustomerNotification(params: {
  tenantId: string;
  customerId: string;
  title: string;
  body: string;
  linkUrl?: string | null;
  idempotencyKey: string;
}) {
  const db = await getDb();
  const customer = await db.customer.findFirst({
    where: { id: params.customerId, tenantId: params.tenantId },
  });
  if (!customer) return [];

  const logs = [];

  // WhatsApp Business Platform
  if (!customer.consentWhatsapp || !customer.phone) {
    logs.push(
      await db.notification.create({
        data: {
          tenantId: params.tenantId,
          customerId: customer.id,
          channel: "WHATSAPP",
          title: params.title,
          body: params.body,
          linkUrl: params.linkUrl ?? null,
          status: "SKIPPED_NO_CONSENT",
          providerDetails: !customer.consentWhatsapp
            ? "Cliente não concedeu consentimento para WhatsApp."
            : "Cliente sem telefone cadastrado.",
        },
      })
    );
  } else {
    const res = await sendWhatsAppMessage({
      toPhone: customer.phone,
      body: `${params.title}\n${params.body}`,
      idempotencyKey: `${params.idempotencyKey}:wa`,
    });
    logs.push(
      await db.notification.create({
        data: {
          tenantId: params.tenantId,
          customerId: customer.id,
          channel: "WHATSAPP",
          title: params.title,
          body: params.body,
          linkUrl: params.linkUrl ?? null,
          status: res.status,
          providerDetails: res.details,
        },
      })
    );
  }

  // E-mail
  if (!customer.consentEmail || !customer.email) {
    logs.push(
      await db.notification.create({
        data: {
          tenantId: params.tenantId,
          customerId: customer.id,
          channel: "EMAIL",
          title: params.title,
          body: params.body,
          linkUrl: params.linkUrl ?? null,
          status: "SKIPPED_NO_CONSENT",
          providerDetails: !customer.consentEmail
            ? "Cliente não concedeu consentimento para e-mail."
            : "Cliente sem e-mail cadastrado.",
        },
      })
    );
  } else {
    const res = await sendEmailMessage({
      toEmail: customer.email,
      subject: params.title,
      body: params.body,
    });
    logs.push(
      await db.notification.create({
        data: {
          tenantId: params.tenantId,
          customerId: customer.id,
          channel: "EMAIL",
          title: params.title,
          body: params.body,
          linkUrl: params.linkUrl ?? null,
          status: res.status,
          providerDetails: res.details,
        },
      })
    );
  }

  // Web Push
  if (!customer.consentWebPush) {
    logs.push(
      await db.notification.create({
        data: {
          tenantId: params.tenantId,
          customerId: customer.id,
          channel: "WEB_PUSH",
          title: params.title,
          body: params.body,
          linkUrl: params.linkUrl ?? null,
          status: "SKIPPED_NO_CONSENT",
          providerDetails: "Cliente não concedeu consentimento para Web Push.",
        },
      })
    );
  } else {
    const res = await sendWebPushMessage({
      title: params.title,
      body: params.body,
    });
    logs.push(
      await db.notification.create({
        data: {
          tenantId: params.tenantId,
          customerId: customer.id,
          channel: "WEB_PUSH",
          title: params.title,
          body: params.body,
          linkUrl: params.linkUrl ?? null,
          status: res.status,
          providerDetails: res.details,
        },
      })
    );
  }

  return logs;
}
