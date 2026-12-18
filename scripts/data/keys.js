import { firebaseDatabase, firebaseDatabaseApi } from "../app/session.js";

export function firebaseSafeKey(value) {
  const bytes = new TextEncoder().encode(String(value));
  let binary = "";
  bytes.forEach(byte => {
    binary += String.fromCharCode(byte);
  });
  return `id_${btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

export function originalFirebaseSafeKey(value) {
  if (typeof value !== "string" || !value.startsWith("id_")) return null;
  try {
    const encoded = value.slice(3).replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(encoded + "=".repeat((4 - (encoded.length % 4)) % 4));
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch (error) {
    console.error("Could not decode a project ID from the cloud content key:", error);
    return null;
  }
}

export function workspaceIndexReference(user) {
  return firebaseDatabaseApi.ref(firebaseDatabase, `users/${user.uid}/workspace/index`);
}

export function projectSectionReference(user, projectId, section) {
  return firebaseDatabaseApi.ref(
    firebaseDatabase,
    `users/${user.uid}/workspace/content/${firebaseSafeKey(projectId)}/${section}`
  );
}

export function projectContentReference(user, projectId) {
  return firebaseDatabaseApi.ref(
    firebaseDatabase,
    `users/${user.uid}/workspace/content/${firebaseSafeKey(projectId)}`
  );
}
