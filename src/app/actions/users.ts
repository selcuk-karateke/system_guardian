"use server";

import { revalidatePath } from "next/cache";
import { requireUserAdmin } from "@/lib/auth/require-role";
import {
  createDbUser,
  deleteDbUser,
  isAuthRole,
  listAuthUsers,
  setUserRole,
  type AuthRole,
} from "@/lib/auth/users";

export type UserActionResult = { ok: boolean; message: string };

export async function listUsersAction() {
  const gate = await requireUserAdmin();
  if (!gate.ok) return [];
  return listAuthUsers();
}

export async function createUserAction(
  formData: FormData,
): Promise<UserActionResult> {
  const gate = await requireUserAdmin();
  if (!gate.ok) return gate;
  const roleRaw = String(formData.get("role") ?? "viewer");
  if (!isAuthRole(roleRaw)) {
    return { ok: false, message: "Ungültige Rolle" };
  }
  const result = await createDbUser({
    username: String(formData.get("username") ?? ""),
    password: String(formData.get("password") ?? ""),
    role: roleRaw,
  });
  if (result.ok) revalidatePath("/settings");
  return result;
}

export async function setRoleAction(
  formData: FormData,
): Promise<UserActionResult> {
  const gate = await requireUserAdmin();
  if (!gate.ok) return gate;
  const username = String(formData.get("username") ?? "").trim();
  const roleRaw = String(formData.get("role") ?? "viewer");
  if (!username) return { ok: false, message: "Username fehlt" };
  if (!isAuthRole(roleRaw)) {
    return { ok: false, message: "Ungültige Rolle" };
  }
  const role: AuthRole = roleRaw;
  if (username === gate.username && role !== "admin") {
    return { ok: false, message: "Eigenen Admin-Status nicht entziehen" };
  }
  await setUserRole(username, role);
  revalidatePath("/settings");
  return { ok: true, message: `Rolle für „${username}“ → ${role}` };
}

export async function deleteUserAction(
  formData: FormData,
): Promise<UserActionResult> {
  const gate = await requireUserAdmin();
  if (!gate.ok) return gate;
  const username = String(formData.get("username") ?? "").trim();
  if (username === gate.username) {
    return { ok: false, message: "Eigenen Account nicht löschen" };
  }
  const result = await deleteDbUser(username);
  if (result.ok) revalidatePath("/settings");
  return result;
}
