import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SITE_ORIGIN = "https://gacfirearms.com";
const ONESIGNAL_APP_ID = "ea15f827-d569-4965-91b9-dec69c6de251";

Deno.serve(async (req: Request) => {
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers });
  if (req.method !== "POST") return reply({ error: "POST required" }, 405);

  const token = req.headers.get("x-gac-collection-full-token") || "";
  if (!/^[a-f0-9]{64}$/.test(token)) return reply({ error: "Authentication required" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const oneSignalKey = Deno.env.get("ONESIGNAL_REST_API_KEY");
  if (!supabaseUrl || !serviceKey || !oneSignalKey) {
    return reply({ error: "Collection alert service is not configured" }, 503);
  }

  const rpc = async (name: string, body: Record<string, unknown>) => {
    const response = await fetch(supabaseUrl + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: "Bearer " + serviceKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    const text = await response.text();
    let data: unknown = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!response.ok) throw new Error(name + " failed with HTTP " + response.status);
    return data;
  };
  const pushEnabled = async (type: string) =>
    await rpc("gac_push_notification_enabled", { p_type: type }) !== false;
  const templateCache = new Map<string, { title: string; message: string }>();
  const pushTemplate = async (
    type: string,
    fallback: { title: string; message: string },
  ): Promise<{ title: string; message: string }> => {
    const cached = templateCache.get(type);
    if (cached) return cached;
    const value = await rpc("gac_push_notification_template", { p_type: type }) as Record<string, unknown> | null;
    const template = {
      title: typeof value?.title === "string" ? value.title : fallback.title,
      message: typeof value?.message === "string" ? value.message : fallback.message,
    };
    templateCache.set(type, template);
    return template;
  };
  const renderTemplate = (template: string, values: Record<string, string | number>): string =>
    template.replace(new RegExp("\\{([A-Za-z]+)\\}", "g"), (match, key: string) =>
      Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match
    );

  try {
    if (await rpc("gac_verify_collection_full_push_token", { p_token: token }) !== true) {
      return reply({ error: "Authentication failed" }, 401);
    }

    const claimed = await rpc("gac_claim_collection_full_push_alerts", { p_limit: 20 });
    const alerts = Array.isArray(claimed) ? claimed as Array<Record<string, unknown>> : [];
    let sent = 0;
    let failed = 0;

    for (const alert of alerts) {
      const queueId = typeof alert.queue_id === "string" ? alert.queue_id : "";
      try {
        if (!(await pushEnabled("collection_full"))) {
          await rpc("gac_finish_collection_full_push_alert", { p_queue_id: queueId, p_success: true, p_error: null });
          continue;
        }
        const ownerIds = Array.isArray(alert.owner_ids)
          ? alert.owner_ids.filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id))
          : [];
        if (!queueId || ownerIds.length === 0) throw new Error("No owner account is available for the alert");

        const callsign = typeof alert.callsign === "string" ? alert.callsign : "A GAC collection";
        const assigned = Number(alert.assigned) || 0;
        const quantity = Number(alert.quantity) || 0;
        const template = await pushTemplate("collection_full", {
          title: "Collection full — check payments",
          message: "{callsign} is full ({assigned}/{quantity}). Review payments before the wheel.",
        });
        const title = renderTemplate(template.title, {});
        const contents = renderTemplate(template.message, { callsign, assigned, quantity });
        const notification = await fetch("https://api.onesignal.com/notifications", {
          method: "POST",
          headers: {
            Authorization: "Key " + oneSignalKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            app_id: ONESIGNAL_APP_ID,
            include_aliases: { external_id: ownerIds },
            target_channel: "push",
            headings: { en: title },
            contents: { en: contents },
            url: SITE_ORIGIN + "/account.html",
          }),
          signal: AbortSignal.timeout(20000),
        });
        if (!notification.ok) {
          await notification.body?.cancel();
          throw new Error("OneSignal returned HTTP " + notification.status);
        }
        await rpc("gac_finish_collection_full_push_alert", {
          p_queue_id: queueId,
          p_success: true,
          p_error: null,
        });
        sent++;
      } catch (error) {
        if (queueId) {
          try {
            await rpc("gac_finish_collection_full_push_alert", {
              p_queue_id: queueId,
              p_success: false,
              p_error: error instanceof Error ? error.message : "Push delivery failed",
            });
          } catch { /* Leave the lease to expire so the scheduled job can retry. */ }
        }
        failed++;
      }
    }
    const claimedRecognitions = await rpc("gac_claim_recognition_member_pushes", { p_limit: 20 });
    const recognitions = Array.isArray(claimedRecognitions)
      ? claimedRecognitions as Array<Record<string, unknown>>
      : [];
    let recognitionSent = 0;
    let recognitionFailed = 0;

    for (const recognition of recognitions) {
      const queueId = typeof recognition.queue_id === "string" ? recognition.queue_id : "";
      try {
        if (!(await pushEnabled("member_recognition"))) {
          await rpc("gac_finish_recognition_member_push", { p_queue_id: queueId, p_success: true, p_error: null });
          continue;
        }
        const memberId = typeof recognition.member_id === "string" ? recognition.member_id : "";
        if (!queueId || !/^[0-9a-f-]{36}$/i.test(memberId)) {
          throw new Error("A valid recognized member account is required");
        }
        const memberCallsign = typeof recognition.member_callsign === "string" ? recognition.member_callsign : "Member";
        const groupCallsign = typeof recognition.group_callsign === "string" ? recognition.group_callsign : "GAC collection";
        const editionNumber = Number(recognition.edition_number);
        if (!Number.isInteger(editionNumber)) {
          throw new Error("Recognition details are incomplete");
        }
        const template = await pushTemplate("member_recognition", {
          title: "You were recognized!",
          message: "Your number #{number} in {group} has been selected! Check your messages at GAC.",
        });
        const title = renderTemplate(template.title, {});
        const contents = renderTemplate(template.message, { number: editionNumber, group: groupCallsign });

        const notification = await fetch("https://api.onesignal.com/notifications", {
          method: "POST",
          headers: {
            Authorization: "Key " + oneSignalKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            app_id: ONESIGNAL_APP_ID,
            include_aliases: { external_id: [memberId] },
            target_channel: "push",
            headings: { en: title },
            contents: { en: contents },
            url: SITE_ORIGIN + "/account.html",
          }),
          signal: AbortSignal.timeout(20000),
        });
        if (!notification.ok) {
          await notification.body?.cancel();
          throw new Error("OneSignal returned HTTP " + notification.status);
        }
        await rpc("gac_finish_recognition_member_push", {
          p_queue_id: queueId,
          p_success: true,
          p_error: null,
        });
        recognitionSent++;
      } catch (error) {
        if (queueId) {
          try {
            await rpc("gac_finish_recognition_member_push", {
              p_queue_id: queueId,
              p_success: false,
              p_error: error instanceof Error ? error.message : "Recognition push delivery failed",
            });
          } catch { /* Leave the lease to expire so the scheduled job can retry. */ }
        }
        recognitionFailed++;
      }
    }
    let claimedReminders: unknown = [];
    try {
      claimedReminders = await rpc("gac_claim_recognition_reminder_pushes", { p_limit: 20 });
    } catch (error) {
      console.error("Recognition reminder push queue is not available:", error instanceof Error ? error.message : String(error));
    }
    const reminders = Array.isArray(claimedReminders)
      ? claimedReminders as Array<Record<string, unknown>>
      : [];
    let reminderSent = 0;
    let reminderFailed = 0;

    for (const reminder of reminders) {
      const queueId = typeof reminder.queue_id === "string" ? reminder.queue_id : "";
      try {
        if (!(await pushEnabled("recognition_reminder"))) {
          await rpc("gac_finish_recognition_reminder_push", { p_queue_id: queueId, p_success: true, p_error: null });
          continue;
        }
        const memberId = typeof reminder.member_id === "string" ? reminder.member_id : "";
        if (!queueId || !/^[0-9a-f-]{36}$/i.test(memberId)) {
          throw new Error("A valid member account is required for the recognition reminder");
        }
        const groupCallsign = typeof reminder.group_callsign === "string" ? reminder.group_callsign : "GAC collection";
        const template = await pushTemplate("recognition_reminder", {
          title: "Recognition starts in 10 minutes",
          message: "{group} recognition begins in 10 minutes.",
        });
        const title = renderTemplate(template.title, {});
        const contents = renderTemplate(template.message, { group: groupCallsign });
        const notification = await fetch("https://api.onesignal.com/notifications", {
          method: "POST",
          headers: {
            Authorization: "Key " + oneSignalKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            app_id: ONESIGNAL_APP_ID,
            include_aliases: { external_id: [memberId] },
            target_channel: "push",
            headings: { en: title },
            contents: { en: contents },
            url: SITE_ORIGIN + "/account.html",
          }),
          signal: AbortSignal.timeout(20000),
        });
        if (!notification.ok) {
          await notification.body?.cancel();
          throw new Error("OneSignal returned HTTP " + notification.status);
        }
        await rpc("gac_finish_recognition_reminder_push", { p_queue_id: queueId, p_success: true, p_error: null });
        reminderSent++;
      } catch (error) {
        if (queueId) {
          try {
            await rpc("gac_finish_recognition_reminder_push", {
              p_queue_id: queueId,
              p_success: false,
              p_error: error instanceof Error ? error.message : "Recognition reminder push failed",
            });
          } catch { /* Leave the lease to expire so the scheduled job can retry. */ }
        }
        reminderFailed++;
      }
    }

    let claimedOwnerMessages: unknown = [];
    try {
      claimedOwnerMessages = await rpc("gac_claim_owner_message_pushes", { p_limit: 20 });
    } catch (error) {
      console.error("Owner message push queue is not available:", error instanceof Error ? error.message : String(error));
    }
    const ownerMessages = Array.isArray(claimedOwnerMessages)
      ? claimedOwnerMessages as Array<Record<string, unknown>>
      : [];
    let ownerMessageSent = 0;
    let ownerMessageFailed = 0;

    for (const ownerMessage of ownerMessages) {
      const queueId = typeof ownerMessage.queue_id === "string" ? ownerMessage.queue_id : "";
      try {
        if (!(await pushEnabled("owner_message"))) {
          await rpc("gac_finish_owner_message_push", { p_queue_id: queueId, p_success: true, p_error: null });
          continue;
        }
        const ownerIds = Array.isArray(ownerMessage.owner_ids)
          ? ownerMessage.owner_ids.filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id))
          : [];
        if (!queueId || ownerIds.length === 0) throw new Error("No owner account is available for this message alert");

        const memberCallsign = typeof ownerMessage.member_callsign === "string" ? ownerMessage.member_callsign.trim().slice(0, 64) || "A GAC member" : "A GAC member";
        const template = await pushTemplate("owner_message", {
          title: "New GAC member message",
          message: "{callsign} sent you a private message. Open GAC Messages to reply.",
        });
        const title = renderTemplate(template.title, {});
        const contents = renderTemplate(template.message, { callsign: memberCallsign });
        const notification = await fetch("https://api.onesignal.com/notifications", {
          method: "POST",
          headers: {
            Authorization: "Key " + oneSignalKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            app_id: ONESIGNAL_APP_ID,
            include_aliases: { external_id: ownerIds },
            target_channel: "push",
            headings: { en: title },
            contents: { en: contents },
            url: SITE_ORIGIN + "/account.html?openMessages=1",
          }),
          signal: AbortSignal.timeout(20000),
        });
        if (!notification.ok) {
          await notification.body?.cancel();
          throw new Error("OneSignal returned HTTP " + notification.status);
        }
        await rpc("gac_finish_owner_message_push", {
          p_queue_id: queueId,
          p_success: true,
          p_error: null,
        });
        ownerMessageSent++;
      } catch (error) {
        if (queueId) {
          try {
            await rpc("gac_finish_owner_message_push", {
              p_queue_id: queueId,
              p_success: false,
              p_error: error instanceof Error ? error.message : "Owner message push failed",
            });
          } catch { /* Leave the lease to expire so the scheduled job can retry. */ }
        }
        ownerMessageFailed++;
      }
    }
    let claimedOwnerOrders: unknown = [];
    try {
      claimedOwnerOrders = await rpc("gac_claim_owner_order_pushes", { p_limit: 20 });
    } catch (error) {
      console.error("Owner order push queue is not available:", error instanceof Error ? error.message : String(error));
    }
    const ownerOrders = Array.isArray(claimedOwnerOrders)
      ? claimedOwnerOrders as Array<Record<string, unknown>>
      : [];
    let ownerOrderSent = 0;
    let ownerOrderFailed = 0;

    for (const ownerOrder of ownerOrders) {
      const queueId = typeof ownerOrder.queue_id === "string" ? ownerOrder.queue_id : "";
      try {
        const ownerEventType = typeof ownerOrder.event_type === "string" ? ownerOrder.event_type : "";
        const orderSwitch = ownerEventType === "member_purchase" ? "owner_callsign_purchase" : "owner_order";
        if (!(await pushEnabled(orderSwitch))) {
          await rpc("gac_finish_owner_order_push", { p_queue_id: queueId, p_success: true, p_error: null });
          continue;
        }
        const ownerIds = Array.isArray(ownerOrder.owner_ids)
          ? ownerOrder.owner_ids.filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id))
          : [];
        if (!queueId || ownerIds.length === 0) throw new Error("No owner account is available for this order alert");

        const eventType = typeof ownerOrder.event_type === "string" ? ownerOrder.event_type : "";
        const itemLabel = typeof ownerOrder.item_label === "string" ? ownerOrder.item_label.trim().slice(0, 100) || "GAC order" : "GAC order";
        const orderReference = typeof ownerOrder.order_reference === "string" ? ownerOrder.order_reference.trim().slice(0, 80) : "";
        let title = "New GAC order";
        let contents = "A new order is ready for review in your GAC owner account.";

        if (eventType === "member_purchase") {
          title = "New callsign purchase";
          contents = "A member bought numbers in " + itemLabel + ". Open GAC to review.";
        } else if (eventType === "merch_order") {
          title = "New order";
          contents = (orderReference ? "Order " + orderReference : "A merchandise order") + " is paid and awaiting fulfillment.";
        } else if (eventType === "firearm_request") {
          title = "New firearm order request";
          contents = itemLabel + " request submitted. Open GAC to review.";
        } else if (eventType === "firearm_checkout") {
          title = "New order";
          contents = itemLabel + " was authorized and is ready for review.";
        }

        const orderTemplateType: Record<string, string> = {
          member_purchase: "owner_order_member_purchase",
          merch_order: "owner_order_merch_order",
          firearm_request: "owner_order_firearm_request",
          firearm_checkout: "owner_order_firearm_checkout",
        };
        const templateType = orderTemplateType[eventType];
        if (templateType) {
          const fallback = { title, message: contents };
          const template = await pushTemplate(templateType, fallback);
          const orderLabel = orderReference ? "Order " + orderReference : "A merchandise order";
          title = renderTemplate(template.title, {});
          contents = renderTemplate(template.message, { itemLabel, orderLabel });
        }

        const notification = await fetch("https://api.onesignal.com/notifications", {
          method: "POST",
          headers: {
            Authorization: "Key " + oneSignalKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            app_id: ONESIGNAL_APP_ID,
            include_aliases: { external_id: ownerIds },
            target_channel: "push",
            headings: { en: title },
            contents: { en: contents },
            url: SITE_ORIGIN + "/account.html",
          }),
          signal: AbortSignal.timeout(20000),
        });
        if (!notification.ok) {
          await notification.body?.cancel();
          throw new Error("OneSignal returned HTTP " + notification.status);
        }
        await rpc("gac_finish_owner_order_push", {
          p_queue_id: queueId,
          p_success: true,
          p_error: null,
        });
        ownerOrderSent++;
      } catch (error) {
        if (queueId) {
          try {
            await rpc("gac_finish_owner_order_push", {
              p_queue_id: queueId,
              p_success: false,
              p_error: error instanceof Error ? error.message : "Owner order push failed",
            });
          } catch { /* Leave the lease to expire so the scheduled job can retry. */ }
        }
        ownerOrderFailed++;
      }
    }

    let claimedOwnerSignups: unknown = [];
    try {
      claimedOwnerSignups = await rpc("gac_claim_owner_signup_pushes", { p_limit: 20 });
    } catch (error) {
      console.error("Owner signup push queue is not available:", error instanceof Error ? error.message : String(error));
    }
    const ownerSignups = Array.isArray(claimedOwnerSignups)
      ? claimedOwnerSignups as Array<Record<string, unknown>>
      : [];
    let ownerSignupSent = 0;
    let ownerSignupFailed = 0;

    for (const ownerSignup of ownerSignups) {
      const queueId = typeof ownerSignup.queue_id === "string" ? ownerSignup.queue_id : "";
      try {
        if (!(await pushEnabled("owner_signup"))) {
          await rpc("gac_finish_owner_signup_push", { p_queue_id: queueId, p_success: true, p_error: null });
          continue;
        }
        const ownerIds = Array.isArray(ownerSignup.owner_ids)
          ? ownerSignup.owner_ids.filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id))
          : [];
        if (!queueId || ownerIds.length === 0) throw new Error("No owner account is available for this signup alert");

        const notification = await fetch("https://api.onesignal.com/notifications", {
          method: "POST",
          headers: {
            Authorization: "Key " + oneSignalKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            app_id: ONESIGNAL_APP_ID,
            include_aliases: { external_id: ownerIds },
            target_channel: "push",
            headings: { en: "New GAC member signup" },
            contents: { en: "A new member has signed up for GAC." },
            url: SITE_ORIGIN + "/account.html",
          }),
          signal: AbortSignal.timeout(20000),
        });
        if (!notification.ok) {
          await notification.body?.cancel();
          throw new Error("OneSignal returned HTTP " + notification.status);
        }
        await rpc("gac_finish_owner_signup_push", {
          p_queue_id: queueId,
          p_success: true,
          p_error: null,
        });
        ownerSignupSent++;
      } catch (error) {
        if (queueId) {
          try {
            await rpc("gac_finish_owner_signup_push", {
              p_queue_id: queueId,
              p_success: false,
              p_error: error instanceof Error ? error.message : "Owner signup push failed",
            });
          } catch { /* Leave the lease to expire so the scheduled job can retry. */ }
        }
        ownerSignupFailed++;
      }
    }

    return reply({
      success: true,
      processed: alerts.length,
      sent,
      failed,
      recognitionProcessed: recognitions.length,
      recognitionSent,
      recognitionFailed,
      reminderProcessed: reminders.length,
      reminderSent,
      reminderFailed,
      ownerMessageProcessed: ownerMessages.length,
      ownerMessageSent,
      ownerMessageFailed,
      ownerOrderProcessed: ownerOrders.length,
      ownerOrderSent,
      ownerOrderFailed,
      ownerSignupProcessed: ownerSignups.length,
      ownerSignupSent,
      ownerSignupFailed,
    });
  } catch (error) {
    console.error("gac-collection-full-alert failed:", error instanceof Error ? error.message : String(error));
    return reply({ error: "Collection alert processing failed" }, 502);
  }
});
