import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { PushNotifications } from "@capacitor/push-notifications";

import { supabase } from "./supabase";

// Request notification permissions and register FCM token
export async function requestNotificationPermissions(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;

  try {
    // Only request PushNotifications permissions if FCM is explicitly enabled
    // (calling PushNotifications.requestPermissions() without google-services.json
    // can crash on some Android devices)
    if (import.meta.env.VITE_ENABLE_FCM_PUSH === "true") {
      try {
        const perm = await PushNotifications.requestPermissions();
        if (perm.receive === "granted") {
          try {
            await LocalNotifications.requestPermissions();
          } catch (localError) {
            console.error("Failed to request local notification permissions:", localError);
          }
          return true;
        }
      } catch (pushError) {
        console.error("Push notification permission request failed (FCM may not be configured):", pushError);
      }
    } else {
      // FCM disabled: only request local notification permissions
      try {
        await LocalNotifications.requestPermissions();
        return true;
      } catch (localError) {
        console.error("Failed to request local notification permissions:", localError);
        return false;
      }
    }
    return false;
  } catch (error) {
    console.error("Failed to request notification permissions:", error);
    return false;
  }
}

// Register FCM token into the database
async function registerPushToken(fcmToken: string): Promise<void> {
  if (!supabase) return;
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    await supabase.from("device_push_tokens").upsert(
      { user_id: user.id, fcm_token: fcmToken },
      { onConflict: "user_id, fcm_token" }
    );
  } catch (error) {
    console.error("Failed to register push token:", error);
  }
}

// Create Android notification channels
async function createChannels(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await LocalNotifications.createChannel({
      id: "zamu_emergency_sos",
      name: "ZAMU Emergency SOS",
      description: "High-priority SOS alarms and vibration alerts",
      importance: 5,
      vibration: true,
      sound: "default",
    });
    await LocalNotifications.createChannel({
      id: "zamu_operations",
      name: "ZAMU Operations",
      description: "Operational alerts and notifications",
      importance: 4,
      vibration: true,
      sound: "default",
    });
  } catch (error) {
    console.error("Failed to create notification channels:", error);
  }
}

// Safe wrapper for LocalNotifications.schedule to never throw
async function safeScheduleLocalNotification(notification: any): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await LocalNotifications.schedule({ notifications: [notification] });
  } catch (error) {
    console.error("Failed to schedule local notification:", error);
  }
}

// Schedule Night Welfare Check notifications (23:00–04:30)
export async function scheduleNightWelfareNotifications(_guardName: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await createChannels();

  const schedules = [
    { hour: 23, minute: 0, title: "Night Welfare Check", body: "It's 23:00. Please confirm you are awake." },
    { hour: 1, minute: 0, title: "Night Welfare Check", body: "It's 01:00. Please confirm you are awake." },
    { hour: 2, minute: 30, title: "Night Welfare Check", body: "It's 02:30. Please confirm you are awake." },
    { hour: 4, minute: 0, title: "Night Welfare Check", body: "It's 04:00. Please confirm you are awake." },
  ];

  const now = new Date();

  for (const schedule of schedules) {
    const targetDate = new Date();
    targetDate.setHours(schedule.hour, schedule.minute, 0, 0);
    if (now >= targetDate) {
      targetDate.setDate(targetDate.getDate() + 1);
    }
    const delay = targetDate.getTime() - now.getTime();
    if (delay > 0) {
      setTimeout(() => {
        void safeScheduleLocalNotification({
          channelId: "zamu_emergency_sos",
          title: schedule.title,
          body: schedule.body,
          id: Math.floor(Math.random() * 10000),
          sound: "default",
        });
      }, delay);
    }
  }
}

// Fire Pre-Parade Cutoff Alert
export async function scheduleParadeCutoffAlert(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await createChannels();

  const now = new Date();
  const targetDate = new Date();
  targetDate.setHours(7, 0, 0, 0);
  if (now >= targetDate) {
    targetDate.setDate(targetDate.getDate() + 1);
  }
  const delay = targetDate.getTime() - now.getTime();
  if (delay > 0) {
    setTimeout(() => {
      void safeScheduleLocalNotification({
        channelId: "zamu_operations",
        title: "Pre-Parade Cutoff Alert",
        body: "Parade cutoff at 07:00. Ensure all guards are checked in.",
        id: Math.floor(Math.random() * 10000),
        sound: "default",
      });
    }, delay);
  }
}

// Fire 4-Hour Visitor Overstay Alert
export async function scheduleVisitorOverstayAlert(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await createChannels();

  const now = new Date();
  const targetDate = new Date();
  targetDate.setHours(4, 0, 0, 0);
  if (now >= targetDate) {
    targetDate.setDate(targetDate.getDate() + 1);
  }
  const delay = targetDate.getTime() - now.getTime();
  if (delay > 0) {
    setTimeout(() => {
      void safeScheduleLocalNotification({
        channelId: "zamu_operations",
        title: "4-Hour Visitor Overstay",
        body: "Visitor has been on post for 4+ hours. Review required.",
        id: Math.floor(Math.random() * 10000),
        sound: "default",
      });
    }, delay);
  }
}

// Fire immediate local alarm chime when Dashboard detects new EMERGENCY_SOS row
export async function fireEmergencySOSAlert(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await createChannels();

  void safeScheduleLocalNotification({
    channelId: "zamu_emergency_sos",
    title: "🚨 EMERGENCY SOS",
    body: "New emergency SOS alert received. Dispatching response teams.",
    id: Math.floor(Math.random() * 10000),
    sound: "default",
  });
}

// Handle push notification registration from Capacitor
export async function setupPushNotifications(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  // Only initialize FCM push notifications if explicitly enabled
  // Calling PushNotifications.register() without google-services.json throws
  // a fatal native "Default FirebaseApp is not initialized" crash on Android
  if (import.meta.env.VITE_ENABLE_FCM_PUSH !== "true") {
    return;
  }

  try {
    await PushNotifications.addListener("registration", (token) => {
      void registerPushToken(token.value);
    });
    await PushNotifications.addListener("pushNotificationReceived", (notification) => {
      console.log("Push notification received:", notification);
    });
    await PushNotifications.addListener("pushNotificationActionPerformed", (action) => {
      console.log("Push notification action performed:", action);
    });

    await PushNotifications.register();
  } catch (error) {
    console.error("Push notification setup failed:", error);
  }
}

export default {
  requestNotificationPermissions,
  scheduleNightWelfareNotifications,
  scheduleParadeCutoffAlert,
  scheduleVisitorOverstayAlert,
  fireEmergencySOSAlert,
  setupPushNotifications,
};