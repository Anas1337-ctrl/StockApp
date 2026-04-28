// src/hooks/usePushToken.js
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import { useAuth } from "../config/AuthContext";
import { db } from "../config/firebase";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

async function registerForPushNotificationsAsync() {
  if (!Device.isDevice) return null; // won't work in simulator

  const { status: existing } = await Notifications.getPermissionsAsync();
  let finalStatus = existing;

  if (existing !== "granted") {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  if (finalStatus !== "granted") return null;

  // Grab the projectId from app.json via Constants
  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    Constants.easConfig?.projectId;

  if (!projectId) {
    console.warn("No EAS projectId found — push token will not work");
    return null;
  }

  const tokenData = await Notifications.getExpoPushTokenAsync({ projectId });
  return tokenData.data; // e.g. "ExponentPushToken[xxxx]"
}

export function usePushToken() {
  const { user, displayName } = useAuth();
  const registered = useRef(false);

  useEffect(() => {
    if (!user || registered.current) return;

    if (Platform.OS === "android") {
      Notifications.setNotificationChannelAsync("default", {
        name: "default",
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#C9A84C",
      });
    }

    registerForPushNotificationsAsync().then(async (token) => {
      if (!token) return;
      registered.current = true;

      // Store token in Firestore keyed by uid so Cloud Functions can look it up
      await setDoc(
        doc(db, "pushTokens", user.uid),
        {
          token,
          uid: user.uid,
          displayName: displayName ?? "Unknown",
          updatedAt: serverTimestamp(),
          platform: Platform.OS,
        },
        { merge: true },
      );
    });
  }, [user]);
}
