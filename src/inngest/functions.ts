import { inngest } from "./client";
import type { KonnexyEventName } from "./events";
import { handleDomainEvent, scanUpcomingDeadlines } from "./handlers";
import { dispatchPendingOutboxEvents } from "@/lib/outbox";

const ALL_DOMAIN_EVENTS: KonnexyEventName[] = [
  "production/order.created",
  "production/task.assigned",
  "production/task.started",
  "production/task.paused",
  "production/task.completed",
  "production/order.blocked",
  "production/quality.rejected",
  "production/order.completed",
  "customer/project.approved",
  "customer/status.updated",
  "delivery/scheduled",
  "delivery/completed",
];

function buildDomainFunction(eventName: KonnexyEventName) {
  const slug = eventName.replace(/[/.]/g, "-");
  return inngest.createFunction(
    {
      id: `konnexy-${slug}`,
      retries: 4,
      concurrency: { limit: 1, key: "event.data.idempotencyKey" },
    },
    { event: eventName },
    async ({ event, step }) => {
      const eventId = event.id || event.data.idempotencyKey;
      const result = await step.run(`process-${slug}`, async () => {
        return handleDomainEvent({
          eventId,
          eventName,
          data: event.data as never,
        });
      });
      return { eventName, eventId, ...result };
    }
  );
}

export const domainFunctions = ALL_DOMAIN_EVENTS.map((name) =>
  buildDomainFunction(name)
);

export const deadlineMonitorCron = inngest.createFunction(
  {
    id: "konnexy-deadline-monitor",
    retries: 2,
    concurrency: { limit: 1 },
  },
  { cron: "0 */2 * * *" },
  async ({ step }) => {
    const deadlines = await step.run("scan-deadlines", async () => {
      return scanUpcomingDeadlines();
    });
    return { deadlines };
  }
);

export const outboxMonitorCron = inngest.createFunction(
  { id: "konnexy-outbox-monitor", retries: 3, concurrency: { limit: 1 } },
  { cron: "*/5 * * * *" },
  async ({ step }) => step.run("drain-pending-outbox", async () => dispatchPendingOutboxEvents(50))
);

export const allInngestFunctions = [...domainFunctions, deadlineMonitorCron, outboxMonitorCron];
