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
  },
  { cron: "0 */2 * * *" },
  async ({ step }) => {
    const outbox = await step.run("drain-pending-outbox", async () => {
      return dispatchPendingOutboxEvents(50);
    });
    const deadlines = await step.run("scan-deadlines", async () => {
      return scanUpcomingDeadlines();
    });
    return { outbox, deadlines };
  }
);

export const allInngestFunctions = [...domainFunctions, deadlineMonitorCron];
